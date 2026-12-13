import { PrismaClient } from '@prisma/client';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createStudyGroupsApp } from './application.mjs';
import { googleProvider } from './providers/google.mjs';
import { openAIClient } from './model/openai.mjs';

const db = new PrismaClient();
const google = googleProvider({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  callbackUrl: process.env.GOOGLE_CALLBACK_URL,
});
const model = openAIClient({ apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL });
const webDirectory = new URL('../web/dist/', import.meta.url);
const app = createStudyGroupsApp({
  db, google, model,
  secureCookies: process.env.NODE_ENV === 'production',
  trustProxy: process.env.TRUST_PROXY === '1' ? 1 : false,
  webRoot: existsSync(new URL('index.html', webDirectory)) ? fileURLToPath(webDirectory) : undefined,
});

await db.$connect();
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const server = app.listen(port, host, () => {
  console.log('Study Groups listening on http://' + host + ':' + server.address().port);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.$disconnect()));
}
