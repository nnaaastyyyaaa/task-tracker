import { describe, expect, it, vi } from 'vitest';
import {
  createProjectAccess,
  createUserDirectory,
} from '../../src/modules/task/adapters.js';

describe('createProjectAccess', () => {
  it('delegates getAccess to projectService', async () => {
    const projectService = {
      getAccess: vi.fn().mockResolvedValue({ exists: true, role: 'owner' }),
    };
    const access = createProjectAccess({ projectService, projectMemberService: {} });

    await expect(access.getAccess(10, 1)).resolves.toEqual({
      exists: true,
      role: 'owner',
    });
    expect(projectService.getAccess).toHaveBeenCalledWith(10, 1);
  });

  it('delegates isMember to projectMemberService', async () => {
    const projectMemberService = { isMember: vi.fn().mockResolvedValue(true) };
    const access = createProjectAccess({ projectService: {}, projectMemberService });

    await expect(access.isMember(10, 2)).resolves.toBe(true);
    expect(projectMemberService.isMember).toHaveBeenCalledWith(10, 2);
  });
});

describe('createUserDirectory', () => {
  it('returns only id and name of the users', async () => {
    const userService = {
      findByIds: vi
        .fn()
        .mockResolvedValue([
          { id: 2, name: 'Bob', email: 'bob@example.com', role: 'team_member' },
        ]),
    };

    const users = createUserDirectory(userService);

    await expect(users.findByIds([2])).resolves.toStrictEqual([{ id: 2, name: 'Bob' }]);
    expect(userService.findByIds).toHaveBeenCalledWith([2]);
  });
});
