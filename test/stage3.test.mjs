import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import readline from 'node:readline';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { repository } from '../src/data/repository.mjs';
import { authService, randomToken } from '../src/services/auth.mjs';
import { googleAuthService } from '../src/services/google-auth.mjs';
import { mcpAuthService } from '../src/services/mcp-auth.mjs';
import { recommendationService } from '../src/services/recommendations.mjs';
import { studyService } from '../src/services/study.mjs';
import { createApp } from '../src/http/app.mjs';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('OAuth, recommendations and MCP with PostgreSQL', { skip: !databaseUrl && 'Set TEST_DATABASE_URL' }, async (t) => {
  const url = new URL(databaseUrl);
  url.searchParams.set('schema', 'test_integrations_' + randomUUID().replaceAll('-', ''));
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url.href }, stdio: 'pipe',
  });
  const db = new PrismaClient({ datasourceUrl: url.href });
  t.after(() => db.$disconnect());
  const data = repository(db);
  const auth = authService(data);
  const study = studyService(data);
  const password = randomUUID();
  const local = await auth.register({ email: 'local@example.invalid', password });
  const owner = await auth.register({ email: 'owner@example.invalid', password });
  const localSession = await auth.login({ email: local.email, password });
  const cookie = 'study_session=' + localSession.token;
  const googleFake = {
    authorizationUrl({ state }) {
      return 'https://provider.example.invalid/authorize?state=' + state;
    },
    async exchange(code, flow) {
      if (code === 'provider-error') throw new Error('test exchange failure');
      return {
        subject: code.startsWith('fresh') ? 'fresh-subject' : 'local-subject',
        email: code.startsWith('fresh') ? 'fresh@example.invalid' : local.email.toUpperCase(),
        verified: code !== 'unverified', nonce: code === 'wrong-nonce' ? 'wrong' : flow.nonce,
        authorizedParty: code !== 'wrong-audience',
      };
    },
  };
  let modelCalls = 0;
  let mode;
  let changeAvailability;
  const failures = [];
  const modelFake = {
    rank(input, { signal }) {
      modelCalls++;
      assert.equal(input.subject, 'Databases');
      assert.ok(input.candidates.every(({ id }) => /^c\d+$/.test(id)));
      assert.ok(!JSON.stringify(input).includes('@'));
      if (mode === 'timeout') return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
      if (mode === 'invalid') return { ids: ['outside-candidates'] };
      if (mode === 'duplicate') return { ids: ['c1', 'c1'] };
      if (mode === 'recheck') return changeAvailability().then(() => ({ ids: ['c1'] }));
      return { ids: ['c2', 'c1'] };
    },
    reportFailure(error) {
      failures.push(error instanceof Error ? error.name : error);
    },
  };
  const app = createApp({
    auth, study, health: data.ping, google: googleAuthService(data, auth, googleFake),
    recommend: recommendationService(data, modelFake, { timeoutMs: 120, now: () => Date.parse('2029-01-01') }),
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;

  function request(path, { session, method = 'GET', body } = {}) {
    const headers = {};
    if (session) headers.cookie = session;
    if (body !== undefined) headers['content-type'] = 'application/json';
    return fetch(base + '/api' + path, { method, headers, body: JSON.stringify(body), redirect: 'manual' });
  }

  async function begin({ link = false, session = cookie, suppliedPassword = password } = {}) {
    const result = await request('/auth/google/' + (link ? 'link' : 'start'), link
      ? { method: 'POST', session, body: { password: suppliedPassword } } : {});
    assert.equal(result.status, link ? 200 : 302);
    const target = new URL(link ? (await result.json()).url : result.headers.get('location'));
    const flowCookie = result.headers.get('set-cookie').split(';')[0];
    assert.match(result.headers.get('set-cookie'), /HttpOnly/i);
    assert.match(result.headers.get('set-cookie'), /SameSite=Lax/i);
    return { state: target.searchParams.get('state'), flowCookie };
  }

  function complete(flow, code = 'local', session) {
    return request('/auth/google/callback?' + new URLSearchParams({ state: flow.state, code }), {
      session: [flow.flowCookie, session].filter(Boolean).join('; '),
    });
  }

  await t.test('AC-3 verified Google email collision requires explicit linking and writes no account or identity', async () => {
    const counts = await Promise.all([db.user.count(), db.externalIdentity.count(), db.session.count()]);
    const flow = await begin();
    const wrongCookie = await complete({ ...flow, flowCookie: '' });
    assert.equal(wrongCookie.headers.get('location'), '/login?google=invalid');
    const result = await complete(flow);
    assert.equal(result.headers.get('location'), '/login?google=link-required');
    assert.ok(!result.headers.get('set-cookie').includes('study_session='));
    assert.equal((await complete(flow)).headers.get('location'), '/login?google=invalid');
    assert.deepEqual(await Promise.all([db.user.count(), db.externalIdentity.count(), db.session.count()]), counts);
  });

  await t.test('AC-4 reauthentication and Google proof link one identity, then Google signs in to the same account', async () => {
    const wrong = await request('/auth/google/link', { method: 'POST', session: cookie, body: { password: randomUUID() } });
    assert.equal(wrong.status, 401);
    const flow = await begin({ link: true });
    assert.equal((await complete(flow)).headers.get('location'), '/login?google=invalid');
    const freshFlow = await begin({ link: true });
    assert.equal((await complete(freshFlow, 'local', cookie)).headers.get('location'), '/account?google=linked');
    const repeated = await begin({ link: true });
    assert.equal((await complete(repeated, 'local', cookie)).headers.get('location'), '/account?google=linked');
    const result = await complete(await begin());
    assert.equal(result.headers.get('location'), '/');
    const issued = result.headers.getSetCookie().find((part) => part.startsWith('study_session='));
    assert.ok(issued);
    const authenticated = await request('/auth/me', { session: issued.split(';')[0] });
    assert.deepEqual(await authenticated.json(), local);
    assert.deepEqual(await db.externalIdentity.findMany({ where: { userId: local.id } }), [{
      provider: 'google', subject: 'local-subject', userId: local.id,
    }]);

    for (const [invalidCode, error] of [['wrong-nonce', 'invalid'], ['unverified', 'invalid'],
      ['wrong-audience', 'invalid'], ['provider-error', 'unavailable']]) {
      assert.equal((await complete(await begin(), invalidCode)).headers.get('location'), '/login?google=' + error);
    }
    const other = await begin({ link: true });
    assert.equal((await complete(other, 'fresh', cookie)).headers.get('location'), '/account?google=conflict');
    const newAccount = await complete(await begin(), 'fresh');
    assert.equal(newAccount.headers.get('location'), '/');
    assert.equal(await db.user.count({ where: { email: 'fresh@example.invalid', passwordHash: null } }), 1);
  });

  const subject = await db.subject.create({ data: { name: 'Databases' } });
  const outside = await db.subject.create({ data: { name: 'Algorithms' } });
  async function group(id, format, start, subjectId = subject.id, capacity = 4) {
    return db.studyGroup.create({ data: {
      id, title: id, format, subjectId, capacity, organizerId: owner.id,
      memberships: { create: { userId: owner.id } },
      studySessions: { create: {
        startsAt: new Date(start), endsAt: new Date(Date.parse(start) + 3600000), format,
        ...(format === 'ONLINE' ? { link: 'https://meeting.example.invalid' } : { location: 'Library' }),
      } },
    } });
  }
  await group('right-late', 'ONLINE', '2030-01-15T10:00:00Z');
  await group('right-first', 'ONLINE', '2030-01-15T09:00:00Z');
  await group('no-time', 'ONLINE', '2030-01-15T06:00:00Z');
  await group('wrong-format', 'IN_PERSON', '2030-01-15T09:00:00Z');
  await group('foreign', 'ONLINE', '2030-01-15T09:00:00Z', outside.id);
  await group('full', 'ONLINE', '2030-01-15T09:00:00Z', subject.id, 1);
  const preferences = {
    subjectId: subject.id, format: 'ONLINE', windows: [{ start: '11:00', end: '13:00' }], allowProvider: true,
  };
  async function recommendations(body = preferences) {
    const result = await request('/recommendations', { method: 'POST', body, session: cookie });
    assert.equal(result.status, 200);
    return result.json();
  }
  function assertLocal(result) {
    assert.equal(result.source, 'local');
    assert.deepEqual(result.groups.map(({ id }) => id), ['right-first', 'right-late', 'no-time']);
  }
  async function snapshot() {
    return Promise.all([
      db.studyGroup.findMany({ orderBy: { id: 'asc' } }),
      db.membership.findMany({ orderBy: [{ groupId: 'asc' }, { userId: 'asc' }] }),
    ]);
  }

  await t.test('AC-13 real timeout yields a labelled deterministic local result without writes', async () => {
    mode = 'timeout';
    const before = await snapshot();
    const calls = modelCalls;
    const result = await recommendations();
    assertLocal(result);
    assert.equal(result.providerFailed, true);
    assert.equal(failures.at(-1), 'DeadlineError');
    assert.equal(modelCalls, calls + 1);
    assert.deepEqual(await snapshot(), before);
  });

  await t.test('AC-14 rejects foreign and duplicate IDs, requires consent, then rechecks returned seats', async () => {
    const before = await snapshot();
    mode = 'invalid';
    assertLocal(await recommendations());
    mode = 'duplicate';
    assertLocal(await recommendations());
    assert.deepEqual(failures.slice(-2), ['invalid_candidate_ids', 'invalid_candidate_ids']);
    const calls = modelCalls;
    assertLocal(await recommendations({ ...preferences, allowProvider: false }));
    assert.equal(modelCalls, calls);
    mode = 'valid';
    const model = await recommendations();
    assert.equal(model.source, 'model');
    assert.deepEqual(model.groups.map(({ id }) => id), ['right-late', 'right-first']);
    assert.deepEqual(await snapshot(), before);
    mode = 'recheck';
    changeAvailability = () => study.update('right-first', owner.id, { capacity: 1 });
    const rechecked = await recommendations();
    assert.equal(rechecked.source, 'local');
    assert.equal(failures.at(-1), 'stale_candidates');
    assert.ok(!rechecked.groups.some(({ id }) => id === 'right-first' || id === 'foreign'));
  });

  await t.test('AC-8 stdio authenticates all project tools and keeps duplicate membership unique', async () => {
    const service = mcpAuthService(data);
    const token = randomToken();
    await service.configure(local.email, token, false);
    await withMcp(t, url.href, token, async (rpc) => {
      const tools = await rpc('tools/list');
      assert.ok(tools.result.tools.some(({ name }) => name === 'find_lecture'));
      assert.ok(tools.result.tools.some(({ name }) => name === 'join_study_group'));
      const call = (name, args) => rpc('tools/call', { name, arguments: args }).then(({ result }) => result);
      const search = await call('search_study_groups', { subjectId: subject.id, format: 'ONLINE' });
      assert.equal(search.isError, false);
      assert.ok(JSON.parse(search.content[0].text).every((item) => item.subjectId === subject.id && item.format === 'ONLINE'));
      assert.equal((await call('join_study_group', { groupId: 'right-late', userId: owner.id })).isError, true);
      assert.equal((await call('join_study_group', { groupId: 'right-late' })).isError, false);
      const duplicate = await call('join_study_group', { groupId: 'right-late' });
      assert.equal(duplicate.isError, true);
      assert.match(duplicate.content[0].text, /already a member/);
      const mine = await call('list_my_study_groups', {});
      assert.deepEqual(JSON.parse(mine.content[0].text).map(({ id }) => id), ['right-late']);
      assert.equal(await db.membership.count({ where: { groupId: 'right-late', userId: local.id } }), 1);
      await service.configure(local.email, undefined, true);
      assert.equal((await call('list_my_study_groups', {})).isError, true);
    });
    await withMcp(t, url.href, '', async (rpc) => {
      const result = await rpc('tools/call', { name: 'search_study_groups', arguments: {} });
      assert.match(result.result.content[0].text, /MCP_TOKEN/);
      assert.equal((await rpc('tools/call', { name: 'find_lecture', arguments: { number: 5 } })).result.isError, false);
    });
  });
});

async function withMcp(t, database, token, work) {
  const child = spawn(process.execPath, ['mcp-server/server.js'], {
    env: { ...process.env, DATABASE_URL: database, MCP_TOKEN: token }, stdio: ['pipe', 'pipe', 'ignore'],
  });
  const exited = once(child, 'exit');
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  try {
    await work(async (method, params) => {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n');
      const reply = JSON.parse((await lines.next()).value);
      assert.equal(reply.id, id);
      return reply;
    });
  } finally {
    child.stdin.end();
    await exited;
  }
}
