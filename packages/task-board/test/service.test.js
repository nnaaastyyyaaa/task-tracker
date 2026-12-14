import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskService } from '../src/service.js';
import { decodeCursor, encodeCursor } from '../src/pagination.js';

describe('TaskService', () => {
  let store;
  let access;
  let users;
  let service;

  const owner = { id: 1, name: 'Owner', role: 'team_lead' };
  const assignee = { id: 2, name: 'Bob', role: 'team_member' };
  const otherMember = { id: 4, name: 'Carol', role: 'team_member' };
  const outsider = { id: 3, name: 'Dave', role: 'team_member' };

  const createdAt = new Date('2026-10-01T10:00:00.000Z');
  const updatedAt = new Date('2026-10-02T11:30:00.000Z');

  const makeTask = (overrides = {}) => ({
    id: 5,
    projectId: 10,
    title: 'Write tests',
    description: '',
    assigneeId: 2,
    priority: 'medium',
    status: 'todo',
    createdAt,
    updatedAt,
    ...overrides,
  });

  const asRole = (role) => access.getAccess.mockResolvedValue({ exists: true, role });

  const projectMissing = () =>
    access.getAccess.mockResolvedValue({ exists: false, role: null });

  beforeEach(() => {
    store = {
      create: vi.fn(),
      findById: vi.fn(),
      list: vi.fn(),
      update: vi.fn(),
      updateStatus: vi.fn(),
      delete: vi.fn(),
    };

    access = { getAccess: vi.fn(), isMember: vi.fn() };
    users = { findByIds: vi.fn().mockResolvedValue([{ id: 2, name: 'Bob' }]) };

    service = new TaskService({ store, access, users });
  });

  describe('create', () => {
    const body = {
      title: 'Write tests',
      description: 'Cover everything',
      assigneeId: 2,
      priority: 'high',
    };

    beforeEach(() => {
      asRole('owner');
      access.isMember.mockResolvedValue(true);
      store.create.mockImplementation(async (entity) =>
        makeTask({
          projectId: entity.projectId,
          title: entity.title,
          description: entity.description,
          assigneeId: entity.assigneeId,
          priority: entity.priority,
        }),
      );
    });

    it('lets the project owner create a task and returns it with the assignee name', async () => {
      const result = await service.create(owner, 10, body);

      expect(access.getAccess).toHaveBeenCalledWith(10, 1);
      expect(access.isMember).toHaveBeenCalledWith(10, 2);
      expect(store.create).toHaveBeenCalledWith({
        projectId: 10,
        title: 'Write tests',
        description: 'Cover everything',
        assigneeId: 2,
        priority: 'high',
      });
      expect(users.findByIds).toHaveBeenCalledWith([2]);
      expect(result).toMatchObject({
        projectId: 10,
        title: 'Write tests',
        assigneeId: 2,
        assigneeName: 'Bob',
      });
    });

    it('trims title and description', async () => {
      await service.create(owner, 10, {
        title: '  Write tests  ',
        description: '  Cover everything  ',
        assigneeId: 2,
      });

      expect(store.create).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Write tests',
          description: 'Cover everything',
        }),
      );
    });

    it('applies defaults: priority "medium" and empty description', async () => {
      await service.create(owner, 10, { title: 'Write tests', assigneeId: 2 });

      expect(store.create).toHaveBeenCalledWith(
        expect.objectContaining({ priority: 'medium', description: '' }),
      );
    });

    it.each(['low', 'medium', 'high'])('accepts priority "%s"', async (priority) => {
      await service.create(owner, 10, { title: 'Write tests', assigneeId: 2, priority });

      expect(store.create).toHaveBeenCalledWith(expect.objectContaining({ priority }));
    });

    it.each([
      ['title of exactly 2 characters', { title: 'ab' }],
      ['title of exactly 200 characters', { title: 'a'.repeat(200) }],
      ['description of exactly 5000 characters', { description: 'a'.repeat(5000) }],
    ])('accepts boundary value: %s', async (_case, overrides) => {
      await expect(
        service.create(owner, 10, { title: 'Write tests', assigneeId: 2, ...overrides }),
      ).resolves.toBeDefined();
    });

    it('returns 404 for a non-existent project, even with an invalid body', async () => {
      projectMissing();

      await expect(service.create(owner, 999, { extra: true })).rejects.toMatchObject({
        status: 404,
        code: 'PROJECT_NOT_FOUND',
      });

      expect(store.create).not.toHaveBeenCalled();
    });

    it.each([
      ['a regular project member', 'member'],
      ['a user outside the project', null],
    ])('forbids %s from creating tasks (403)', async (_case, role) => {
      asRole(role);

      await expect(service.create(assignee, 10, body)).rejects.toMatchObject({
        status: 403,
      });

      expect(store.create).not.toHaveBeenCalled();
    });

    it('rejects an invalid body from a non-owner with 403, not 400', async () => {
      asRole('member');

      await expect(service.create(assignee, 10, { extra: true })).rejects.toMatchObject({
        status: 403,
      });
    });

    it.each([
      ['title shorter than 2 characters', { title: 'a' }],
      ['title longer than 200 characters', { title: 'a'.repeat(201) }],
      ['title is only whitespace', { title: '   ' }],
      ['title is missing', { title: undefined }],
      ['title is not a string', { title: 42 }],
      ['description longer than 5000 characters', { description: 'a'.repeat(5001) }],
      ['description is not a string', { description: 123 }],
      ['unknown priority', { priority: 'urgent' }],
      ['priority in upper case', { priority: 'HIGH' }],
      ['priority is not a string', { priority: 1 }],
      ['assigneeId is missing', { assigneeId: undefined }],
      ['assigneeId is null', { assigneeId: null }],
      ['assigneeId is not a number', { assigneeId: 'abc' }],
      ['assigneeId is not an integer', { assigneeId: 1.5 }],
      ['unknown field in body', { extra: true }],
    ])('rejects request with 400: %s', async (_case, overrides) => {
      const invalid = { title: 'Write tests', assigneeId: 2, ...overrides };

      await expect(service.create(owner, 10, invalid)).rejects.toMatchObject({
        status: 400,
      });

      expect(access.isMember).not.toHaveBeenCalled();
      expect(store.create).not.toHaveBeenCalled();
    });

    it('rejects an assignee who is not a project member with 422', async () => {
      access.isMember.mockResolvedValue(false);

      await expect(service.create(owner, 10, body)).rejects.toMatchObject({
        status: 422,
        code: 'ASSIGNEE_NOT_MEMBER',
      });

      expect(store.create).not.toHaveBeenCalled();
    });

    it('returns assigneeName null when the assignee cannot be resolved', async () => {
      users.findByIds.mockResolvedValue([]);

      const result = await service.create(owner, 10, body);

      expect(result.assigneeName).toBeNull();
    });
  });

  describe('update', () => {
    beforeEach(() => {
      store.findById.mockResolvedValue(makeTask());
      asRole('owner');
      store.update.mockImplementation(async (id, fields) => makeTask({ id, ...fields }));
    });

    it('lets the owner update title, description and priority', async () => {
      const result = await service.update(owner, 5, {
        title: '  New title  ',
        description: 'New description',
        priority: 'high',
      });

      expect(store.update).toHaveBeenCalledWith(5, {
        title: 'New title',
        description: 'New description',
        priority: 'high',
      });
      expect(result).toMatchObject({
        title: 'New title',
        description: 'New description',
        priority: 'high',
        assigneeName: 'Bob',
      });
    });

    it.each([
      ['title only', { title: 'New title' }, { title: 'New title' }],
      [
        'description only',
        { description: 'New description' },
        { description: 'New description' },
      ],
      ['priority only', { priority: 'low' }, { priority: 'low' }],
    ])('updates only the provided field: %s', async (_case, body, expectedFields) => {
      await service.update(owner, 5, body);

      expect(store.update).toHaveBeenCalledWith(5, expectedFields);
    });

    it('returns 404 for a non-existent task', async () => {
      store.findById.mockResolvedValue(null);

      await expect(
        service.update(owner, 999, { title: 'New title' }),
      ).rejects.toMatchObject({
        status: 404,
        code: 'TASK_NOT_FOUND',
      });

      expect(access.getAccess).not.toHaveBeenCalled();
    });

    it.each([
      ['a user outside the project', null],
      ['a regular project member', 'member'],
    ])('forbids %s from editing the task (403)', async (_case, role) => {
      asRole(role);

      await expect(
        service.update(assignee, 5, { title: 'New title' }),
      ).rejects.toMatchObject({
        status: 403,
      });

      expect(store.update).not.toHaveBeenCalled();
    });

    it('rejects an invalid body from a non-owner with 403, not 400', async () => {
      asRole('member');

      await expect(service.update(assignee, 5, {})).rejects.toMatchObject({
        status: 403,
      });
    });

    it.each([
      ['empty body', {}],
      ['title too short', { title: 'a' }],
      ['title too long', { title: 'a'.repeat(201) }],
      ['description too long', { description: 'a'.repeat(5001) }],
      ['unknown priority', { priority: 'urgent' }],
      ['unknown field', { status: 'done' }],
    ])('rejects request with 400: %s', async (_case, body) => {
      await expect(service.update(owner, 5, body)).rejects.toMatchObject({ status: 400 });

      expect(store.update).not.toHaveBeenCalled();
    });
  });

  describe('listByProject', () => {
    const tasks = [
      makeTask({ id: 5, assigneeId: 2, createdAt: new Date('2026-10-01T10:00:00.000Z') }),
      makeTask({ id: 6, assigneeId: 4, createdAt: new Date('2026-10-01T10:00:00.000Z') }),
    ];
    const lastTask = tasks[1];

    beforeEach(() => {
      asRole('owner');
      store.list.mockResolvedValue(tasks);
      users.findByIds.mockResolvedValue([
        { id: 2, name: 'Bob' },
        { id: 4, name: 'Carol' },
      ]);
    });

    it('returns all tasks of the project when no filter and no limit is given', async () => {
      const page = await service.listByProject(owner, 10);

      expect(store.list).toHaveBeenCalledWith({
        projectId: 10,
        assigneeId: undefined,
        after: undefined,
        limit: undefined,
      });
      expect(page.items.map((t) => [t.id, t.assigneeName])).toEqual([
        [5, 'Bob'],
        [6, 'Carol'],
      ]);
      expect(page.nextCursor).toBeNull();
      expect(page.limit).toBeNull();
    });

    it('requests every assignee only once when resolving names', async () => {
      store.list.mockResolvedValue([
        makeTask({ id: 5, assigneeId: 2 }),
        makeTask({ id: 6, assigneeId: 2 }),
      ]);

      await service.listByProject(owner, 10);

      expect(users.findByIds).toHaveBeenCalledWith([2]);
    });

    it('returns only the tasks of the current user for assignee=me', async () => {
      asRole('member');

      await service.listByProject(assignee, 10, { assignee: 'me' });

      expect(store.list).toHaveBeenCalledWith(expect.objectContaining({ assigneeId: 2 }));
    });

    it('lets a regular project member see the board', async () => {
      asRole('member');

      const page = await service.listByProject(assignee, 10);

      expect(page.items).toHaveLength(2);
    });

    it('returns an empty page without asking the directory for names', async () => {
      store.list.mockResolvedValue([]);

      await expect(service.listByProject(owner, 10)).resolves.toEqual({
        items: [],
        nextCursor: null,
        limit: null,
      });
      expect(users.findByIds).not.toHaveBeenCalled();
    });

    it('returns 404 for a non-existent project', async () => {
      projectMissing();

      await expect(service.listByProject(owner, 999)).rejects.toMatchObject({
        status: 404,
      });

      expect(store.list).not.toHaveBeenCalled();
    });

    it('returns 403 for a user outside the project', async () => {
      asRole(null);

      await expect(service.listByProject(outsider, 10)).rejects.toMatchObject({
        status: 403,
      });

      expect(store.list).not.toHaveBeenCalled();
    });

    it('checks access before validating parameters (403 before 400)', async () => {
      asRole(null);

      await expect(
        service.listByProject(outsider, 10, { assignee: 'all', limit: '0' }),
      ).rejects.toMatchObject({ status: 403 });
    });

    it.each(['all', '', 'ME', '2', 'someone'])(
      'rejects assignee filter "%s" with 400',
      async (assigneeFilter) => {
        await expect(
          service.listByProject(owner, 10, { assignee: assigneeFilter }),
        ).rejects.toMatchObject({ status: 400 });

        expect(store.list).not.toHaveBeenCalled();
      },
    );

    describe('pagination', () => {
      const rows = (n) => Array.from({ length: n }, (_, i) => makeTask({ id: i + 1 }));

      it('asks the store for one extra row and trims it from the page', async () => {
        store.list.mockResolvedValue(rows(3));

        const page = await service.listByProject(owner, 10, { limit: '2' });

        expect(store.list).toHaveBeenCalledWith(expect.objectContaining({ limit: 3 }));
        expect(page.items.map((t) => t.id)).toEqual([1, 2]);
        expect(page.limit).toBe(2);
      });

      it('returns a cursor pointing at the last item of the page when more exist', async () => {
        store.list.mockResolvedValue(rows(3));

        const { nextCursor } = await service.listByProject(owner, 10, { limit: 2 });

        expect(decodeCursor(nextCursor)).toEqual({ createdAt, id: 2 });
      });

      it('returns no cursor on the last page (exactly `limit` rows)', async () => {
        store.list.mockResolvedValue(rows(2));

        const page = await service.listByProject(owner, 10, { limit: 2 });

        expect(page.items).toHaveLength(2);
        expect(page.nextCursor).toBeNull();
      });

      it('passes the decoded cursor to the store as `after`', async () => {
        store.list.mockResolvedValue([]);
        const cursor = encodeCursor(lastTask);

        await service.listByProject(owner, 10, { limit: 2, cursor });

        expect(store.list).toHaveBeenCalledWith(
          expect.objectContaining({
            after: { createdAt: lastTask.createdAt, id: 6 },
          }),
        );
      });

      it('keeps the assignee filter while paging', async () => {
        asRole('member');
        store.list.mockResolvedValue([]);

        await service.listByProject(assignee, 10, {
          assignee: 'me',
          limit: 5,
          cursor: encodeCursor(lastTask),
        });

        expect(store.list).toHaveBeenCalledWith(
          expect.objectContaining({ assigneeId: 2, limit: 6 }),
        );
      });

      it('uses defaultLimit when the caller gives no limit', async () => {
        service = new TaskService({ store, access, users, defaultLimit: 1 });
        store.list.mockResolvedValue(rows(2));

        const page = await service.listByProject(owner, 10);

        expect(store.list).toHaveBeenCalledWith(expect.objectContaining({ limit: 2 }));
        expect(page.items).toHaveLength(1);
        expect(page.limit).toBe(1);
        expect(page.nextCursor).not.toBeNull();
      });

      it('lets an explicit limit override defaultLimit', async () => {
        service = new TaskService({ store, access, users, defaultLimit: 1 });
        store.list.mockResolvedValue([]);

        await service.listByProject(owner, 10, { limit: 4 });

        expect(store.list).toHaveBeenCalledWith(expect.objectContaining({ limit: 5 }));
      });

      it('accepts limit equal to maxLimit and rejects maxLimit + 1', async () => {
        service = new TaskService({ store, access, users, maxLimit: 10 });
        store.list.mockResolvedValue([]);

        await expect(
          service.listByProject(owner, 10, { limit: 10 }),
        ).resolves.toBeDefined();
        await expect(
          service.listByProject(owner, 10, { limit: 11 }),
        ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
      });

      it.each([
        '0',
        '-1',
        '1.5',
        'abc',
        '',
        ' 5',
        '5 ',
        '1e2',
        0,
        1.5,
        NaN,
        null,
        [],
        {},
      ])('rejects limit %j with 400', async (limit) => {
        await expect(service.listByProject(owner, 10, { limit })).rejects.toMatchObject({
          status: 400,
          code: 'VALIDATION_ERROR',
        });
        expect(store.list).not.toHaveBeenCalled();
      });

      it.each(['', 'not-a-cursor', 123, null, {}, ['a']])(
        'rejects cursor %j with 400',
        async (cursor) => {
          await expect(
            service.listByProject(owner, 10, { limit: 2, cursor }),
          ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
          expect(store.list).not.toHaveBeenCalled();
        },
      );

      it('uses the default maxLimit of 500', async () => {
        store.list.mockResolvedValue([]);

        await expect(
          service.listByProject(owner, 10, { limit: 500 }),
        ).resolves.toBeDefined();
        await expect(
          service.listByProject(owner, 10, { limit: 501 }),
        ).rejects.toMatchObject({
          status: 400,
        });
      });
    });
  });

  describe('getById', () => {
    it('returns the task with the assignee name for a project member', async () => {
      store.findById.mockResolvedValue(makeTask());
      asRole('member');

      const result = await service.getById(assignee, 5);

      expect(access.getAccess).toHaveBeenCalledWith(10, 2);
      expect(result).toMatchObject({ id: 5, assigneeName: 'Bob' });
    });

    it('returns 404 for a non-existent task', async () => {
      store.findById.mockResolvedValue(null);

      await expect(service.getById(owner, 999)).rejects.toMatchObject({
        status: 404,
        code: 'TASK_NOT_FOUND',
      });
    });

    it('returns 403 for a user outside the project', async () => {
      store.findById.mockResolvedValue(makeTask());
      asRole(null);

      await expect(service.getById(outsider, 5)).rejects.toMatchObject({ status: 403 });
    });
  });

  describe('changeStatus', () => {
    beforeEach(() => {
      store.findById.mockResolvedValue(makeTask({ status: 'todo' }));
      asRole('owner');
      store.updateStatus.mockImplementation(async (id, _from, to) =>
        makeTask({ id, status: to }),
      );
    });

    it('lets the owner change the status', async () => {
      const result = await service.changeStatus(owner, 5, { status: 'in_progress' });

      expect(store.updateStatus).toHaveBeenCalledWith(5, 'todo', 'in_progress');
      expect(result).toMatchObject({ status: 'in_progress', assigneeName: 'Bob' });
    });

    it('lets the task assignee change the status', async () => {
      asRole('member');

      const result = await service.changeStatus(assignee, 5, { status: 'in_progress' });

      expect(result.status).toBe('in_progress');
    });

    it('forbids another project member from changing the status (403)', async () => {
      asRole('member');

      await expect(
        service.changeStatus(otherMember, 5, { status: 'in_progress' }),
      ).rejects.toMatchObject({ status: 403 });

      expect(store.updateStatus).not.toHaveBeenCalled();
    });

    it('forbids a user outside the project from changing the status (403)', async () => {
      asRole(null);

      await expect(
        service.changeStatus(outsider, 5, { status: 'in_progress' }),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('returns 404 for a non-existent task', async () => {
      store.findById.mockResolvedValue(null);

      await expect(
        service.changeStatus(owner, 999, { status: 'in_progress' }),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('checks permissions before validating the body (403 before 400)', async () => {
      asRole('member');

      await expect(
        service.changeStatus(otherMember, 5, { status: 'bogus' }),
      ).rejects.toMatchObject({
        status: 403,
      });
    });

    it.each([
      ['unknown status', { status: 'blocked' }],
      ['status in upper case', { status: 'TODO' }],
      ['missing status', {}],
      ['status is not a string', { status: 1 }],
      ['unknown field', { status: 'in_progress', extra: true }],
    ])('rejects request with 400: %s', async (_case, body) => {
      await expect(service.changeStatus(owner, 5, body)).rejects.toMatchObject({
        status: 400,
      });

      expect(store.updateStatus).not.toHaveBeenCalled();
    });

    it('returns 409 when the status was changed concurrently', async () => {
      store.updateStatus.mockResolvedValue(null);

      await expect(
        service.changeStatus(owner, 5, { status: 'in_progress' }),
      ).rejects.toMatchObject({ status: 409, code: 'CONCURRENT_UPDATE' });
    });

    describe('status transitions (all 16 pairs)', () => {
      const allowed = {
        todo: ['in_progress'],
        in_progress: ['todo', 'review'],
        review: ['in_progress', 'done'],
        done: ['review'],
      };
      const statuses = ['todo', 'in_progress', 'review', 'done'];

      const pairs = statuses.flatMap((from) =>
        statuses.map((to) => {
          if (from === to) return [from, to, 'same'];
          return [from, to, allowed[from].includes(to) ? 'adjacent' : 'jump'];
        }),
      );

      it.each(pairs)('%s -> %s (%s)', async (from, to, kind) => {
        store.findById.mockResolvedValue(makeTask({ status: from }));

        if (kind === 'same') {
          const result = await service.changeStatus(owner, 5, { status: to });

          expect(result.status).toBe(from);
          expect(store.updateStatus).not.toHaveBeenCalled();
        } else if (kind === 'adjacent') {
          const result = await service.changeStatus(owner, 5, { status: to });

          expect(store.updateStatus).toHaveBeenCalledWith(5, from, to);
          expect(result.status).toBe(to);
        } else {
          await expect(
            service.changeStatus(owner, 5, { status: to }),
          ).rejects.toMatchObject({
            status: 422,
            code: 'INVALID_STATUS_TRANSITION',
          });

          expect(store.updateStatus).not.toHaveBeenCalled();
        }
      });
    });
  });

  describe('changeAssignee', () => {
    beforeEach(() => {
      store.findById.mockResolvedValue(makeTask({ assigneeId: 2 }));
      asRole('owner');
      access.isMember.mockResolvedValue(true);
      store.update.mockImplementation(async (id, fields) =>
        makeTask({ id, assigneeId: fields.assigneeId }),
      );
      users.findByIds.mockResolvedValue([{ id: 4, name: 'Carol' }]);
    });

    it('lets the owner assign another project member', async () => {
      const result = await service.changeAssignee(owner, 5, { assigneeId: 4 });

      expect(access.isMember).toHaveBeenCalledWith(10, 4);
      expect(store.update).toHaveBeenCalledWith(5, { assigneeId: 4 });
      expect(result).toMatchObject({ assigneeId: 4, assigneeName: 'Carol' });
    });

    it('rejects an assignee who is not a project member with 422', async () => {
      access.isMember.mockResolvedValue(false);

      await expect(
        service.changeAssignee(owner, 5, { assigneeId: 99 }),
      ).rejects.toMatchObject({
        status: 422,
        code: 'ASSIGNEE_NOT_MEMBER',
      });

      expect(store.update).not.toHaveBeenCalled();
    });

    it('returns 404 for a non-existent task', async () => {
      store.findById.mockResolvedValue(null);

      await expect(
        service.changeAssignee(owner, 999, { assigneeId: 4 }),
      ).rejects.toMatchObject({
        status: 404,
      });
    });

    it.each([
      ['the current assignee', 'member'],
      ['a user outside the project', null],
    ])('forbids %s from changing the assignee (403)', async (_case, role) => {
      asRole(role);

      await expect(
        service.changeAssignee(assignee, 5, { assigneeId: 4 }),
      ).rejects.toMatchObject({
        status: 403,
      });

      expect(store.update).not.toHaveBeenCalled();
    });

    it('checks permissions before validating the body (403 before 400)', async () => {
      asRole('member');

      await expect(service.changeAssignee(assignee, 5, {})).rejects.toMatchObject({
        status: 403,
      });
    });

    it.each([
      ['assigneeId is missing', {}],
      ['assigneeId is null', { assigneeId: null }],
      ['assigneeId is not a number', { assigneeId: 'abc' }],
      ['assigneeId is not an integer', { assigneeId: 1.5 }],
      ['unknown field', { assigneeId: 4, extra: true }],
    ])('rejects request with 400: %s', async (_case, body) => {
      await expect(service.changeAssignee(owner, 5, body)).rejects.toMatchObject({
        status: 400,
      });

      expect(access.isMember).not.toHaveBeenCalled();
      expect(store.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    beforeEach(() => {
      store.findById.mockResolvedValue(makeTask());
      asRole('owner');
    });

    it('lets the owner delete the task', async () => {
      await expect(service.remove(owner, 5)).resolves.toBeUndefined();

      expect(store.delete).toHaveBeenCalledWith(5);
    });

    it('returns 404 for a non-existent task', async () => {
      store.findById.mockResolvedValue(null);

      await expect(service.remove(owner, 999)).rejects.toMatchObject({ status: 404 });

      expect(store.delete).not.toHaveBeenCalled();
    });

    it.each([
      ['the assignee', 'member'],
      ['a user outside the project', null],
    ])('forbids %s from deleting the task (403)', async (_case, role) => {
      asRole(role);

      await expect(service.remove(assignee, 5)).rejects.toMatchObject({ status: 403 });

      expect(store.delete).not.toHaveBeenCalled();
    });
  });
});
