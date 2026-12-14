import { MAX_LIMIT } from '../../../packages/task-board/src/index.js';

export const DEFAULT_TASK_LIST_LIMIT = 100;

/**
 * Reads `TASK_LIST_DEFAULT_LIMIT`.
 *
 * - not set or empty → DEFAULT_TASK_LIST_LIMIT;
 * - `none` → no default limit, every task of the project is returned
 *   (only to reproduce the "before" measurements of lab 5);
 * - an integer from 1 to MAX_LIMIT → that number.
 *
 * Anything else throws, so a typo stops the server at start instead of
 * turning into `take: NaN` on every request.
 *
 * @param {string | undefined} raw
 * @returns {number | null}
 */
export function parseDefaultLimit(raw) {
  if (raw === undefined || raw.trim() === '') return DEFAULT_TASK_LIST_LIMIT;

  const value = raw.trim();
  if (value === 'none') return null;

  const limit = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new Error(
      `TASK_LIST_DEFAULT_LIMIT must be "none" or an integer from 1 to ${MAX_LIMIT}, got "${raw}"`,
    );
  }
  return limit;
}
