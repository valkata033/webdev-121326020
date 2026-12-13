import { PrismaClient } from '@prisma/client';
import { repository } from './data/repository.mjs';
import { mcpAuthService } from './services/mcp-auth.mjs';
import { studyService } from './services/study.mjs';

const db = new PrismaClient();
const data = repository(db);
export const mcpAuth = mcpAuthService(data);
export const study = studyService(data);
export const close = () => db.$disconnect();
