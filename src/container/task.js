import { TaskService } from '../../packages/task-board/src/index.js';
import { PrismaTaskStore } from '../modules/task/prismaTaskStore.js';
import { createProjectAccess, createUserDirectory } from '../modules/task/adapters.js';
import { parseDefaultLimit } from '../modules/task/listLimit.js';
import { projectService } from './project.js';
import { projectMemberService } from './projectMember.js';
import { userService } from './user.js';
import { prisma } from '../db/prisma.js';

export const taskService = new TaskService({
  store: new PrismaTaskStore(prisma),
  access: createProjectAccess({ projectService, projectMemberService }),
  users: createUserDirectory(userService),
  defaultLimit: parseDefaultLimit(process.env.TASK_LIST_DEFAULT_LIMIT),
});
