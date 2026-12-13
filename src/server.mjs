import { PrismaClient } from '@prisma/client';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { repository } from './data/repository.mjs';
import { authService } from './services/auth.mjs';
import { studyService } from './services/study.mjs';
import { createApp } from './http/app.mjs';
import { googleProvider } from './providers/google.mjs';
import { googleAuthService } from './services/google-auth.mjs';
import { openAIClient } from './model/openai.mjs';
import { recommendationService } from './services/recommendations.mjs';

const db = new PrismaClient();
const data = repository(db);
const auth = authService(data);
const google = googleProvider({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  callbackUrl: process.env.GOOGLE_CALLBACK_URL,
});
const model = openAIClient({ apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL });
const webDirectory = new URL('../web/dist/', import.meta.url);
const app = createApp({
  auth,
  study: studyService(data),
  google: google && googleAuthService(data, auth, google),
  recommend: recommendationService(data, model),
  health: data.ping,
  secureCookies: process.env.NODE_ENV === 'production',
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
