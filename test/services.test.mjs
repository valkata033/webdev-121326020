import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { once } from 'node:events';
import { createApp } from '../src/http/app.mjs';
import { callProjectTool, projectTools } from '../mcp-server/project-tools.mjs';
import { authService, digest, randomToken } from '../src/services/auth.mjs';
import { googleAuthService } from '../src/services/google-auth.mjs';
import { mcpAuthService } from '../src/services/mcp-auth.mjs';
import { recommendationService } from '../src/services/recommendations.mjs';
import { DomainError } from '../src/services/errors.mjs';
import { googleProvider } from '../src/providers/google.mjs';
import { openAIClient } from '../src/model/openai.mjs';
import { studyService } from '../src/services/study.mjs';

async function localApi(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port + '/api';
}

test('R2 AC-12 the API rejects impossible dates before creating or updating meetings', async (t) => {
  const writes = [];
  const record = (...args) => { writes.push(args); return {}; };
  const api = await localApi(t, {
    auth: { authenticate: () => ({ id: 'organizer' }) },
    study: { schedule: record, updateSession: record },
  });
  const data = {
    startsAt: '2027-02-29T10:00:00Z', endsAt: '2027-03-01T12:00:00Z',
    format: 'IN_PERSON', location: 'Library',
  };
  for (const [method, suffix] of [['POST', ''], ['PUT', '/meeting']]) {
    const url = api + '/groups/group/sessions' + suffix;
    const response = await fetch(url, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    assert.equal(response.status, 400, method);
    assert.match((await response.json()).error, /startsAt/);
  }
  assert.equal(writes.length, 0);

  const valid = await fetch(api + '/groups/group/sessions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, startsAt: '2028-02-29T10:00:00+02:00', endsAt: '2028-02-29T11:00:00+02:00' }),
  });
  assert.equal(valid.status, 201);
  await valid.json();
  assert.equal(writes[0][2].startsAt.toISOString(), '2028-02-29T08:00:00.000Z');
});

test('R4 catalogue and join normalize identifiers consistently across HTTP and MCP', async (t) => {
  const user = { id: 'student' };
  const group = { id: 'group', title: 'Study group', subjectId: 'math', format: 'ONLINE', availableSeats: 2, capacity: 3 };
  const joins = [];
  const study = {
    groups: ({ subjectId }) => subjectId === 'math' ? [group] : [],
    join: (id, actor) => { joins.push([id, actor]); return group; },
  };
  const api = await localApi(t, { auth: { authenticate: () => user }, study });
  const services = { mcpAuth: { authenticate: () => user }, study };
  const tool = (name, args) => callProjectTool(projectTools.find((item) => item.name === name), args, services, 'test');
  const catalogue = await fetch(api + '/groups?subjectId=%20math%20');
  assert.equal(catalogue.status, 200);
  assert.deepEqual(await catalogue.json(), [group]);
  assert.deepEqual(await tool('search_study_groups', { subjectId: ' math ' }), [group]);

  const join = await fetch(api + '/groups/%20group%20/members', { method: 'POST' });
  assert.equal(join.status, 201);
  await join.json();
  assert.deepEqual(await tool('join_study_group', { groupId: ' group ' }), { groupId: 'group', joined: true });
  assert.deepEqual(joins, [['group', 'student'], ['group', 'student']]);
});

test('R5 unsupported JSON charset or encoding is a 415 client error', async (t) => {
  const api = await localApi(t, {
    auth: { register: () => assert.fail('Invalid JSON must not reach registration') },
  });
  for (const headers of [
    { 'Content-Type': 'application/json; charset=iso-8859-1' },
    { 'Content-Type': 'application/json', 'Content-Encoding': 'unknown' },
  ]) {
    const response = await fetch(api + '/auth/register', { method: 'POST', headers, body: '{}' });
    assert.equal(response.status, 415);
    assert.deepEqual(await response.json(), { error: 'Unsupported request media type.' });
  }
});

test('local accounts persist only hashes and revoke sessions on logout', async () => {
  let user;
  let session;
  const auth = authService({
    createUser: (input) => {
      if (user) return null;
      user = { id: 'student', ...input };
      return { id: user.id, email: user.email };
    },
    userByEmail: (email) => email === user.email ? user : null,
    createSession: (input) => { session = input; },
    session: (hash) => hash === session?.tokenHash ? { ...session, user } : null,
    deleteSession: (hash) => {
      assert.equal(hash, session.tokenHash);
      session = null;
    },
  });
  const credentials = { email: ' Student@EXAMPLE.INVALID ', password: randomUUID() };
  const registered = await auth.register(credentials);
  assert.equal(registered.email, 'student@example.invalid');
  assert.equal(registered.passwordHash, undefined);
  assert.notEqual(user.passwordHash, credentials.password);
  await assert.rejects(auth.register(credentials), { code: 'conflict' });
  await assert.rejects(auth.authenticate(), { code: 'unauthorized' });
  await assert.rejects(auth.login({ ...credentials, email: 'other@example.invalid' }), { code: 'unauthorized' });
  await assert.rejects(auth.login({ ...credentials, password: randomUUID() }), { code: 'unauthorized' });
  assert.equal(session, undefined);
  const login = await auth.login(credentials);
  assert.equal(session.userId, registered.id);
  assert.equal(session.tokenHash, createHash('sha256').update(login.token).digest('hex'));
  assert.equal((await auth.authenticate(login.token)).id, registered.id);
  session.expiresAt = new Date(0);
  await assert.rejects(auth.authenticate(login.token), { code: 'unauthorized' });
  await auth.logout(login.token);
  await assert.rejects(auth.authenticate(login.token), { code: 'unauthorized' });
});

test('group service enforces membership, capacity and organizer rules', async () => {
  const members = new Set(['owner']);
  let group = { id: 'group', organizerId: 'owner', capacity: 2, availableSeats: 1 };
  let meeting;
  const actions = {
    subject: (id) => id === 'subject',
    member: (id) => members.has(id),
    join: (id) => { members.add(id); group.availableSeats--; },
    leave: (id) => { members.delete(id); group.availableSeats++; },
    update: (input) => Object.assign(group, input),
    remove: () => { group = null; },
    schedule: (input) => input,
    session: (id) => id === 'meeting' && meeting,
    updateSession: (_id, input) => { meeting = input; return meeting; },
    removeSession: () => { meeting = null; },
  };
  const service = studyService({
    subject: actions.subject,
    subjects: () => ['subject'],
    groups: (filters) => filters,
    group: () => group,
    createGroup: (input) => input,
    withGroup: async (id, work) => work(id === group?.id ? group : null, actions),
  });
  assert.deepEqual(service.subjects(), ['subject']);
  assert.deepEqual(service.groups({ format: 'ONLINE' }), { format: 'ONLINE' });
  assert.deepEqual(service.mine('owner'), { memberships: { some: { userId: 'owner' } } });
  assert.equal((await service.detail('group')).availableSeats, 1);
  await assert.rejects(service.create('owner', { subjectId: 'missing' }), { code: 'missing' });
  assert.equal((await service.create('owner', { subjectId: 'subject' })).organizerId, 'owner');
  await assert.rejects(service.join('missing', 'member'), { code: 'missing' });
  await assert.rejects(service.update('group', 'member', { title: 'Denied' }), { code: 'forbidden' });
  await assert.rejects(service.transfer('group', 'owner', 'owner'), { code: 'invalid' });
  await assert.rejects(service.transfer('group', 'owner', 'member'), { code: 'invalid' });
  await assert.rejects(service.leave('group', 'owner'), { code: 'conflict' });
  await assert.rejects(service.leave('group', 'member'), { code: 'missing' });
  await service.join('group', 'member');
  await assert.rejects(service.join('group', 'member'), { code: 'conflict', message: /already/ });
  await assert.rejects(service.join('group', 'other'), { code: 'conflict', message: /full/ });
  await assert.rejects(service.update('group', 'owner', { capacity: 1 }), { code: 'conflict' });
  await assert.rejects(service.update('group', 'owner', { subjectId: 'missing' }), { code: 'missing' });
  await service.update('group', 'owner', { subjectId: 'subject', capacity: 2 });
  await service.update('group', 'owner', { title: 'Practice' });
  await assert.rejects(service.schedule('group', 'owner', { startsAt: 2, endsAt: 1 }), { code: 'invalid' });
  assert.deepEqual(await service.schedule('group', 'owner', { startsAt: 1, endsAt: 2 }), { startsAt: 1, endsAt: 2 });
  const sessionInput = { startsAt: 1, endsAt: 2, location: 'Lab' };
  await assert.rejects(service.updateSession('group', 'owner', 'meeting', sessionInput), { code: 'missing' });
  meeting = { ...sessionInput, link: 'https://example.invalid' };
  assert.deepEqual(await service.updateSession('group', 'owner', 'meeting', sessionInput), { ...sessionInput, link: null });
  await assert.rejects(service.removeSession('group', 'member', 'meeting'), { code: 'forbidden' });
  await service.removeSession('group', 'owner', 'meeting');
  assert.equal(meeting, null);
  assert.equal((await service.transfer('group', 'owner', 'member')).organizerId, 'member');
  await service.leave('group', 'owner');
  assert.deepEqual([...members], ['member']);
  await service.remove('group', 'member');
  await assert.rejects(service.detail('group'), { code: 'missing' });
});

test('Google OAuth rejects expired, revoked or invalid flows and handles identity races', async () => {
  const local = { id: 'local', email: 'local@example.invalid' };
  const other = { id: 'other', email: 'other@example.invalid' };
  const token = randomToken();
  const flows = new Map();
  let claims;
  let identity;
  let winner;
  let link;
  let authError;
  const data = {
    saveOAuthFlow: (flow) => flows.set(flow.stateHash, flow),
    consumeOAuthFlow(hash) {
      const flow = flows.get(hash);
      flows.delete(hash);
      return flow;
    },
    identityUser() {
      const result = identity;
      identity = winner;
      return result;
    },
    linkIdentity: () => link,
    createExternalUser: () => null,
  };
  const auth = {
    authenticate() {
      if (authError) throw authError;
      return local;
    },
    verifyPassword() {},
    issueSession: (user) => ({ user }),
  };
  const provider = {
    authorizationUrl: ({ state }) => '/authorize?state=' + state,
    exchange: (_code, flow) => ({
      authorizedParty: true, nonce: flow.nonce, verified: true, subject: 'subject',
      email: local.email, ...claims,
    }),
  };
  const service = googleAuthService(data, auth, provider);
  const finish = (flow, sessionToken = token) => service.complete({
    state: flow.state, browserState: flow.state, code: 'code', token: sessionToken,
  });
  const expired = await service.start();
  flows.get(digest(expired.state)).expiresAt = new Date(0);
  assert.deepEqual(await finish(expired), { code: 'invalid' });
  const noCode = await service.start();
  assert.deepEqual(await service.complete({ state: noCode.state, browserState: noCode.state }), { code: 'invalid' });
  const wrongSession = await service.startLink(token, 'password');
  assert.deepEqual(await finish(wrongSession, randomToken()), { code: 'invalid' });

  const revoked = await service.startLink(token, 'password');
  authError = new DomainError('unauthorized', 'Revoked session.');
  assert.deepEqual(await finish(revoked), { code: 'invalid' });
  authError = undefined;
  const unavailable = await service.startLink(token, 'password');
  authError = new Error('test data error');
  await assert.rejects(finish(unavailable), authError);
  authError = undefined;

  for (const invalid of [{ subject: 1 }, { subject: '' }, { subject: 'a'.repeat(256) },
    { email: 1 }, { email: 'a'.repeat(255) }, { email: 'invalid-address' }]) {
    claims = invalid;
    assert.deepEqual(await finish(await service.start()), { code: 'invalid' });
  }
  claims = undefined;
  identity = other;
  assert.deepEqual(await finish(await service.startLink(token, 'password')), { code: 'conflict' });
  identity = undefined;
  winner = local;
  link = false;
  assert.deepEqual(await finish(await service.startLink(token, 'password')), { code: 'linked' });
  identity = undefined;
  winner = other;
  assert.deepEqual(await finish(await service.startLink(token, 'password')), { code: 'conflict' });
  identity = undefined;
  winner = undefined;
  assert.deepEqual(await finish(await service.startLink(token, 'password')), { code: 'conflict' });
  winner = local;
  assert.deepEqual(await finish(await service.start()), { code: 'signed-in', session: { user: local } });
});

test('MCP tokens expire, are hashed and rotate independently of web sessions', async () => {
  const user = { id: 'user', email: 'user@example.invalid' };
  let credential;
  let storedHash;
  const service = mcpAuthService({
    userByEmail: (email) => email === user.email ? user : null,
    mcpCredential: (hash) => hash === storedHash ? credential : null,
    setMcpCredential(id, hash, expiresAt) {
      assert.equal(id, user.id);
      storedHash = hash;
      credential = { expiresAt, user };
    },
    revokeMcpCredential() { credential = null; },
  });
  const token = randomToken();
  await assert.rejects(service.authenticate(), { code: 'unauthorized' });
  await assert.rejects(service.configure('missing@example.invalid', token, false), { code: 'missing' });
  await assert.rejects(service.configure(user.email, 'invalid', false), { code: 'invalid' });
  await service.configure(' USER@EXAMPLE.INVALID ', token, false);
  assert.equal(storedHash, digest(token));
  assert.deepEqual(await service.authenticate(token), user);
  credential.expiresAt = new Date(0);
  await assert.rejects(service.authenticate(token), { code: 'unauthorized' });
  const replacement = randomToken();
  await service.configure(user.email, replacement, false);
  await assert.rejects(service.authenticate(token), { code: 'unauthorized' });
  await service.configure(user.email, undefined, true);
  await assert.rejects(service.authenticate(replacement), { code: 'unauthorized' });
});

test('recommendation fallback handles overnight preferences, ties and malformed model results', async () => {
  const now = () => Date.parse('2030-01-15T00:00:00Z');
  const at = (hours) => '2030-01-15T' + hours + ':00Z';
  const group = (id, times) => ({ id, format: 'ONLINE', availableSeats: 2,
    studySessions: times.map((startsAt) => ({ startsAt })) });
  let groups = [group('b', [at('01:00')]), group('a', [at('01:00')]), group('no-meeting', []),
    group('daytime', [at('07:00')]), group('evening', [at('21:00')])];
  const data = {
    subject: (id) => id === 'subject' ? { name: 'Algorithms' } : null,
    groups: () => groups,
  };
  const prefs = { subjectId: 'subject', format: null, windows: [{ start: '22:00', end: '04:00' }], allowProvider: true };
  const local = recommendationService(data, null, { now });
  assert.deepEqual(await local('user', { ...prefs, subjectId: 'missing' }), { source: 'local', groups: [] });
  assert.deepEqual((await local('user', prefs)).groups.map(({ id }) => id), ['a', 'b', 'evening']);
  const noTime = await local('user', { ...prefs, windows: [] });
  assert.deepEqual(noTime.groups.map(({ id }) => id), ['a', 'b', 'daytime']);
  let response;
  let calls = 0;
  const recommend = recommendationService(data, { rank() { calls++; return response; } }, { now });
  for (response of [undefined, {}, { ids: [] }, { ids: ['c1', 'c2', 'c3', 'c4'] }, { ids: [1] }]) {
    assert.equal((await recommend('user', prefs)).source, 'local');
  }
  groups = [];
  assert.deepEqual(await recommend('user', prefs), { source: 'local', groups: [] });
  assert.equal(calls, 5);
  groups = [group('no-meeting', []), group('past-only', ['2029-01-01T12:00:00Z'])];
  response = { ids: ['c1'] };
  assert.equal((await recommend('user', prefs)).source, 'model');
  const unavailable = recommendationService(data, { rank() { throw new Error('test outage'); } }, { now });
  assert.equal((await unavailable('user', prefs)).providerFailed, true);
});

test('Google adapter builds a PKCE authorization URL and passes the exchanged token to the verifier', async () => {
  const callbackUrl = 'http://localhost:5173/api/auth/google/callback';
  const config = { clientId: randomUUID(), clientSecret: randomUUID(), callbackUrl };
  const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken(), linking: true };
  const idToken = randomUUID();
  const provider = googleProvider(config, {
    async request(url, options) {
      assert.equal(url, 'https://oauth2.googleapis.com/token');
      assert.equal(options.body.get('code_verifier'), flow.verifier);
      assert.equal(options.body.get('redirect_uri'), callbackUrl);
      return Response.json({ id_token: idToken });
    },
    async verify(options) {
      assert.deepEqual(options, { idToken, audience: config.clientId });
      return { getPayload: () => ({ sub: 'subject', email: 'user@example.invalid', email_verified: true,
        nonce: flow.nonce, azp: config.clientId }) };
    },
  });
  assert.equal(googleProvider(), null);
  assert.throws(() => googleProvider({ ...config, callbackUrl: 'http://example.invalid/api/auth/google/callback' }));
  const authorization = new URL(provider.authorizationUrl(flow));
  assert.equal(authorization.origin, 'https://accounts.google.com');
  assert.equal(authorization.searchParams.get('state'), flow.state);
  assert.equal(authorization.searchParams.get('nonce'), flow.nonce);
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(!authorization.href.includes(flow.verifier));
  assert.equal(authorization.searchParams.get('prompt'), 'select_account');
  assert.deepEqual(await provider.exchange('code', flow), {
    subject: 'subject', email: 'user@example.invalid', verified: true, nonce: flow.nonce, authorizedParty: true,
  });
});

test('OpenAI adapter uses structured output with storage disabled and surfaces provider failures', async () => {
  const signal = new AbortController().signal;
  const input = { subject: 'Algorithms', candidates: [{ id: 'c1', format: 'ONLINE' }] };
  let response = Response.json({ status: 'completed', output: [
    { type: 'reasoning', summary: [] },
    { type: 'message', content: [
      { type: 'output_text', text: '{"ids":' },
      { type: 'output_text', text: '["c1"]}' },
    ] },
  ] });
  const logs = [];
  const client = openAIClient({ apiKey: randomToken(), model: 'gpt-6-luna' }, async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(options.signal, signal);
    const body = JSON.parse(options.body);
    assert.deepEqual(JSON.parse(body.input), input);
    assert.equal(body.store, false);
    assert.equal(body.text.format.strict, true);
    assert.deepEqual(body.text.format.schema.properties.ids.items.enum, ['c1']);
    assert.deepEqual(body.reasoning, { effort: 'none' });
    assert.equal(body.max_output_tokens, 512);
    return response;
  }, (line) => logs.push(JSON.parse(line)));
  assert.equal(openAIClient(), null);
  assert.deepEqual(await client.rank(input, { signal }), { ids: ['c1'] });
  assert.deepEqual(logs, []);

  const privateText = 'private@example.invalid';
  response = Response.json({ error: {
    code: 'insufficient_quota', message: privateText, param: privateText,
  } }, { status: 429, headers: { 'x-request-id': 'req_a11ce0' } });
  await assert.rejects(client.rank(input, { signal }), (error) => {
    client.reportFailure(error, 150);
    return error.reason === 'http_error';
  });
  assert.deepEqual(logs.at(-1), {
    event: 'openai_recommendation_fallback', reason: 'http_error', elapsedMs: 150,
    maxOutputTokens: 512, reasoningEffort: 'none', httpStatus: 429,
    errorCode: 'insufficient_quota', requestId: 'req_a11ce0',
  });
  response = Response.json({
    status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' },
    usage: { output_tokens: 512, output_tokens_details: { reasoning_tokens: 510 } }, output: [],
  });
  await assert.rejects(client.rank(input, { signal }), (error) => {
    client.reportFailure(error, 600);
    return error.reason === 'response_not_completed';
  });
  assert.equal(logs.at(-1).incompleteReason, 'max_output_tokens');
  assert.equal(logs.at(-1).reasoningTokens, 510);
  assert.ok(!JSON.stringify(logs).includes(privateText));

  response = Response.json({ status: 'completed', output: [
    { type: 'message', content: [{ type: 'refusal', refusal: privateText }] },
  ] });
  await assert.rejects(client.rank(input, { signal }), { reason: 'refusal' });
  response = Response.json({ status: 'completed', output: [
    { type: 'message', content: [{ type: 'output_text', text: privateText }] },
  ] });
  await assert.rejects(client.rank(input, { signal }), { reason: 'invalid_output_json' });
  response = Response.json({ status: 'completed', output: [] });
  await assert.rejects(client.rank(input, { signal }), { reason: 'missing_output_text' });

  const otherModel = openAIClient({ apiKey: randomToken(), model: 'test-model' }, (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(Object.hasOwn(body, 'reasoning'), false);
    throw new Error(privateText);
  });
  await assert.rejects(otherModel.rank(input, { signal }), { reason: 'network_error', message: 'network_error' });
});
