import { PrismaClient } from '@prisma/client';

const db = new PrismaClient();
try {
  const [subject] = await Promise.all(['Web Development', 'Databases', 'Algorithms'].map((name) =>
    db.subject.upsert({ where: { name }, update: {}, create: { name } }),
  ));
  const organizer = await db.user.upsert({
    where: { email: 'demo-organizer@example.invalid' },
    update: {},
    create: { email: 'demo-organizer@example.invalid' },
  });
  await db.studyGroup.upsert({
    where: { id: 'demo-web-group' },
    update: {},
    create: {
      id: 'demo-web-group',
      title: 'Web Development practice',
      capacity: 4,
      format: 'IN_PERSON',
      organizerId: organizer.id,
      subjectId: subject.id,
      memberships: { create: { userId: organizer.id } },
      studySessions: { create: {
        startsAt: new Date('2027-01-12T16:00:00+02:00'),
        endsAt: new Date('2027-01-12T17:00:00+02:00'),
        format: 'IN_PERSON',
        location: 'TU-Sofia library',
      } },
    },
  });
} finally {
  await db.$disconnect();
}
