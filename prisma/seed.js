import 'dotenv/config';
import process from 'node:process';
import bcrypt from 'bcrypt';
import { prisma } from '../src/db/prisma.js';

if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SEED !== 'true') {
  console.error('Refusing to seed: set ALLOW_SEED=true to run on this environment');
  process.exit(1);
}

try {
  const password_hash = await bcrypt.hash('demo-password', 10);
  const lead = await prisma.user.upsert({
    where: { email: 'lead@example.com' },
    update: {},
    create: {
      name: 'Demo Lead',
      email: 'lead@example.com',
      password_hash,
      role: 'team_lead',
    },
  });
  const existing = await prisma.project.findFirst({
    where: { owner_id: lead.id, name: 'Demo project' },
  });
  if (!existing) {
    await prisma.project.create({
      data: {
        name: 'Demo project',
        owner_id: lead.id,
        members: { create: { user_id: lead.id, role: 'owner' } },
      },
    });
  }
  console.log('seed done');
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
