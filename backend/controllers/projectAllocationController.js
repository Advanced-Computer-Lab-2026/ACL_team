import * as service from "../services/projectAllocationService.js";
import { recommendTopics } from "../services/projectMatchingService.js";

function handleError(res, error) {
  if (error instanceof service.ProjectAllocationError) {
    return res.status(error.status).json({ error: { code: error.code, message: error.message } });
  }

  console.error("Project allocation error:", error);

  return res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." } });
}

// Wraps a service call so every handler is one line
const handle = (work, status = 200) => async (req, res) => {
  try {
    return res.status(status).json(await work(req));
  } catch (error) {
    return handleError(res, error);
  }
};

export const showCurrentRound = handle(async () => ({ round: await service.getCurrentRound() }));
export const listRounds = handle(async () => ({ rounds: await service.listRounds() }));
export const createRound = handle(async (req) => ({ round: await service.createRound(req.user, req.body) }), 201);
export const updateRound = handle(async (req) => ({ round: await service.updateRound(req.user, req.params.id, req.body) }));
export const openRound = handle(async (req) => ({ round: await service.openRound(req.user, req.params.id) }));
export const closeRound = handle(async (req) => ({ round: await service.closeRound(req.user, req.params.id) }));

export const listTopics = handle(async (req) => service.listTopics(req.query));
export const updateTopic = handle(async (req) => ({ topic: await service.updateTopic(req.user, req.params.id, req.body) }));
export const setTopicStatus = handle(async (req) => ({ topic: await service.setTopicStatus(req.user, req.params.id, req.body) }));

// The topics that suit the signed-in student, best fit first
export const myRecommendations = handle(async (req) => recommendTopics(req.user));

export const listSupervisors = handle(async () => service.listSupervisors());
export const listAudit = handle(async (req) => ({ entries: await service.listAudit({ roundId: req.query.round, limit: req.query.limit }) }));
