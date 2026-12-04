process.env.JWT_SECRET = 'test-secret';
process.env.NODE_ENV = 'test';

import fs from 'fs';
import path from 'path';
import request from 'supertest';
import app from '../app';

async function policy(): Promise<Map<string, string[]>> {
  const res = await request(app).get('/api/designs').expect(401);
  const header = res.headers['content-security-policy'];
  return new Map(String(header).split(';').map(part => {
    const [name, ...values] = part.trim().split(/\s+/);
    return [name, values] as const;
  }));
}

describe('content security policy', () => {
  test('is sent, and scripts only come from the app itself', async () => {
    const csp = await policy();
    expect(csp.get('default-src')).toEqual(["'self'"]);
    expect(csp.get('script-src')).toEqual(["'self'"]);
    expect(csp.get('script-src-attr')).toEqual(["'none'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('frame-ancestors')).toEqual(["'self'"]);
  });

  test('never asks the browser to switch to HTTPS: the server is reached by plain HTTP', async () => {
    const csp = await policy();
    expect(csp.has('upgrade-insecure-requests')).toBe(false);
  });

  test('allows every external address the page asks for', async () => {
    const csp = await policy();
    const html = fs.readFileSync(path.join(__dirname, '../../../frontend/index.html'), 'utf8');
    const sheets = [...html.matchAll(/<link[^>]+href="(https?:\/\/[^"]+)"[^>]+rel="stylesheet"/g)].map(m => new URL(m[1]).origin);
    expect(sheets.length).toBeGreaterThan(0);
    for (const origin of sheets) {
      expect(csp.get('style-src')).toContain(origin);
      expect(csp.get('font-src')).toContain(origin);
    }
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/);
  });
});
