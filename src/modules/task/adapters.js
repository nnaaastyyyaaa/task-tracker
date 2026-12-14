/**
 * Adapters from the application's own services to the ports of the
 * task-board library (`ProjectAccess`, `UserDirectory`).
 */

export function createProjectAccess({ projectService, projectMemberService }) {
  return {
    getAccess: (projectId, userId) => projectService.getAccess(projectId, userId),
    isMember: (projectId, userId) => projectMemberService.isMember(projectId, userId),
  };
}

export function createUserDirectory(userService) {
  return {
    async findByIds(ids) {
      const users = await userService.findByIds(ids);
      return users.map(({ id, name }) => ({ id, name }));
    },
  };
}
