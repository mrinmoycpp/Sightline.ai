import { spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';

let engine: ChildProcess | null = null;

export async function setup() {
  const engineDir = path.resolve(__dirname, '../../engine');
  const localVenv = path.join(engineDir, '.venv/bin/uvicorn');
  const uvicorn = process.env.ENGINE_UVICORN || (fs.existsSync(localVenv) ? localVenv : 'uvicorn');
  engine = spawn(uvicorn, ['sightline.api:app', '--host', '127.0.0.1', '--port', '8011'], {
    cwd: engineDir,
    env: { ...process.env, ENGINE_AUTH_TOKEN: 'test-engine-token', GEO_EVAL_MOCK: '1' },
    stdio: 'pipe',
  });
  engine.stderr?.on('data', () => undefined);
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch('http://127.0.0.1:8011/health', { headers: { 'X-Engine-Token': 'test-engine-token' } });
      if (r.ok) return;
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Python engine failed to start on port 8011');
}

export async function teardown() {
  engine?.kill('SIGTERM');
}
