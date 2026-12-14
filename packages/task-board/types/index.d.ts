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

export interface TaskView extends Task {
  assigneeName: string | null;
}
export interface Actor {
  id: number;
}

export interface NewTask {
  projectId: number;
  title: string;
  description: string;
  assigneeId: number;
  priority: TaskPriority;
}

export interface TaskPatch {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  assigneeId?: number;
}

export interface TaskPosition {
  createdAt: Date;
  id: number;
}

export interface TaskListQuery {
  projectId: number;
  assigneeId?: number;
  after?: TaskPosition;
  limit?: number;
}

export interface TaskStore {
  create(task: NewTask): Promise<Task>;
  findById(id: number): Promise<Task | null>;
  list(query: TaskListQuery): Promise<Task[]>;
  update(id: number, patch: TaskPatch): Promise<Task>;
  updateStatus(
    id: number,
    expectedStatus: TaskStatus,
    newStatus: TaskStatus,
  ): Promise<Task | null>;
  delete(id: number): Promise<void>;
}

export interface ProjectAccessInfo {
  exists: boolean;
  role: ProjectRole | null;
}

export interface ProjectAccess {
  getAccess(projectId: number, userId: number): Promise<ProjectAccessInfo>;
  isMember(projectId: number, userId: number): Promise<boolean>;
}

export interface UserSummary {
  id: number;
  name: string;
}

export interface UserDirectory {
  findByIds(ids: number[]): Promise<UserSummary[]>;
}

export interface TaskBoardOptions {
  defaultLimit?: number | null;
  maxLimit?: number;
}

export interface TaskBoardDeps extends TaskBoardOptions {
  store: TaskStore;
  access: ProjectAccess;
  users: UserDirectory;
}

export interface ListTasksQuery {
  assignee?: unknown;
  limit?: unknown;
  cursor?: unknown;
}

export interface TaskPage {
  items: TaskView[];
  nextCursor: string | null;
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
