import express from 'express';
import { join } from 'node:path';
import { DomainError } from '../services/errors.mjs';
import { credentials, format, groupInput, recommendationInput, sessionInput, string } from './input.mjs';
import { oauthLifetime } from '../services/google-auth.mjs';

const cookieName = 'study_session';
const statuses = { invalid: 400, unauthorized: 401, forbidden: 403, missing: 404, conflict: 409 };
const stateCookie = 'study_google_state';
const cookieToken = (req, name) => req.get('cookie')?.match(
  new RegExp('(?:^|;\\s*)' + name + '=([\\w-]{43})(?:;|$)'),
)?.[1];

export function createApp({ auth, study, health, google, recommend, secureCookies = false, trustProxy = false, webRoot }) {
  const app = express();
  const api = express.Router();
  const cookie = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/' };
  const flowCookie = { ...cookie, path: '/api/auth/google' };
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(express.json({ limit: '16kb' }));
  app.get('/health', async (_req, res) => {
    try {
      await health();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)
        && req.get('Sec-Fetch-Site') === 'cross-site') {
      throw new DomainError('forbidden', 'Cross-site write blocked.');
    }
    next();
  });
  api.post('/auth/register', async (req, res) => {
    res.status(201).json(await auth.register(credentials(req.body, true)));
  });
  api.post('/auth/login', async (req, res) => {
    const { token, expiresAt, user } = await auth.login(credentials(req.body, false));
    res.cookie(cookieName, token, { ...cookie, expires: expiresAt }).json(user);
  });
  api.get('/auth/google/status', (_req, res) => res.json({ enabled: !!google }));
  api.get('/auth/google/start', async (_req, res) => {
    if (!google) return res.redirect('/login?google=disabled');
    const { state, url } = await google.start();
    res.cookie(stateCookie, state, { ...flowCookie, maxAge: oauthLifetime }).redirect(url);
  });
  api.get('/auth/google/callback', async (req, res) => {
    res.set('Referrer-Policy', 'no-referrer').clearCookie(stateCookie, flowCookie);
    if (!google) return res.redirect('/login?google=disabled');
    const token = cookieToken(req, cookieName);
    const state = typeof req.query.state === 'string' ? req.query.state : null;
    const code = typeof req.query.code === 'string' && req.query.code.length <= 2048 ? req.query.code : null;
    const result = await google.complete({ state, code, token, browserState: cookieToken(req, stateCookie) });
    if (result.session) {
      res.cookie(cookieName, result.session.token, { ...cookie, expires: result.session.expiresAt });
      return res.redirect('/');
    }
    const page = token && result.code !== 'link-required' ? '/account' : '/login';
    res.redirect(page + '?google=' + result.code);
  });
  api.use(async (req, _res, next) => {
    req.sessionToken = cookieToken(req, cookieName);
    req.user = await auth.authenticate(req.sessionToken);
    next();
  });
  api.post('/auth/logout', async (req, res) => {
    await auth.logout(req.sessionToken);
    res.clearCookie(cookieName, cookie).status(204).end();
  });
  api.get('/auth/me', (req, res) => res.json(req.user));
  api.post('/auth/google/link', async (req, res) => {
    if (!google) throw new DomainError('missing', 'Google sign-in is unavailable.');
    const password = req.body?.password;
    if (typeof password !== 'string' || password.length < 1 || password.length > 128) {
      throw new DomainError('invalid', 'Invalid password.');
    }
    const { state, url } = await google.startLink(req.sessionToken, password);
    res.cookie(stateCookie, state, { ...flowCookie, maxAge: oauthLifetime }).json({ url });
  });
  if (recommend) {
    api.post('/recommendations', async (req, res) =>
      res.json(await recommend(req.user.id, recommendationInput(req.body))));
  }
  api.get('/subjects', async (_req, res) => res.json(await study.subjects()));
  api.get('/groups', async (req, res) => {
    const filters = {};
    if (req.query.subjectId !== undefined) filters.subjectId = string(req.query.subjectId, 'subjectId');
    if (req.query.format !== undefined) filters.format = format(req.query.format);
    res.json(await study.groups(filters));
  });
  api.get('/groups/mine', async (req, res) => res.json(await study.mine(req.user.id)));
  api.get('/groups/:id', async (req, res) => res.json(await study.detail(req.params.id)));
  api.post('/groups', async (req, res) => {
    res.status(201).json(await study.create(req.user.id, groupInput(req.body)));
  });
  api.patch('/groups/:id', async (req, res) => {
    res.json(await study.update(req.params.id, req.user.id, groupInput(req.body, true)));
  });
  api.delete('/groups/:id', async (req, res) => {
    await study.remove(req.params.id, req.user.id);
    res.status(204).end();
  });
  api.post('/groups/:id/members', async (req, res) => {
    res.status(201).json(await study.join(string(req.params.id, 'groupId'), req.user.id));
  });
  api.delete('/groups/:id/members/me', async (req, res) => {
    await study.leave(req.params.id, req.user.id);
    res.status(204).end();
  });
  api.put('/groups/:id/organizer', async (req, res) => {
    res.json(await study.transfer(req.params.id, req.user.id, string(req.body?.userId, 'userId')));
  });
  api.post('/groups/:id/sessions', async (req, res) => {
    res.status(201).json(await study.schedule(req.params.id, req.user.id, sessionInput(req.body)));
  });
  api.put('/groups/:id/sessions/:sessionId', async (req, res) => {
    const { id, sessionId } = req.params;
    res.json(await study.updateSession(id, req.user.id, sessionId, sessionInput(req.body)));
  });
  api.delete('/groups/:id/sessions/:sessionId', async (req, res) => {
    const { id, sessionId } = req.params;
    await study.removeSession(id, req.user.id, sessionId);
    res.status(204).end();
  });
  api.use((_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  if (webRoot) {
    app.use(express.static(webRoot, { index: false }));
    app.get(['/', '/login', '/register', '/account', '/groups/new', '/groups/:id', '/groups/:id/edit', '/my-groups'],
      (_req, res) => res.sendFile(join(webRoot, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } }));
  }
  app.use((_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  app.use((error, _req, res, _next) => {
    if (error instanceof DomainError) return res.status(statuses[error.code]).json({ error: error.message });
    if (error.status === 400) return res.status(400).json({ error: 'Invalid request.' });
    if (error.status === 413) return res.status(413).json({ error: 'Request is too large.' });
    if (error.status === 415) return res.status(415).json({ error: 'Unsupported request media type.' });
    console.error('Request failed', error.code ?? error.name);
    res.status(500).json({ error: 'Unexpected server error.' });
  });
  return app;
}
