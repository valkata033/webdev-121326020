import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { PrismaClient } from '@prisma/client';
import { test } from 'node:test';
import { repository } from '../src/data/repository.mjs';
import { createApp } from '../src/http/app.mjs';
import { authService } from '../src/services/auth.mjs';
import { studyService } from '../src/services/study.mjs';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('Express and PostgreSQL acceptance tests', { skip: !databaseUrl && 'Set TEST_DATABASE_URL' }, async (t) => {
  const url = new URL(databaseUrl);
  url.searchParams.set('schema', 'test_' + randomUUID().replaceAll('-', ''));
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url.href }, stdio: 'pipe',
  });

  const db = new PrismaClient({ datasourceUrl: url.href });
  t.after(() => db.$disconnect());
  const data = repository(db);
  const app = createApp({ auth: authService(data), study: studyService(data), health: data.ping });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));

  async function request(path, { method = 'GET', body, cookie } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
      method, headers, body: JSON.stringify(body),
    });
    return {
      status: response.status,
      cookie: response.headers.get('set-cookie'),
      body: response.status === 204 ? undefined : await response.json(),
    };
  }

  const password = randomUUID();
  async function account(name) {
    const credentials = { email: name + '@example.invalid', password };
    const register = await request('/api/auth/register', { method: 'POST', body: credentials });
    assert.equal(register.status, 201);
    const login = await request('/api/auth/login', { method: 'POST', body: credentials });
    assert.equal(login.status, 200);
    return { ...login.body, cookie: login.cookie.split(';')[0] };
  }
  const owner = await account('OWNER');
  const first = await account('first');
  const second = await account('second');
  const subject = await db.subject.create({ data: { name: 'Web Development' } });
  const other = await db.subject.create({ data: { name: 'Databases' } });

  async function create(subjectId = subject.id) {
    const result = await request('/api/groups', {
      method: 'POST', cookie: owner.cookie, body: { title: 'Practice', subjectId, format: 'ONLINE', capacity: 2 },
    });
    assert.equal(result.status, 201);
    return result.body;
  }
  const join = (group, user) => request('/api/groups/' + group.id + '/members', { method: 'POST', cookie: user.cookie });
  const leave = (group, user) => request('/api/groups/' + group.id + '/members/me', {
    method: 'DELETE', cookie: user.cookie,
  });
  const memberships = (group) => db.membership.findMany({ where: { groupId: group.id } });

  await t.test('AC-1 login normalizes email, issues a server session and unlocks catalogue', async () => {
    assert.equal((await request('/health')).status, 200);
    assert.equal((await request('/api/groups')).status, 401);
    const login = await request('/api/auth/login', {
      method: 'POST', body: { email: ' OWNER@EXAMPLE.INVALID ', password },
    });
    assert.equal(login.status, 200);
    assert.equal(login.body.id, owner.id);
    assert.match(login.cookie, /HttpOnly/i);
    assert.match(login.cookie, /SameSite=Lax/i);
    assert.equal((await request('/api/groups', { cookie: login.cookie.split(';')[0] })).status, 200);
    const user = await db.user.findUniqueOrThrow({ where: { id: owner.id } });
    assert.notEqual(user.passwordHash, password);
    const sessions = await db.session.findMany({ where: { userId: owner.id } });
    assert.ok(sessions.some((session) => session.expiresAt > new Date()));
    assert.ok(sessions.every((session) => !login.cookie.includes(session.tokenHash)));
    const logout = await request('/api/auth/logout', { method: 'POST', cookie: login.cookie.split(';')[0] });
    assert.equal(logout.status, 204);
    assert.equal((await request('/api/auth/me', { cookie: login.cookie.split(';')[0] })).status, 401);
    assert.equal(await db.session.count({ where: { userId: owner.id } }), sessions.length - 1);
  });

  await t.test('AC-2 wrong password and unknown email return the same error without inserting a session', async () => {
    const before = await db.session.count();
    for (const email of [owner.email, 'missing@example.invalid']) {
      const result = await request('/api/auth/login', { method: 'POST', body: { email, password: randomUUID() } });
      assert.equal(result.status, 401);
      assert.deepEqual(result.body, { error: 'Invalid email or password.' });
      assert.equal(result.cookie, null);
    }
    assert.equal(await db.session.count(), before);
  });

  await t.test('AC-5 subject and format filters return matching groups without writes', async () => {
    const target = await create();
    await create(other.id);
    const groups = await db.studyGroup.findMany({ orderBy: { id: 'asc' } });
    const members = await db.membership.findMany({ orderBy: [{ groupId: 'asc' }, { userId: 'asc' }] });
    const filtered = await request('/api/groups?subjectId=' + subject.id + '&format=ONLINE', { cookie: owner.cookie });
    assert.equal(filtered.status, 200);
    assert.deepEqual(filtered.body.map((group) => group.id), [target.id]);
    assert.deepEqual(await db.studyGroup.findMany({ orderBy: { id: 'asc' } }), groups);
    assert.deepEqual(await db.membership.findMany({ orderBy: [{ groupId: 'asc' }, { userId: 'asc' }] }), members);
    const catalogue = await request('/api/subjects', { cookie: owner.cookie });
    assert.deepEqual(catalogue.body.map(({ id }) => id), [other.id, subject.id]);
  });

  await t.test('AC-6 group creation stores organizer membership and one free seat', async () => {
    const group = await create();
    assert.equal(group.availableSeats, 1);
    assert.equal((await db.studyGroup.findUniqueOrThrow({ where: { id: group.id } })).organizerId, owner.id);
    assert.deepEqual(await memberships(group), [{ groupId: group.id, userId: owner.id }]);
  });

  await t.test('AC-7 simultaneous joins allocate the last seat exactly once', async () => {
    const group = await create();
    const results = await Promise.all([join(group, first), join(group, second)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
    const winner = results.find(({ status }) => status === 201).body.userId;
    assert.match(results.find(({ status }) => status === 409).body.error, /full/);
    assert.deepEqual(new Set((await memberships(group)).map(({ userId }) => userId)), new Set([owner.id, winner]));
    const repeated = await join(group, winner === first.id ? first : second);
    assert.equal(repeated.status, 409);
    assert.match(repeated.body.error, /already a member/);
    assert.equal((await memberships(group)).length, 2);
  });

  await t.test('AC-9 member cannot edit another organizer’s group', async () => {
    const group = await create();
    assert.equal((await join(group, first)).status, 201);
    const result = await request('/api/groups/' + group.id, {
      method: 'PATCH', cookie: first.cookie, body: { title: 'Changed' },
    });
    assert.equal(result.status, 403);
    assert.equal((await db.studyGroup.findUniqueOrThrow({ where: { id: group.id } })).title, group.title);
  });

  await t.test('AC-10 organizer cannot leave before transfer', async () => {
    const group = await create();
    const result = await leave(group, owner);
    assert.equal(result.status, 409);
    assert.match(result.body.error, /Transfer.*delete/);
    assert.deepEqual(await memberships(group), [{ groupId: group.id, userId: owner.id }]);
    assert.equal((await db.studyGroup.findUniqueOrThrow({ where: { id: group.id } })).organizerId, owner.id);
  });

  await t.test('AC-11 transfer to current member permits former organizer to leave', async () => {
    const group = await create();
    assert.equal((await join(group, first)).status, 201);
    const transfer = (userId) => request('/api/groups/' + group.id + '/organizer', {
      method: 'PUT', cookie: owner.cookie, body: { userId },
    });
    assert.equal((await transfer(second.id)).status, 400);
    assert.equal((await transfer(first.id)).status, 200);
    assert.equal((await leave(group, owner)).status, 204);
    assert.equal((await db.studyGroup.findUniqueOrThrow({ where: { id: group.id } })).organizerId, first.id);
    assert.deepEqual(await memberships(group), [{ groupId: group.id, userId: first.id }]);
    const mine = await request('/api/groups/mine', { cookie: owner.cookie });
    assert.ok(!mine.body.some(({ id }) => id === group.id));
  });

  await t.test('AC-12 organizer schedules a separate meeting visible to the member', async () => {
    const group = await create();
    assert.equal((await join(group, first)).status, 201);
    const body = {
      format: 'ONLINE', startsAt: '2027-01-12T10:00:00Z', endsAt: '2027-01-12T11:00:00Z',
      link: 'https://example.invalid/study',
    };
    const path = '/api/groups/' + group.id + '/sessions';
    assert.equal((await request(path, { method: 'POST', body, cookie: first.cookie })).status, 403);
    assert.equal((await request(path, {
      method: 'POST', body: { ...body, endsAt: body.startsAt }, cookie: owner.cookie,
    })).status, 400);
    const result = await request(path, { method: 'POST', body, cookie: owner.cookie });
    assert.equal(result.status, 201);
    const detail = await request('/api/groups/' + group.id, { cookie: first.cookie });
    assert.deepEqual(detail.body.studySessions, [result.body]);
    assert.deepEqual(
      new Set(detail.body.participants.map(({ id }) => id)),
      new Set([owner.id, first.id]),
    );
    assert.ok(detail.body.participants.every(({ label }) => !label.includes('@')));
    assert.equal(await db.studySession.count({ where: { groupId: group.id, id: result.body.id } }), 1);
    const meetingPath = path + '/' + result.body.id;
    const onCampus = { ...body, format: 'IN_PERSON', location: 'Library' };
    assert.equal((await request(meetingPath, { method: 'PUT', body: onCampus, cookie: first.cookie })).status, 403);
    assert.equal((await request(meetingPath, { method: 'DELETE', cookie: first.cookie })).status, 403);
    const anotherGroup = await create();
    const wrongPath = '/api/groups/' + anotherGroup.id + '/sessions/' + result.body.id;
    assert.equal((await request(wrongPath, { method: 'DELETE', cookie: owner.cookie })).status, 404);
    const edited = await request(meetingPath, { method: 'PUT', body: onCampus, cookie: owner.cookie });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.link, null);
    assert.equal(edited.body.location, 'Library');
    assert.equal((await request(meetingPath, { method: 'DELETE', cookie: owner.cookie })).status, 204);
    assert.equal(await db.studySession.count({ where: { groupId: group.id } }), 0);
    assert.equal((await request(path, { method: 'POST', body, cookie: owner.cookie })).status, 201);
    const removed = await request('/api/groups/' + group.id, { method: 'DELETE', cookie: owner.cookie });
    assert.equal(removed.status, 204);
    assert.equal(await db.studySession.count({ where: { groupId: group.id } }), 0);
    assert.deepEqual(await memberships(group), []);
  });
});
