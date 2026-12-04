import { Hono } from 'hono';
import { requirePermission } from '../auth';
import { AppEnv, canSeeLibrary } from '../context';
import { libraries } from '../../db';
import { toLibraryDto } from '../dto';
import { HttpError } from '../types';
import { bookStorageKeys } from '../store';

export function registerLibraryRoutes(app: Hono<AppEnv>): void {
  app.get('/api/v1/libraries', c => {
    const db = c.get('db');
    const user = c.get('user');
    const counts = libraries.bookCounts(db);
    return c.json(
      libraries
        .list(db)
        .filter(lib => canSeeLibrary(user, lib.id))
        .map(lib => toLibraryDto(lib, counts.get(lib.id) ?? 0))
        .sort((a, b) => a.name.localeCompare(b.name))
    );
  });

  app.post('/api/v1/libraries', async c => {
    requirePermission(c.get('user'), 'canManageLibrary');
    const body = await c.req.json().catch(() => ({}));
    const name = String(body.name ?? '').trim();
    if (!name) throw new HttpError(400, 'name is required');
    const created = libraries.create(c.get('db'), {
      name,
      icon: typeof body.icon === 'string' ? body.icon : 'pi pi-book',
      iconType: body.iconType === 'CUSTOM_SVG' ? 'CUSTOM_SVG' : 'PRIME_NG'
    });
    return c.json(toLibraryDto(created, 0), 201);
  });

  app.put('/api/v1/libraries/:id', async c => {
    requirePermission(c.get('user'), 'canManageLibrary');
    const db = c.get('db');
    const id = Number(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));
    const updated = libraries.update(db, id, {
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined,
      icon: body.icon,
      iconType: body.iconType === undefined ? undefined : body.iconType === 'CUSTOM_SVG' ? 'CUSTOM_SVG' : 'PRIME_NG'
    });
    return c.json(toLibraryDto(updated, libraries.bookCount(db, id)));
  });

  app.delete('/api/v1/libraries/:id', async c => {
    requirePermission(c.get('user'), 'canManageLibrary');
    const removed = libraries.remove(c.get('db'), Number(c.req.param('id')));
    // Best-effort cleanup of stored files; the database is already consistent.
    const keys = removed.flatMap(b =>
      bookStorageKeys({ id: b.id, fileName: b.file_name, fileKey: b.file_key ?? undefined, coverExt: b.cover_ext ?? undefined })
    );
    if (keys.length > 0) await c.env.Library.delete(keys);
    return c.body(null, 204);
  });
}
