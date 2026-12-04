import { Hono } from 'hono';
import { hashPassword } from '../auth';
import { AppEnv } from '../context';
import { rooms, users } from '../../db';
import { toUserDto } from '../dto';
import { DEFAULT_PERMISSIONS, HttpError, Permissions } from '../types';

const PERMISSION_KEYS: (keyof Permissions)[] = [
  'admin',
  'canUpload',
  'canDownload',
  'canDeleteBook',
  'canEditMetadata',
  'canManageLibrary',
  'canManageUsers'
];

function sanitizePermissions(value: unknown): Permissions {
  if (!value || typeof value !== 'object') return { ...DEFAULT_PERMISSIONS };
  const input = value as Record<string, unknown>;
  const permissions = { ...DEFAULT_PERMISSIONS };
  for (const key of PERMISSION_KEYS) {
    if (typeof input[key] === 'boolean') permissions[key] = input[key] as boolean;
  }
  return permissions;
}

export function registerUserRoutes(app: Hono<AppEnv>): void {
  app.use('/api/v1/users/*', async (c, next) => {
    if (!c.get('user').permissions.admin) return c.json({ message: 'Admin access required' }, 403);
    await next();
  });

  app.get('/api/v1/users', c => c.json(users.list(c.get('db')).map(toUserDto)));

  app.post('/api/v1/users', async c => {
    const db = c.get('db');
    const body = await c.req.json().catch(() => ({}));
    const username = String(body.username ?? '').trim().toLowerCase();
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim();
    const password = String(body.password ?? '');
    if (!username || !name || !email) throw new HttpError(400, 'username, name and email are required');
    if (password.length < 8) throw new HttpError(400, 'password must be at least 8 characters');

    const created = users.create(db, {
      username,
      name,
      email,
      passwordHash: await hashPassword(password),
      permissions: sanitizePermissions(body.permissions),
      assignedLibraryIds: Array.isArray(body.assignedLibraryIds) ? body.assignedLibraryIds.map(Number) : null
    });
    return c.json(toUserDto(created), 201);
  });

  app.put('/api/v1/users/:id', async c => {
    const db = c.get('db');
    const id = Number(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));

    const updated = db.tx(() => {
      users.update(db, id, {
        name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined,
        email: typeof body.email === 'string' && body.email.trim() ? body.email.trim() : undefined,
        permissions: body.permissions !== undefined ? sanitizePermissions(body.permissions) : undefined,
        assignedLibraryIds:
          body.assignedLibraryIds !== undefined
            ? Array.isArray(body.assignedLibraryIds)
              ? body.assignedLibraryIds.map(Number)
              : null
            : undefined
      });
      // Never allow the last admin to lose admin rights (the throw rolls the change back).
      if (users.adminCount(db) === 0) throw new HttpError(400, 'At least one admin is required');
      return users.byId(db, id)!;
    });
    return c.json(toUserDto(updated));
  });

  app.post('/api/v1/users/:id/password', async c => {
    const id = Number(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));
    const password = String(body.password ?? '');
    if (password.length < 8) throw new HttpError(400, 'password must be at least 8 characters');
    users.setPassword(c.get('db'), id, await hashPassword(password));
    return c.body(null, 204);
  });

  app.delete('/api/v1/users/:id', c => {
    const db = c.get('db');
    const id = Number(c.req.param('id'));
    if (id === c.get('user').id) throw new HttpError(400, 'You cannot delete your own account');
    db.tx(() => {
      const user = users.byId(db, id);
      if (!user) throw new HttpError(404, 'User not found');
      if (user.permissions.admin && users.adminCount(db) <= 1) throw new HttpError(400, 'Cannot delete the last admin');
      rooms.reassignOwned(db, id); // rooms they own pass to the longest-standing member
      users.remove(db, id); // their shelves, notes, quotes, notebook and progress go with them
    });
    return c.body(null, 204);
  });
}
