import { describe, expect, it } from 'vitest';
import { TaskService } from '../src/service.js';

/**
 * Reference in-memory TaskStore: documents the `list` semantics every real
 * store must have (order by createdAt, id; strict keyset `after`; `limit`).
 */
function memoryStore(tasks) {
  const sorted = [...tasks].sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
  return {
    async list({ projectId, assigneeId, after, limit }) {
      let rows = sorted.filter(
        (t) =>
          t.projectId === projectId &&
          (assigneeId === undefined || t.assigneeId === assigneeId) &&
          (!after ||
            t.createdAt > after.createdAt ||
            (t.createdAt.getTime() === after.createdAt.getTime() && t.id > after.id)),
      );
      if (limit !== undefined) rows = rows.slice(0, limit);
      return rows;
    },
  };
}

describe('paging through a whole board', () => {
  const t0 = new Date('2026-10-01T10:00:00.000Z');
  const t1 = new Date('2026-10-01T10:00:00.001Z');
  // many tasks share a timestamp, ids deliberately not in insertion order
  const tasks = [9, 3, 7, 1, 8, 2, 6, 4, 5, 10, 11].map((id) => ({
    id,
    projectId: 10,
    title: `t${id}`,
    description: '',
    assigneeId: id % 2 === 0 ? 2 : 3,
    priority: 'medium',
    status: 'todo',
    createdAt: id <= 6 ? t0 : t1,
    updatedAt: t0,
  }));

  const service = new TaskService({
    store: memoryStore(tasks),
    access: { getAccess: async () => ({ exists: true, role: 'owner' }) },
    users: { findByIds: async (ids) => ids.map((id) => ({ id, name: `u${id}` })) },
  });

  async function walk(query) {
    const seen = [];
    let cursor;
    for (let guard = 0; guard < 50; guard += 1) {
      const page = await service.listByProject({ id: 2 }, 10, { ...query, cursor });
      seen.push(...page.items.map((t) => t.id));
      if (page.nextCursor === null) return seen;
      cursor = page.nextCursor;
    }
    throw new Error('did not terminate');
  }

  it.each([1, 2, 3, 5, 10, 11, 12])(
    'visits every task exactly once in board order with limit %i',
    async (limit) => {
      expect(await walk({ limit })).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    },
  );

  it('pages through the assignee=me subset only', async () => {
    expect(await walk({ limit: 2, assignee: 'me' })).toEqual([2, 4, 6, 8, 10]);
  });
});
