import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { authService } from '../src/services/auth.mjs';
import { studyService } from '../src/services/study.mjs';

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
