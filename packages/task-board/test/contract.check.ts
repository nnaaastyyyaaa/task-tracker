// Compile-time check: the implementation must satisfy the published contract,
// and a minimal adapter set must satisfy the ports.
import { TaskService as Impl } from '../src/index.js';
import type {
  ProjectAccess,
  TaskPage,
  TaskService,
  TaskStore,
  UserDirectory,
} from '../types/index.js';

declare const store: TaskStore;
declare const access: ProjectAccess;
declare const users: UserDirectory;

const service: TaskService = new Impl({ store, access, users, defaultLimit: 100 });
const page: Promise<TaskPage> = service.listByProject({ id: 1 }, 10, {
  assignee: 'me',
  limit: '50',
  cursor: undefined,
});
void page;
