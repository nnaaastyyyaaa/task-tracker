import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaTaskStore } from '../../src/modules/task/prismaTaskStore.js';

describe('PrismaTaskStore', () => {
  let prisma;
  let store;

  const createdAt = new Date('2026-10-01T10:00:00.000Z');
  const updatedAt = new Date('2026-10-02T11:30:00.000Z');

  const row = {
    id: 5,
    project_id: 10,
    title: 'Write tests',
    description: 'desc',
    assignee_id: 2,
    priority: 'medium',
    status: 'todo',
    created_at: createdAt,
    updated_at: updatedAt,
  };

  const mapped = {
    id: 5,
    projectId: 10,
    title: 'Write tests',
    description: 'desc',
    assigneeId: 2,
    priority: 'medium',
    status: 'todo',
    createdAt,
    updatedAt,
  };

  const prismaError = (code) =>
    Object.assign(new Error(`Prisma error ${code}`), { code });

  beforeEach(() => {
    prisma = {
      $queryRaw: vi.fn(),
      task: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        delete: vi.fn(),
      },
    };

    store = new PrismaTaskStore(prisma);
  });

  describe('create', () => {
    it('creates a task and returns the mapped result', async () => {
      const input = {
        projectId: 10,
        title: 'Write tests',
        description: 'desc',
        assigneeId: 2,
        priority: 'medium',
      };
      prisma.task.create.mockResolvedValue(row);

      const result = await store.create(input);

      expect(prisma.task.create).toHaveBeenCalledWith({
        data: {
          project_id: 10,
          title: 'Write tests',
          description: 'desc',
          assignee_id: 2,
          priority: 'medium',
        },
      });
      expect(result).toEqual(mapped);
    });

    it('throws 422 when the assignee violates the foreign key (P2003)', async () => {
      prisma.task.create.mockRejectedValue(prismaError('P2003'));

      await expect(store.create({})).rejects.toMatchObject({
        status: 422,
        code: 'ASSIGNEE_NOT_MEMBER',
      });
    });

    it('propagates unexpected database errors', async () => {
      const error = new Error('Database connection failed');
      prisma.task.create.mockRejectedValue(error);

      await expect(store.create({})).rejects.toBe(error);
    });
  });

  describe('findById', () => {
    it('returns the mapped task when it exists', async () => {
      prisma.task.findUnique.mockResolvedValue(row);

      const result = await store.findById(5);

      expect(prisma.task.findUnique).toHaveBeenCalledWith({ where: { id: 5 } });
      expect(result).toEqual(mapped);
    });

    it('returns null when the task does not exist', async () => {
      prisma.task.findUnique.mockResolvedValue(null);

      await expect(store.findById(999)).resolves.toBeNull();
    });
  });

  describe('list', () => {
    const ORDER = [{ created_at: 'asc' }, { id: 'asc' }];

    it('returns all tasks of the project ordered by creation date and id', async () => {
      prisma.task.findMany.mockResolvedValue([row]);

      const result = await store.list({ projectId: 10 });

      expect(prisma.task.findMany).toHaveBeenCalledWith({
        where: { project_id: 10 },
        orderBy: ORDER,
      });
      expect(result).toEqual([mapped]);
    });

    it('filters by assignee when an assignee ID is given', async () => {
      prisma.task.findMany.mockResolvedValue([row]);

      await store.list({ projectId: 10, assigneeId: 2 });

      expect(prisma.task.findMany).toHaveBeenCalledWith({
        where: { project_id: 10, assignee_id: 2 },
        orderBy: ORDER,
      });
    });

    it('limits the number of rows with take', async () => {
      prisma.task.findMany.mockResolvedValue([row]);

      await store.list({ projectId: 10, limit: 51 });

      expect(prisma.task.findMany).toHaveBeenCalledWith({
        where: { project_id: 10 },
        orderBy: ORDER,
        take: 51,
      });
    });

    describe('after a cursor (raw SQL with a row comparison)', () => {
      const after = { createdAt, id: 5 };
      const sqlOf = () => prisma.$queryRaw.mock.calls[0][0];
      const flat = (sql) => sql.text.replace(/\s+/g, ' ');

      it('compares (created_at, id) as a row so Postgres can use the index', async () => {
        prisma.$queryRaw.mockResolvedValue([row]);

        const result = await store.list({
          projectId: 10,
          assigneeId: 2,
          after,
          limit: 3,
        });

        const sql = sqlOf();
        expect(flat(sql)).toContain('WHERE project_id = $1 AND assignee_id = $2');
        expect(flat(sql)).toContain(
          'AND (created_at, id) > ($3::timestamp(3), $4::int) ORDER BY created_at, id LIMIT $5',
        );
        expect(sql.values).toEqual([10, 2, '2026-10-01T10:00:00.000Z', 5, 3]);
        expect(prisma.task.findMany).not.toHaveBeenCalled();
        expect(result).toEqual([mapped]);
      });

      it('has no OR in the keyset condition', async () => {
        prisma.$queryRaw.mockResolvedValue([]);

        await store.list({ projectId: 10, after, limit: 3 });

        expect(sqlOf().text).not.toMatch(/\bOR\b/i);
      });

      it('omits the assignee filter and the LIMIT when they are not given', async () => {
        prisma.$queryRaw.mockResolvedValue([]);

        await store.list({ projectId: 10, after });

        const sql = sqlOf();
        expect(sql.text).not.toContain('assignee_id =');
        expect(sql.text).not.toContain('LIMIT');
        expect(sql.values).toEqual([10, '2026-10-01T10:00:00.000Z', 5]);
      });

      it('retries a transient error and maps the rows', async () => {
        prisma.$queryRaw
          .mockRejectedValueOnce(prismaError('P1001'))
          .mockResolvedValueOnce([row]);

        await expect(store.list({ projectId: 10, after, limit: 3 })).resolves.toEqual([
          mapped,
        ]);
        expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
      });
    });

    it('returns an empty array when the project has no tasks', async () => {
      prisma.task.findMany.mockResolvedValue([]);

      await expect(store.list({ projectId: 10 })).resolves.toEqual([]);
    });
  });

  describe('update', () => {
    it('updates the given fields and returns the mapped task', async () => {
      prisma.task.update.mockResolvedValue(row);

      const result = await store.update(5, { title: 'New title' });

      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: 5 },
        data: { title: 'New title' },
      });
      expect(result).toEqual(mapped);
    });

    it('throws 404 when the task does not exist (P2025)', async () => {
      prisma.task.update.mockRejectedValue(prismaError('P2025'));

      await expect(store.update(999, { title: 'x' })).rejects.toMatchObject({
        status: 404,
        code: 'TASK_NOT_FOUND',
      });
    });

    it('throws 422 when the new assignee violates the foreign key (P2003)', async () => {
      prisma.task.update.mockRejectedValue(prismaError('P2003'));

      await expect(store.update(5, { assigneeId: 99 })).rejects.toMatchObject({
        status: 422,
        code: 'ASSIGNEE_NOT_MEMBER',
      });
    });

    it('propagates unexpected database errors', async () => {
      const error = new Error('Database connection failed');
      prisma.task.update.mockRejectedValue(error);

      await expect(store.update(5, { title: 'x' })).rejects.toBe(error);
    });
  });

  describe('updateStatus', () => {
    it('changes the status only if it still equals the expected one', async () => {
      prisma.task.updateMany.mockResolvedValue({ count: 1 });
      prisma.task.findUnique.mockResolvedValue({ ...row, status: 'in_progress' });

      const result = await store.updateStatus(5, 'todo', 'in_progress');

      expect(prisma.task.updateMany).toHaveBeenCalledWith({
        where: { id: 5, status: 'todo' },
        data: { status: 'in_progress' },
      });
      expect(prisma.task.findUnique).toHaveBeenCalledWith({ where: { id: 5 } });
      expect(result).toEqual({ ...mapped, status: 'in_progress' });
    });

    it('returns null without re-reading the task when the status was changed concurrently', async () => {
      prisma.task.updateMany.mockResolvedValue({ count: 0 });

      await expect(store.updateStatus(5, 'todo', 'in_progress')).resolves.toBeNull();

      expect(prisma.task.findUnique).not.toHaveBeenCalled();
    });

    it('returns null when the task disappears after the update', async () => {
      prisma.task.updateMany.mockResolvedValue({ count: 1 });
      prisma.task.findUnique.mockResolvedValue(null);

      await expect(store.updateStatus(5, 'todo', 'in_progress')).resolves.toBeNull();
    });
  });

  describe('delete', () => {
    it('deletes the task by ID', async () => {
      prisma.task.delete.mockResolvedValue(row);

      await expect(store.delete(5)).resolves.toBeUndefined();

      expect(prisma.task.delete).toHaveBeenCalledWith({ where: { id: 5 } });
    });

    it('throws 404 when the task does not exist (P2025)', async () => {
      prisma.task.delete.mockRejectedValue(prismaError('P2025'));

      await expect(store.delete(999)).rejects.toMatchObject({
        status: 404,
        code: 'TASK_NOT_FOUND',
      });
    });

    it('propagates unexpected database errors', async () => {
      const error = new Error('Database connection failed');
      prisma.task.delete.mockRejectedValue(error);

      await expect(store.delete(5)).rejects.toBe(error);
    });
  });
});
