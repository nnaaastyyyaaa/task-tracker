import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, parseLimit } from '../src/pagination.js';

const b64 = (value) => Buffer.from(value).toString('base64url');

describe('cursor', () => {
  const position = { createdAt: new Date('2026-10-01T10:00:00.123Z'), id: 42 };

  it('round-trips a position, keeping millisecond precision', () => {
    expect(decodeCursor(encodeCursor(position))).toEqual(position);
  });

  it('is URL-safe', () => {
    expect(encodeCursor(position)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ['not base64 json', 'zzzz'],
    ['json that is not an array', b64('{"a":1}')],
    ['array of the wrong length', b64('["2026-10-01T10:00:00.000Z"]')],
    ['array that is too long', b64('["2026-10-01T10:00:00.000Z",1,2]')],
    ['date that is not a string', b64('[1,1]')],
    ['unparsable date', b64('["nope",1]')],
    ['non-canonical date', b64('["2026-10-01",1]')],
    ['id that is not an integer', b64('["2026-10-01T10:00:00.000Z",1.5]')],
    ['id that is a string', b64('["2026-10-01T10:00:00.000Z","1"]')],
    ['id below 1', b64('["2026-10-01T10:00:00.000Z",0]')],
  ])('rejects %s', (_name, cursor) => {
    expect(() => decodeCursor(cursor)).toThrow(
      expect.objectContaining({ status: 400, code: 'VALIDATION_ERROR' }),
    );
  });
});

describe('parseLimit', () => {
  it.each([
    ['1', 1],
    ['500', 500],
    [25, 25],
  ])('accepts %j', (raw, expected) => {
    expect(parseLimit(raw, 500)).toBe(expected);
  });

  it.each(['0', '501', '-3', '1.5', 'x', '', 0, 501, Infinity, undefined, null])(
    'rejects %j',
    (raw) => {
      expect(() => parseLimit(raw, 500)).toThrow(
        expect.objectContaining({ status: 400, code: 'VALIDATION_ERROR' }),
      );
    },
  );
});
