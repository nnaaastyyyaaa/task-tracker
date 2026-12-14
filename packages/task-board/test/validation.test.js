import { describe, expect, it } from 'vitest';
import { checkBody, checkId, MAX_INT, str } from '../src/validation.js';

const validationError = expect.objectContaining({
  status: 400,
  code: 'VALIDATION_ERROR',
});

describe('checkBody', () => {
  it('returns the body when all keys are allowed', () => {
    const body = { a: 1 };
    expect(checkBody(body, ['a', 'b'])).toBe(body);
  });

  it.each([null, undefined, 'text', 5, true, []])('rejects body %j', (body) => {
    expect(() => checkBody(body, ['a'])).toThrow(validationError);
  });

  it('rejects unknown fields and names them', () => {
    expect(() => checkBody({ a: 1, x: 2, y: 3 }, ['a'])).toThrow('Unknown field: x, y');
  });
});

describe('str', () => {
  it('trims and returns the value', () => {
    expect(str('  ab  ', 'f', { min: 2, max: 5 })).toBe('ab');
  });

  it.each([1, null, undefined, {}])('rejects non-string %j', (value) => {
    expect(() => str(value, 'f', { max: 5 })).toThrow(validationError);
  });

  it('enforces min and max after trimming', () => {
    expect(() => str(' a ', 'f', { min: 2, max: 5 })).toThrow(validationError);
    expect(() => str('abcdef', 'f', { max: 5 })).toThrow(validationError);
  });
});

describe('checkId', () => {
  it.each([1, 42, MAX_INT])('accepts %j', (v) => {
    expect(checkId(v, 'id')).toBe(v);
  });

  it.each([0, -1, 1.5, MAX_INT + 1, '1', null, undefined, NaN])('rejects %j', (v) => {
    expect(() => checkId(v, 'id')).toThrow(validationError);
  });
});
