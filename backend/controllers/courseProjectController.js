import * as service from "../services/courseProjectService.js";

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
export const listCourses = handle(async () => ({ courses: await service.listCourses() }));
export const listAudit = handle(async (req) => ({ entries: await service.listAudit({ projectId: req.query.project, limit: req.query.limit }) }));
export const createProject = handle(async (req) => ({ project: await service.createProject(req.user, req.body) }), 201);
export const updateProject = handle(async (req) => ({ project: await service.updateProject(req.user, req.params.id, req.body) }));
export const openProject = handle(async (req) => ({ project: await service.openProject(req.user, req.params.id, req.body) }));
export const closeProject = handle(async (req) => ({ project: await service.closeProject(req.user, req.params.id) }));
