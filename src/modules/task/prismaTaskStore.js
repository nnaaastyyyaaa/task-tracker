import { TaskError } from '../../../packages/task-board/src/index.js';
import { withRetry } from '../../utils/retry.js';

const notMember = () =>
  new TaskError(422, 'ASSIGNEE_NOT_MEMBER', 'Assignee is not a member of the project');

const ORDER = [{ created_at: 'asc' }, { id: 'asc' }];

const toTask = (row) => ({
  id: row.id,
  projectId: row.project_id,
  title: row.title,
  description: row.description,
  assigneeId: row.assignee_id,
  priority: row.priority,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toRow = (fields) => {
  const row = {};
  if (fields.projectId !== undefined) row.project_id = fields.projectId;
  if (fields.title !== undefined) row.title = fields.title;
  if (fields.description !== undefined) row.description = fields.description;
  if (fields.assigneeId !== undefined) row.assignee_id = fields.assigneeId;
  if (fields.priority !== undefined) row.priority = fields.priority;
  return row;
};

/** Prisma implementation of the `TaskStore` port of the task-board library. */
export class PrismaTaskStore {
  constructor(prisma) {
    this.prisma = prisma;
  }

  async create(task) {
    try {
      return toTask(await this.prisma.task.create({ data: toRow(task) }));
    } catch (e) {
      if (e.code === 'P2003') throw notMember();
      throw e;
    }
  }

  async findById(id) {
    const row = await withRetry(() => this.prisma.task.findUnique({ where: { id } }));
    return row ? toTask(row) : null;
  }

  async list({ projectId, assigneeId, after, limit }) {
    const where = { project_id: projectId };
    if (assigneeId !== undefined) where.assignee_id = assigneeId;
    if (after) {
      // keyset: (created_at, id) > (after.createdAt, after.id)
      where.OR = [
        { created_at: { gt: after.createdAt } },
        { created_at: after.createdAt, id: { gt: after.id } },
      ];
    }
    const args = { where, orderBy: ORDER };
    if (limit !== undefined) args.take = limit;

    const rows = await withRetry(() => this.prisma.task.findMany(args));
    return rows.map(toTask);
  }

  async update(id, patch) {
    try {
      const row = await this.prisma.task.update({ where: { id }, data: toRow(patch) });
      return toTask(row);
    } catch (e) {
      if (e.code === 'P2025') throw new TaskError(404, 'NOT_FOUND', 'Task not found');
      if (e.code === 'P2003') throw notMember();
      throw e;
    }
  }

  async updateStatus(id, expectedStatus, newStatus) {
    const result = await withRetry(() =>
      this.prisma.task.updateMany({
        where: { id, status: expectedStatus },
        data: { status: newStatus },
      }),
    );
    if (result.count === 0) return null;

    const row = await withRetry(() => this.prisma.task.findUnique({ where: { id } }));
    return row ? toTask(row) : null;
  }

  async delete(id) {
    try {
      await withRetry(() => this.prisma.task.delete({ where: { id } }));
    } catch (e) {
      if (e.code === 'P2025')
        throw new TaskError(404, 'TASK_NOT_FOUND', 'Task not found');
      throw e;
    }
  }
}
