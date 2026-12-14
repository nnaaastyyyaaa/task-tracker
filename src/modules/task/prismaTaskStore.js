import pkg from '@prisma/client';
import { TaskError } from '../../../packages/task-board/src/index.js';
import { withRetry } from '../../utils/retry.js';

const { Prisma } = pkg;

const notMember = () =>
  new TaskError(422, 'ASSIGNEE_NOT_MEMBER', 'Assignee is not a member of the project');
const taskNotFound = () => new TaskError(404, 'TASK_NOT_FOUND', 'Task not found');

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

const pageAfterSql = ({ projectId, assigneeId, after, limit }) => Prisma.sql`
  SELECT id, project_id, title, description, assignee_id,
         priority::text AS priority, status::text AS status,
         created_at, updated_at
  FROM "Task"
  WHERE project_id = ${projectId}
    ${assigneeId === undefined ? Prisma.empty : Prisma.sql`AND assignee_id = ${assigneeId}`}
    AND (created_at, id) > (${after.createdAt.toISOString()}::timestamp(3), ${after.id}::int)
  ORDER BY created_at, id
  ${limit === undefined ? Prisma.empty : Prisma.sql`LIMIT ${limit}`}`;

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

  async list(query) {
    if (query.after) {
      const rows = await withRetry(() => this.prisma.$queryRaw(pageAfterSql(query)));
      return rows.map(toTask);
    }

    const { projectId, assigneeId, limit } = query;
    const where = { project_id: projectId };
    if (assigneeId !== undefined) where.assignee_id = assigneeId;
    const args = { where, orderBy: ORDER };
    if (limit !== undefined) args.take = limit;

    const rows = await withRetry(() => this.prisma.task.findMany(args));
    return rows.map(toTask);
  }

  async update(id, patch) {
    try {
      const row = await this.prisma.task.update({
        where: { id },
        data: toRow(patch),
      });
      return toTask(row);
    } catch (e) {
      if (e.code === 'P2025') throw taskNotFound();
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
      if (e.code === 'P2025') throw taskNotFound();
      throw e;
    }
  }
}
