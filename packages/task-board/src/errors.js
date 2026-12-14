export class TaskError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {Record<string, string>} [headers]
   */
  constructor(status, code, message, headers = {}) {
    super(message);
    this.name = 'TaskError';
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

/** @param {string} message */
export const badRequest = (message) => new TaskError(400, 'VALIDATION_ERROR', message);
export const projectNotFound = () =>
  new TaskError(404, 'PROJECT_NOT_FOUND', 'Project not found');
export const taskNotFound = () => new TaskError(404, 'TASK_NOT_FOUND', 'Task not found');
/** @param {string} [message] */
export const forbidden = (message = 'Access denied') =>
  new TaskError(403, 'FORBIDDEN', message);
export const notMember = () =>
  new TaskError(422, 'ASSIGNEE_NOT_MEMBER', 'Assignee is not a member of the project');
