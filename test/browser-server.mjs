import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { createStudyGroupsApp } from '../src/application.mjs';

if (!process.env.TEST_DATABASE_URL) throw new Error('Set TEST_DATABASE_URL before running browser tests.');
const database = new URL(process.env.TEST_DATABASE_URL);
database.searchParams.set('schema', 'test_web_' + randomUUID().replaceAll('-', ''));
process.env.DATABASE_URL = database.href;
execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'pipe' });
execFileSync(process.execPath, ['prisma/seed.mjs'], { stdio: 'pipe' });
const db = new PrismaClient({ datasourceUrl: database.href });
const app = createStudyGroupsApp({
  db, webRoot: fileURLToPath(new URL('../web/dist/', import.meta.url)),
  recommendationOptions: { timeoutMs: 1200 },
  model: {
    rank(_input, { signal }) {
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Simulated model timeout')), { once: true });
      });
    },
  },
});
const server = app.listen(3101, '127.0.0.1');
process.once('SIGTERM', () => server.close(() => db.$disconnect()));
