/**
 * Public contract of the `task-board` library.
 *
 * The library owns the task rules (who may do what, status transitions,
 * validation, pagination). Everything it needs from the outside world is
 * expressed as three ports: TaskStore, ProjectAccess and UserDirectory.
 * The host application supplies adapters for them.
 */

// ───────────────────────────── Domain types ─────────────────────────────

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';
export type ProjectRole = 'owner' | 'member';

export declare const STATUSES: readonly TaskStatus[];
export declare const PRIORITIES: readonly TaskPriority[];

/** A task as it is stored. */
export interface Task {
  id: number;
  projectId: number;
  title: string;
  description: string;
  assigneeId: number;
  priority: TaskPriority;
  status: TaskStatus;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * A task as the library returns it to callers: the stored task plus the
 * assignee's display name (null when the directory does not know the user).
 * `createdAt` / `updatedAt` serialise to ISO-8601 strings with JSON.stringify.
 */
export interface TaskView extends Task {
  assigneeName: string | null;
}

/** The authenticated user on whose behalf an operation runs. */
export interface Actor {
  id: number;
}

// ───────────────────────────── Port: TaskStore ─────────────────────────────

/** Fields of a task that does not exist yet. Status always starts as `todo`. */
export interface NewTask {
  projectId: number;
  title: string;
  description: string;
  assigneeId: number;
  priority: TaskPriority;
}

/** Fields that may change after creation. Status has its own operation. */
export interface TaskPatch {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  assigneeId?: number;
}

/** Position in the board ordering `(createdAt ASC, id ASC)`. */
export interface TaskPosition {
  createdAt: Date;
  id: number;
}

export interface TaskListQuery {
  projectId: number;
  /** Only tasks assigned to this user. */
  assigneeId?: number;
  /** Keyset: return only tasks strictly after this position. */
  after?: TaskPosition;
  /** Maximum number of rows to return. Undefined means no limit. */
  limit?: number;
}

/**
 * Persistence port.
 *
 * Errors: implementations signal domain failures with {@link TaskError}:
 *  - `create` / `update`: assignee is not a project member → status 422,
 *    code `ASSIGNEE_NOT_MEMBER`;
 *  - `update` / `delete`: the task does not exist → status 404.
 * Any other failure (connection, timeout, ...) is rethrown unchanged.
 */
export interface TaskStore {
  create(task: NewTask): Promise<Task>;
  findById(id: number): Promise<Task | null>;
  /**
   * Tasks of one project ordered by `(createdAt ASC, id ASC)`, filtered by
   * `assigneeId` and `after` when given, at most `limit` rows.
   */
  list(query: TaskListQuery): Promise<Task[]>;
  update(id: number, patch: TaskPatch): Promise<Task>;
  /**
   * Compare-and-set: changes the status only if it is still
   * `expectedStatus`. Resolves to the updated task, or null when the task
   * no longer has that status (or no longer exists).
   */
  updateStatus(
    id: number,
    expectedStatus: TaskStatus,
    newStatus: TaskStatus,
  ): Promise<Task | null>;
  delete(id: number): Promise<void>;
}

// ─────────────────────────── Port: ProjectAccess ───────────────────────────

export interface ProjectAccessInfo {
  /** False when the project does not exist. */
  exists: boolean;
  /** The user's role in the project, null for a non-member. */
  role: ProjectRole | null;
}

export interface ProjectAccess {
  getAccess(projectId: number, userId: number): Promise<ProjectAccessInfo>;
  isMember(projectId: number, userId: number): Promise<boolean>;
}

// ─────────────────────────── Port: UserDirectory ───────────────────────────

export interface UserSummary {
  id: number;
  name: string;
}

export interface UserDirectory {
  /** Unknown ids are simply absent from the result. Never called with []. */
  findByIds(ids: number[]): Promise<UserSummary[]>;
}

// ───────────────────────────── Service contract ─────────────────────────────

export interface TaskBoardOptions {
  /**
   * Page size used by `listByProject` when the caller gives no `limit`.
   * `null` (the default) keeps the legacy behaviour: no limit, all tasks.
   */
  defaultLimit?: number | null;
  /** Largest `limit` a caller may ask for. Default 500. */
  maxLimit?: number;
}

export interface TaskBoardDeps extends TaskBoardOptions {
  store: TaskStore;
  access: ProjectAccess;
  users: UserDirectory;
}

/** Raw (untrusted) list parameters, e.g. straight from a query string. */
export interface ListTasksQuery {
  /** Only `"me"` is supported. */
  assignee?: unknown;
  /** Positive integer, number or numeric string. */
  limit?: unknown;
  /** Opaque value from a previous page's `nextCursor`. */
  cursor?: unknown;
}

export interface TaskPage {
  items: TaskView[];
  /** Pass back as `cursor` to get the next page; null on the last page. */
  nextCursor: string | null;
  /** The page size that was applied, or null when the list is unbounded. */
  limit: number | null;
}

export interface TaskService {
  create(actor: Actor, projectId: number, body: unknown): Promise<TaskView>;
  update(actor: Actor, taskId: number, body: unknown): Promise<TaskView>;
  listByProject(
    actor: Actor,
    projectId: number,
    query?: ListTasksQuery,
  ): Promise<TaskPage>;
  getById(actor: Actor, taskId: number): Promise<TaskView>;
  changeStatus(actor: Actor, taskId: number, body: unknown): Promise<TaskView>;
  changeAssignee(actor: Actor, taskId: number, body: unknown): Promise<TaskView>;
  remove(actor: Actor, taskId: number): Promise<void>;
}

export declare const TaskService: new (deps: TaskBoardDeps) => TaskService;

// ──────────────────────────────── Errors ────────────────────────────────

/**
 * Every expected failure of the library. `status` is the HTTP status the
 * host should answer with, `code` is a stable machine-readable identifier.
 * Codes: VALIDATION_ERROR (400), FORBIDDEN (403), PROJECT_NOT_FOUND (404),
 * TASK_NOT_FOUND (404), ASSIGNEE_NOT_MEMBER (422),
 * INVALID_STATUS_TRANSITION (422), CONCURRENT_UPDATE (409).
 */
export declare class TaskError extends Error {
  constructor(
    status: number,
    code: string,
    message: string,
    headers?: Record<string, string>,
  );
  status: number;
  code: string;
  headers: Record<string, string>;
}

export declare const MAX_LIMIT: number;
