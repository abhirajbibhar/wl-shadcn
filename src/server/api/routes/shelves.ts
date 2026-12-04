import { Hono } from 'hono';
import { AppEnv } from '../context';
import { shelves } from '../../db';
import { toShelfDto } from '../dto';
import { HttpError, ShelfRecord } from '../types';

const canManage = (shelf: ShelfRecord, userId: number, isAdmin: boolean) => shelf.userId === userId || isAdmin;

export function registerShelfRoutes(app: Hono<AppEnv>): void {
  app.get('/api/v1/shelves', c => {
    const db = c.get('db');
    const counts = shelves.bookCounts(db);
    return c.json(shelves.listFor(db, c.get('user')).map(s => toShelfDto(s, counts.get(s.id) ?? 0)));
  });

  app.post('/api/v1/shelves', async c => {
    const body = await c.req.json().catch(() => ({}));
    const name = String(body.name ?? '').trim();
    if (!name) throw new HttpError(400, 'name is required');
    const created = shelves.create(c.get('db'), {
      userId: c.get('user').id,
      name,
      icon: typeof body.icon === 'string' ? body.icon : 'pi pi-bookmark',
      iconType: body.iconType === 'CUSTOM_SVG' ? 'CUSTOM_SVG' : 'PRIME_NG',
      publicShelf: body.publicShelf === true
    });
    return c.json(toShelfDto(created, 0), 201);
  });

  app.put('/api/v1/shelves/:id', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const id = Number(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));
    const shelf = shelves.byId(db, id);
    if (!shelf) throw new HttpError(404, 'Shelf not found');
    if (!canManage(shelf, user.id, user.permissions.admin)) throw new HttpError(403, 'You can only edit your own shelves');
    const updated = shelves.update(db, id, {
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined,
      icon: body.icon,
      iconType: body.iconType === undefined ? undefined : body.iconType === 'CUSTOM_SVG' ? 'CUSTOM_SVG' : 'PRIME_NG',
      publicShelf: body.publicShelf === undefined ? undefined : body.publicShelf === true
    });
    return c.json(toShelfDto(updated, shelves.bookCount(db, id)));
  });

  app.delete('/api/v1/shelves/:id', c => {
    const db = c.get('db');
    const user = c.get('user');
    const id = Number(c.req.param('id'));
    const shelf = shelves.byId(db, id);
    if (!shelf) throw new HttpError(404, 'Shelf not found');
    if (!canManage(shelf, user.id, user.permissions.admin)) throw new HttpError(403, 'You can only delete your own shelves');
    shelves.remove(db, id);
    return c.body(null, 204);
  });
}
