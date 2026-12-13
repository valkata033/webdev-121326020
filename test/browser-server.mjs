import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

if (!process.env.TEST_DATABASE_URL) throw new Error('Set TEST_DATABASE_URL before running browser tests.');
const database = new URL(process.env.TEST_DATABASE_URL);
database.searchParams.set('schema', 'test_web_' + randomUUID().replaceAll('-', ''));
process.env.DATABASE_URL = database.href;
process.env.PORT = '3101';
process.env.HOST = '127.0.0.1';
process.env.NODE_ENV = 'development';
for (const name of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_CALLBACK_URL', 'OPENAI_API_KEY', 'OPENAI_MODEL']) {
  delete process.env[name];
}

execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'pipe' });
execFileSync(process.execPath, ['prisma/seed.mjs'], { stdio: 'pipe' });
await import('../src/server.mjs');
