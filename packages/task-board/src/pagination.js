import { badRequest } from './errors.js';

export const MAX_LIMIT = 500;

/**
 * Cursor = base64url(JSON [createdAtISO, id]). Opaque to clients.
 * @param {{ createdAt: Date, id: number }} position
 * @returns {string}
 */
export function encodeCursor({ createdAt, id }) {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString('base64url');
}

/**
 * @param {unknown} cursor
 * @returns {import('../types/index.js').TaskPosition}
 */
export function decodeCursor(cursor) {
  const invalid = () => badRequest('cursor: invalid');
  if (typeof cursor !== 'string' || cursor === '') throw invalid();

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (!Array.isArray(parsed) || parsed.length !== 2) throw invalid();

  const [iso, id] = parsed;
  const createdAt = typeof iso === 'string' ? new Date(iso) : null;
  if (
    !createdAt ||
    Number.isNaN(createdAt.getTime()) ||
    createdAt.toISOString() !== iso
  ) {
    throw invalid();
  }
  if (!Number.isInteger(id) || id < 1) throw invalid();
  return { createdAt, id };
}

/**
 * @param {unknown} raw  number or numeric string
 * @param {number} max
 * @returns {number}
 */
export function parseLimit(raw, max) {
  const value =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && /^\d+$/.test(raw)
        ? Number(raw)
        : NaN;
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw badRequest(`limit: must be an integer from 1 to ${max}`);
  }
  return value;
}
