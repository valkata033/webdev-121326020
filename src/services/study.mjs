import { DomainError } from './errors.mjs';

function requireGroup(group) {
  if (!group) throw new DomainError('missing', 'Study group not found.');
  return group;
}

async function requireSubject(data, subjectId) {
  if (!(await data.subject(subjectId))) throw new DomainError('missing', 'Subject not found.');
}

export function studyService(data) {
  const withGroup = (id, work) => data.withGroup(id, (group, actions) => work(requireGroup(group), actions));
  const organize = (id, userId, work) => withGroup(id, (group, actions) => {
    if (group.organizerId !== userId) throw new DomainError('forbidden', 'Organizer access required.');
    return work(group, actions);
  });

  return {
    subjects: () => data.subjects(),
    groups: (filters) => data.groups(filters),
    mine: (userId) => data.groups({ memberships: { some: { userId } } }),
    detail: async (id) => requireGroup(await data.group(id)),
    async create(userId, input) {
      await requireSubject(data, input.subjectId);
      return data.createGroup({ ...input, organizerId: userId });
    },
    update: (id, userId, input) => organize(id, userId, async (group, actions) => {
      if (input.capacity !== undefined && input.capacity < group.capacity - group.availableSeats) {
        throw new DomainError('conflict', 'Capacity cannot be below current membership.');
      }
      if (input.subjectId) await requireSubject(actions, input.subjectId);
      return actions.update(input);
    }),
    remove: (id, userId) => organize(id, userId, (_group, actions) => actions.remove()),
    join: (id, userId) => withGroup(id, async (group, actions) => {
      if (await actions.member(userId)) throw new DomainError('conflict', 'You are already a member.');
      if (group.availableSeats === 0) throw new DomainError('conflict', 'This study group is full.');
      return actions.join(userId);
    }),
    leave: (id, userId) => withGroup(id, async (group, actions) => {
      if (group.organizerId === userId) {
        throw new DomainError('conflict', 'Transfer the organizer role or delete the group.');
      }
      if (!(await actions.member(userId))) throw new DomainError('missing', 'Membership not found.');
      return actions.leave(userId);
    }),
    transfer: (id, userId, organizerId) => organize(id, userId, async (group, actions) => {
      if (group.organizerId === organizerId || !(await actions.member(organizerId))) {
        throw new DomainError('invalid', 'Choose another current member.');
      }
      return actions.update({ organizerId });
    }),
    schedule: (id, userId, input) => organize(id, userId, (_group, actions) => {
      if (input.startsAt >= input.endsAt) throw new DomainError('invalid', 'End must be after start.');
      return actions.schedule(input);
    }),
  };
}
