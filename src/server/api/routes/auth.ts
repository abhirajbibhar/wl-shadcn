import { Hono } from 'hono';
import {
  hashPassword,
  signAccessToken,
  signRefreshToken,
  tokenVersionMatches,
  verifyPassword,
  verifyToken
} from '../auth';
import { AppEnv } from '../context';
import { libraries, users, type Db } from '../../db';
import { toUserDto } from '../dto';
import { DEFAULT_PERMISSIONS, HttpError } from '../types';

const requireString = (value: unknown, field: string, min = 1): string => {
  if (typeof value !== 'string' || value.trim().length < min) {
    throw new HttpError(400, `${field} is required${min > 1 ? ` (min ${min} characters)` : ''}`);
  }
  return value.trim();
};

/**
 * One-time bootstrap for fresh deployments: when there are no users yet and
 * both ADMIN_USER and ADMIN_PASSWORD are set, create the initial admin (plus
 * the default library) so the setup page can be skipped.
 *
 * The values are inert once any user exists: they never overwrite or add
 * accounts, so afterwards accounts are managed from the UI only.
 */
async function ensureBootstrapAdmin(env: { ADMIN_USER?: string; ADMIN_PASSWORD?: string }, db: Db): Promise<void> {
  const username = env.ADMIN_USER?.trim().toLowerCase();
  const password = env.ADMIN_PASSWORD;
  if (!username || !password) {
    if (username || password) console.warn('ADMIN_USER and ADMIN_PASSWORD must both be set; skipping admin bootstrap');
    return;
  }
  if (users.count(db) > 0) return;

  const passwordHash = await hashPassword(password);
  db.tx(() => {
    if (users.count(db) > 0) return; // another request bootstrapped first
    users.create(db, {
      username,
      name: username,
      email: `${username}@admin.local`,
      passwordHash,
      permissions: {
        ...DEFAULT_PERMISSIONS,
        admin: true,
        canUpload: true,
        canDownload: true,
        canDeleteBook: true,
        canManageLibrary: true,
        canManageUsers: true
      },
      assignedLibraryIds: null
    });
    libraries.create(db, { name: 'General', icon: 'pi pi-book', iconType: 'PRIME_NG' });
  });
}

export function registerAuthRoutes(app: Hono<AppEnv>): void {
  app.get('/api/v1/setup/status', async c => {
    const db = c.get('db');
    await ensureBootstrapAdmin(c.env, db);
    return c.json({ setupRequired: users.count(db) === 0 });
  });

  app.post('/api/v1/auth/login', async c => {
    const db = c.get('db');
    await ensureBootstrapAdmin(c.env, db);
    const body = await c.req.json().catch(() => ({}));
    const username = requireString(body.username, 'username').toLowerCase();
    const password = requireString(body.password, 'password');

    const user = users.byUsername(db, username);
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new HttpError(401, 'Invalid username or password');
    }
    const [accessToken, refreshToken] = await Promise.all([signAccessToken(c.env, user), signRefreshToken(c.env, user)]);
    return c.json({ accessToken, refreshToken, user: toUserDto(user) });
  });

  app.post('/api/v1/auth/refresh', async c => {
    const db = c.get('db');
    const body = await c.req.json().catch(() => ({}));
    const token = typeof body.refreshToken === 'string' ? body.refreshToken : null;
    if (!token) throw new HttpError(400, 'refreshToken is required');

    let payload;
    try {
      payload = await verifyToken(c.env, token, 'refresh');
    } catch {
      throw new HttpError(401, 'Invalid refresh token');
    }
    const user = users.byId(db, Number(payload.sub));
    if (!user) throw new HttpError(401, 'User no longer exists');
    if (!tokenVersionMatches(payload, user)) throw new HttpError(401, 'Session revoked, please sign in again');

    const [accessToken, refreshToken] = await Promise.all([signAccessToken(c.env, user), signRefreshToken(c.env, user)]);
    return c.json({ accessToken, refreshToken });
  });

  app.get('/api/v1/auth/me', c => c.json(toUserDto(c.get('user'))));

  app.post('/api/v1/auth/logout', c => c.body(null, 204)); // tokens are stateless; the client discards them

  app.post('/api/v1/auth/logout-all', c => {
    // Bumping the version invalidates every token issued so far, this one included.
    users.bumpTokenVersion(c.get('db'), c.get('user').id);
    return c.body(null, 204);
  });

  app.post('/api/v1/auth/password', async c => {
    const db = c.get('db');
    const current = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const currentPassword = requireString(body.currentPassword, 'currentPassword');
    const newPassword = requireString(body.newPassword, 'newPassword', 8);

    const user = users.byId(db, current.id);
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new HttpError(401, 'Current password is incorrect');
    }
    users.setPassword(db, current.id, await hashPassword(newPassword));
    return c.body(null, 204);
  });
}
