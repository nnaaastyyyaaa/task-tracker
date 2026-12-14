# task-board

Task domain logic (permissions, validation, status transitions, pagination),
independent of Prisma, Fastify and the rest of the application.

The contract lives in [`types/index.d.ts`](types/index.d.ts). The library talks
to the outside world through three ports:

| Port            | Purpose                                         | Adapter in the app                          |
| --------------- | ----------------------------------------------- | ------------------------------------------- |
| `TaskStore`     | persistence of tasks                            | `src/modules/task/prismaTaskStore.js`       |
| `ProjectAccess` | does the project exist, what is the user's role | `src/modules/task/adapters.js`              |
| `UserDirectory` | assignee names by id                            | `src/modules/task/adapters.js`              |

```js
import { TaskService } from '../packages/task-board/src/index.js';

const tasks = new TaskService({ store, access, users, defaultLimit: null });
const page = await tasks.listByProject(user, projectId, { limit: '50', cursor });
// page = { items, nextCursor, limit }
```

## Pagination

`listByProject(actor, projectId, { assignee, limit, cursor })`

- Order is fixed: `(createdAt ASC, id ASC)`. The cursor is an opaque string
  that encodes the last returned position (keyset pagination), so pages stay
  stable when tasks are added or removed.
- `limit` is 1..`maxLimit` (default 500); invalid `limit` or `cursor` → 400.
- Without `limit` the behaviour depends on `defaultLimit`: `null` (default)
  returns every task as before, a number makes every call paged.

## Checks

- `npm run typecheck` compiles the JS against the contract (`tsc --noEmit`).
- `npx vitest run packages/task-board` runs the library tests (100% coverage
  threshold in `vitest.config.js`).
