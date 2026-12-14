import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TASK_LIST_LIMIT,
  parseDefaultLimit,
} from '../../src/modules/task/listLimit.js';

describe('parseDefaultLimit', () => {
  it.each([undefined, '', '   '])('uses the default page size for %j', (raw) => {
    expect(parseDefaultLimit(raw)).toBe(DEFAULT_TASK_LIST_LIMIT);
  });

  it('turns the default limit off with "none"', () => {
    expect(parseDefaultLimit('none')).toBeNull();
  });

  it.each([
    ['1', 1],
    ['50', 50],
    [' 500 ', 500],
  ])('accepts %j', (raw, expected) => {
    expect(parseDefaultLimit(raw)).toBe(expected);
  });

  it.each(['0', '501', '-5', '1.5', 'abc', '10abc', 'NONE'])('rejects %j', (raw) => {
    expect(() => parseDefaultLimit(raw)).toThrow(/TASK_LIST_DEFAULT_LIMIT/);
  });
});
