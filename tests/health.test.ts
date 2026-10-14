import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db/connection.js';

describe('GET /health', () => {
  it('responde 200 con status ok', async () => {
    const res = await request(createApp({ db: openDb(':memory:') })).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});
