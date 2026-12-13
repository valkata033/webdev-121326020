const view = {
  _count: { select: { memberships: true } },
  studySessions: { orderBy: [{ startsAt: 'asc' }, { id: 'asc' }] },
};

function present({ _count, ...group }) {
  return { ...group, availableSeats: group.capacity - _count.memberships };
}

export function repository(db) {
  const publicUser = { id: true, email: true };
  return {
    async createUser(data) {
      try {
        return await db.user.create({ data, select: { id: true, email: true } });
      } catch (error) {
        if (error.code === 'P2002') return null;
        throw error;
      }
    },
    userByEmail: (email) => db.user.findUnique({ where: { email } }),
    createSession: (data) => db.session.create({ data }),
    session: (tokenHash) => db.session.findUnique({
      where: { tokenHash }, include: { user: { select: { id: true, email: true } } },
    }),
    deleteSession: (tokenHash) => db.session.deleteMany({ where: { tokenHash } }),
    async saveOAuthFlow(flow) {
      await db.$transaction([
        db.oAuthFlow.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
        db.oAuthFlow.create({ data: flow }),
      ]);
    },
    async consumeOAuthFlow(stateHash) {
      try {
        return await db.oAuthFlow.delete({ where: { stateHash } });
      } catch (error) {
        if (error.code === 'P2025') return null;
        throw error;
      }
    },
    async identityUser(provider, subject) {
      const identity = await db.externalIdentity.findUnique({
        where: { provider_subject: { provider, subject } },
        select: { user: { select: publicUser } },
      });
      return identity?.user;
    },
    async createExternalUser(email, provider, subject) {
      try {
        return await db.user.create({
          data: { email, identities: { create: { provider, subject } } }, select: publicUser,
        });
      } catch (error) {
        if (error.code === 'P2002') return null;
        throw error;
      }
    },
    async linkIdentity(userId, provider, subject) {
      try {
        await db.externalIdentity.create({ data: { userId, provider, subject } });
        return true;
      } catch (error) {
        if (error.code === 'P2002') return false;
        throw error;
      }
    },
    mcpCredential: (tokenHash) => db.mcpCredential.findUnique({
      where: { tokenHash }, include: { user: { select: publicUser } },
    }),
    setMcpCredential: (userId, tokenHash, expiresAt) => db.mcpCredential.upsert({
      where: { userId }, update: { tokenHash, expiresAt }, create: { userId, tokenHash, expiresAt },
    }),
    revokeMcpCredential: (userId) => db.mcpCredential.deleteMany({ where: { userId } }),
    subjects: () => db.subject.findMany({ orderBy: { name: 'asc' } }),
    subject: (id) => db.subject.findUnique({ where: { id } }),
    async groups(where) {
      const groups = await db.studyGroup.findMany({
        where, include: view, orderBy: [{ title: 'asc' }, { id: 'asc' }],
      });
      return groups.map(present);
    },
    async group(id) {
      const group = await db.studyGroup.findUnique({
        where: { id },
        include: {
          ...view,
          memberships: { select: { user: { select: { id: true, email: true } } } },
        },
      });
      if (!group) return null;
      const { memberships, ...details } = group;
      const participants = memberships.map(({ user }) => ({
        id: user.id,
        label: user.email.split('@')[0],
      })).sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
      const labelCounts = new Map();
      for (const { label } of participants) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
      const labelNumbers = new Map();
      for (const participant of participants) {
        const { label } = participant;
        if (labelCounts.get(label) > 1) {
          const number = (labelNumbers.get(label) ?? 0) + 1;
          labelNumbers.set(label, number);
          participant.label = label + ' (' + number + ')';
        }
      }
      return { ...present(details), participants };
    },
    async createGroup(data) {
      return present(await db.studyGroup.create({
        data: { ...data, memberships: { create: { userId: data.organizerId } } }, include: view,
      }));
    },
    withGroup(id, work) {
      return db.$transaction(async (tx) => {
        // Serialize writes that check capacity, membership or organizer.
        await tx.$queryRaw`SELECT id FROM "StudyGroup" WHERE id = ${id} FOR UPDATE`;
        const group = await tx.studyGroup.findUnique({ where: { id }, include: view });
        const key = (userId) => ({ groupId_userId: { groupId: id, userId } });
        return work(group && present(group), {
          member: (userId) => tx.membership.findUnique({ where: key(userId) }),
          join: (userId) => tx.membership.create({ data: { groupId: id, userId } }),
          leave: (userId) => tx.membership.delete({ where: key(userId) }),
          subject: (subjectId) => tx.subject.findUnique({ where: { id: subjectId } }),
          update: async (data) => present(await tx.studyGroup.update({
            where: { id }, data, include: view,
          })),
          remove: () => tx.studyGroup.delete({ where: { id } }),
          schedule: (data) => tx.studySession.create({ data: { ...data, groupId: id } }),
          session: (sessionId) => tx.studySession.findFirst({ where: { id: sessionId, groupId: id } }),
          updateSession: (sessionId, data) => tx.studySession.update({
            where: { id: sessionId, groupId: id }, data,
          }),
          removeSession: (sessionId) => tx.studySession.delete({ where: { id: sessionId, groupId: id } }),
        });
      }, { isolationLevel: 'ReadCommitted' });
    },
    ping: () => db.$queryRaw`SELECT 1`,
  };
}
