import * as service from "../services/courseProjectService.js";
import * as groups from "../services/groupService.js";

function handleError(res, error) {
  if (error instanceof service.CourseProjectError) {
    return res.status(error.status).json({ error: { code: error.code, message: error.message } });
  }

  console.error("Course project error:", error);
  return res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." } });
}

const handle = (work, status = 200) => async (req, res) => {
  try {
    return res.status(status).json(await work(req));
  } catch (error) {
    return handleError(res, error);
  }
};

export const listProjects = handle(async (req) => ({ projects: await service.listProjects(req.query) }));
export const listMyProjects = handle(async (req) => ({ projects: await service.listMyProjects(req.user) }));
export const myWorkspace = handle(async (req) => groups.getMyWorkspace(req.user, req.params.id));
export const classmates = handle(async (req) => ({ students: await groups.listClassmates(req.user, req.params.id, req.query) }));
export const createGroup = handle(async (req) => groups.createGroup(req.user, req.params.id, req.body), 201);
export const invite = handle(async (req) => groups.invite(req.user, req.params.groupId, req.body), 201);
export const leaveGroup = handle(async (req) => groups.leaveGroup(req.user, req.params.groupId));
export const cancelInvitation = handle(async (req) => groups.cancelInvitation(req.user, req.params.invitationId));
export const acceptInvitation = handle(async (req) => groups.acceptInvitation(req.user, req.params.invitationId));
export const declineInvitation = handle(async (req) => groups.declineInvitation(req.user, req.params.invitationId));
export const finder = handle(async (req) => groups.listFinder(req.user, req.query));
export const requestToJoin = handle(async (req) => groups.requestToJoin(req.user, req.params.groupId, req.body), 201);
export const withdrawRequest = handle(async (req) => groups.withdrawRequest(req.user, req.params.requestId));
export const acceptRequest = handle(async (req) => groups.decideRequest(req.user, req.params.requestId, "accept", req.body));
export const rejectRequest = handle(async (req) => groups.decideRequest(req.user, req.params.requestId, "reject", req.body));
export const proposeMerge = handle(async (req) => groups.proposeMerge(req.user, req.params.groupId), 201);
export const withdrawMerge = handle(async (req) => groups.withdrawMerge(req.user, req.params.proposalId));
export const acceptMerge = handle(async (req) => groups.answerMerge(req.user, req.params.proposalId, "accept"));
export const declineMerge = handle(async (req) => groups.answerMerge(req.user, req.params.proposalId, "decline"));
export const listCourses = handle(async () => ({ courses: await service.listCourses() }));
export const listAudit = handle(async (req) => ({ entries: await service.listAudit({ projectId: req.query.project, limit: req.query.limit }) }));
export const createProject = handle(async (req) => ({ project: await service.createProject(req.user, req.body) }), 201);
export const updateProject = handle(async (req) => ({ project: await service.updateProject(req.user, req.params.id, req.body) }));
export const openProject = handle(async (req) => ({ project: await service.openProject(req.user, req.params.id, req.body) }));
export const closeProject = handle(async (req) => ({ project: await service.closeProject(req.user, req.params.id) }));
