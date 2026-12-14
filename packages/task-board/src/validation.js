import { badRequest } from './errors.js';

export const MAX_INT = 2147483647;

/**
 * @param {unknown} body
 * @param {string[]} allowed
 * @returns {Record<string, unknown>}
 */
export function checkBody(body, allowed) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('Request body must be a JSON object');
  }
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) throw badRequest(`Unknown field: ${unknown.join(', ')}`);
  return /** @type {Record<string, unknown>} */ (body);
}

/**
 * @param {unknown} value
 * @param {string} name
 * @param {{ min?: number, max: number }} bounds
 * @returns {string}
 */
export function str(value, name, { min = 0, max }) {
  if (typeof value !== 'string') throw badRequest(`${name}: must be a string`);
  const s = value.trim();
  if (s.length < min || s.length > max) {
    throw badRequest(`${name}: must be ${min}-${max} characters`);
  }
  return s;
}

/**
 * @param {unknown} value
 * @param {string} name
 * @returns {number}
 */
export function checkId(value, name) {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_INT
  ) {
    throw badRequest(`${name}: must be a positive integer`);
  }
  return value;
}
