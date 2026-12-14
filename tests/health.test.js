import { afterEach, describe, expect, test, vi } from 'vitest';
import { app } from '../../src/app.js';

describe('service endpoints', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('GET /health returns OK', async () => {
    const response = await app().inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'OK' });
  });

  test('GET /version returns the deployed commit SHA', async () => {
    vi.stubEnv('GIT_SHA', 'abc123');

    const response = await app().inject({ method: 'GET', url: '/version' });

    expect(response.json()).toEqual({ sha: 'abc123' });
  });

  test('GET /version falls back to "unknown" without GIT_SHA', async () => {
    vi.stubEnv('GIT_SHA', undefined);

    const response = await app().inject({ method: 'GET', url: '/version' });

    expect(response.json()).toEqual({ sha: 'unknown' });
  });
});
