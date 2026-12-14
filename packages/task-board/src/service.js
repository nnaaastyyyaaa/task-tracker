import {
  badRequest,
  forbidden,
  notMember,
  projectNotFound,
  taskNotFound,
  TaskError,
} from './errors.js';
import { checkBody, checkId, str } from './validation.js';
import { decodeCursor, encodeCursor, MAX_LIMIT, parseLimit } from './pagination.js';

/** @typedef {import('../types/index.js').Task} Task */
/** @typedef {import('../types/index.js').TaskView} TaskView */
/** @typedef {import('../types/index.js').Actor} Actor */
/** @typedef {import('../types/index.js').ProjectRole} ProjectRole */
/** @typedef {import('../types/index.js').TaskStatus} TaskStatus */
/** @typedef {import('../types/index.js').TaskPriority} TaskPriority */
/** @typedef {import('../types/index.js').TaskPatch} TaskPatch */

/** @type {readonly TaskStatus[]} */
export const STATUSES = ['todo', 'in_progress', 'review', 'done'];
/** @type {readonly TaskPriority[]} */
export const PRIORITIES = ['low', 'medium', 'high'];

export class TaskService {
  /** @param {import('../types/index.js').TaskBoardDeps} deps */
  constructor({ store, access, users, defaultLimit = null, maxLimit = MAX_LIMIT }) {
    this.store = store;
    this.access = access;
    this.users = users;
    this.defaultLimit = defaultLimit;
    this.maxLimit = maxLimit;
  }

  /** @returns {Promise<ProjectRole | null>} */
  async #projectRole(/** @type {number} */ projectId, /** @type {Actor} */ user) {
    const { exists, role } = await this.access.getAccess(projectId, user.id);
    if (!exists) throw projectNotFound();
    return role;
  }

  async #taskWithRole(/** @type {number} */ taskId, /** @type {Actor} */ user) {
    const task = await this.store.findById(taskId);
    if (!task) throw taskNotFound();
    const { role } = await this.access.getAccess(task.projectId, user.id);
    if (!role) throw forbidden();
    return { task, role };
  }

  async #ownerTask(/** @type {number} */ taskId, /** @type {Actor} */ user) {
    const { task, role } = await this.#taskWithRole(taskId, user);
    if (role !== 'owner') throw forbidden('Only the project owner can do this');
    return task;
  }

  /** @returns {Promise<TaskView[]>} */
  async #present(/** @type {Task[]} */ tasks) {
    if (tasks.length === 0) return [];
    const ids = [...new Set(tasks.map((t) => t.assigneeId))];
    const found = await this.users.findByIds(ids);
    const names = new Map(found.map((u) => [u.id, u.name]));
    return tasks.map((t) => ({
      ...t,
      assigneeName: names.get(t.assigneeId) ?? null,
    }));
  }

  async #presentOne(/** @type {Task} */ task) {
    return (await this.#present([task]))[0];
  }

  /**
   * @param {Actor} currentUser
   * @param {number} projectId
   * @param {unknown} body
   * @returns {Promise<TaskView>}
   */
  async create(currentUser, projectId, body) {
    const role = await this.#projectRole(projectId, currentUser);
    if (role !== 'owner') throw forbidden('Only the project owner can create tasks');

    const fields = checkBody(body, ['title', 'description', 'assigneeId', 'priority']);
    const title = str(fields.title, 'title', { min: 2, max: 200 });
    const description =
      fields.description === undefined
        ? ''
        : str(fields.description, 'description', { max: 5000 });
    const priority = fields.priority === undefined ? 'medium' : fields.priority;

    if (!PRIORITIES.includes(/** @type {TaskPriority} */ (priority))) {
      throw badRequest('priority: LOW, MEDIUM or HIGH');
    }

    const assigneeId = checkId(fields.assigneeId, 'assigneeId');
    if (!(await this.access.isMember(projectId, assigneeId))) throw notMember();

    const created = await this.store.create({
      projectId,
      title,
      description,
      assigneeId,
      priority: /** @type {TaskPriority} */ (priority),
    });
    return this.#presentOne(created);
  }

  /**
   * @param {Actor} user
   * @param {number} taskId
   * @param {unknown} body
   * @returns {Promise<TaskView>}
   */
  async update(user, taskId, body) {
    const task = await this.#ownerTask(taskId, user);

    const input = checkBody(body, ['title', 'description', 'priority']);
    /** @type {TaskPatch} */
    const patch = {};
    if (input.title !== undefined)
      patch.title = str(input.title, 'title', { min: 2, max: 200 });
    if (input.description !== undefined) {
      patch.description = str(input.description, 'description', { max: 5000 });
    }
    if (input.priority !== undefined) {
      if (!PRIORITIES.includes(/** @type {TaskPriority} */ (input.priority))) {
        throw badRequest('priority: LOW, MEDIUM or HIGH');
      }
      patch.priority = /** @type {TaskPriority} */ (input.priority);
    }
    if (Object.keys(patch).length === 0)
      throw badRequest('At least one field is required');

    return this.#presentOne(await this.store.update(task.id, patch));
  }

  /**
   * @param {Actor} user
   * @param {number} projectId
   * @param {import('../types/index.js').ListTasksQuery} [query]
   * @returns {Promise<import('../types/index.js').TaskPage>}
   */
  async listByProject(user, projectId, query = {}) {
    const role = await this.#projectRole(projectId, user);
    if (!role) throw forbidden();

    const { assignee, limit: rawLimit, cursor } = query;
    if (assignee !== undefined && assignee !== 'me') {
      throw badRequest('assignee must be "me"');
    }
    const assigneeId = assignee === 'me' ? user.id : undefined;

    const limit =
      rawLimit === undefined ? this.defaultLimit : parseLimit(rawLimit, this.maxLimit);
    const after = cursor === undefined ? undefined : decodeCursor(cursor);

    // One extra row tells us whether another page exists.
    const rows = await this.store.list({
      projectId,
      assigneeId,
      after,
      limit: limit === null ? undefined : limit + 1,
    });

    const hasMore = limit !== null && rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? encodeCursor(pageRows[pageRows.length - 1]) : null;

    return { items: await this.#present(pageRows), nextCursor, limit };
  }

  /**
   * @param {Actor} user
   * @param {number} taskId
   * @returns {Promise<TaskView>}
   */
  async getById(user, taskId) {
    const { task } = await this.#taskWithRole(taskId, user);
    return this.#presentOne(task);
  }

  /**
   * @param {Actor} user
   * @param {number} taskId
   * @param {unknown} body
   * @returns {Promise<TaskView>}
   */
  async changeStatus(user, taskId, body) {
    const { task, role } = await this.#taskWithRole(taskId, user);
    if (role !== 'owner' && task.assigneeId !== user.id) throw forbidden();

    const { status } = checkBody(body, ['status']);
    const next = /** @type {TaskStatus} */ (status);
    if (!STATUSES.includes(next)) throw badRequest('Invalid task status');

    if (next === task.status) return this.#presentOne(task);
    if (Math.abs(STATUSES.indexOf(task.status) - STATUSES.indexOf(next)) !== 1) {
      throw new TaskError(
        422,
        'INVALID_STATUS_TRANSITION',
        'Only adjacent columns are allowed',
      );
    }

    const updated = await this.store.updateStatus(task.id, task.status, next);
    if (!updated) {
      throw new TaskError(
        409,
        'CONCURRENT_UPDATE',
        'Task status was changed concurrently',
      );
    }
    return this.#presentOne(updated);
  }

  /**
   * @param {Actor} user
   * @param {number} taskId
   * @param {unknown} body
   * @returns {Promise<TaskView>}
   */
  async changeAssignee(user, taskId, body) {
    const task = await this.#ownerTask(taskId, user);

    const input = checkBody(body, ['assigneeId']);
    const assigneeId = checkId(input.assigneeId, 'assigneeId');
    if (!(await this.access.isMember(task.projectId, assigneeId))) throw notMember();

    return this.#presentOne(await this.store.update(task.id, { assigneeId }));
  }

  /**
   * @param {Actor} user
   * @param {number} taskId
   * @returns {Promise<void>}
   */
  async remove(user, taskId) {
    await this.#ownerTask(taskId, user);
    await this.store.delete(taskId);
  }
}
