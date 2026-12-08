import { Router } from "express";

import {
  acceptInvitation,
  acceptMerge,
  acceptRequest,
  cancelInvitation,
  classmates,
  closeProject,
  createGroup,
  createProject,
  declineInvitation,
  declineMerge,
  finder,
  invite,
  leaveGroup,
  listAudit,
  listCourses,
  listMyProjects,
  listProjects,
  myWorkspace,
  proposeMerge,
  rejectRequest,
  requestToJoin,
  withdrawMerge,
  withdrawRequest,
  openProject,
  updateProject,
} from "../controllers/courseProjectController.js";
import requireRole from "../middleware/requireRole.js";

/*
| Course projects and team formation (Milestone 3, feature 3), step 1.
| The Coordinator sets projects up; the Administrator can look at them read only.
*/
const router = Router();

const readers = requireRole("coordinator", "administrator");
const coordinator = requireRole("coordinator");

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/", readers, listProjects);
router.get("/my", requireRole("student"), listMyProjects);
router.get("/courses", readers, listCourses);
router.get("/finder", requireRole("student"), finder);

// Students forming groups (step 2)
const student = requireRole("student");
router.get("/:id/mine", student, myWorkspace);
router.get("/:id/classmates", student, classmates);
router.post("/:id/groups", student, createGroup);
router.post("/groups/:groupId/invitations", student, invite);
router.post("/groups/:groupId/leave", student, leaveGroup);
router.post("/invitations/:invitationId/cancel", student, cancelInvitation);
router.post("/invitations/:invitationId/accept", student, acceptInvitation);
router.post("/invitations/:invitationId/decline", student, declineInvitation);

// The Group Finder and join requests (step 3)
router.post("/groups/:groupId/join", student, requestToJoin);
router.post("/requests/:requestId/withdraw", student, withdrawRequest);
router.post("/requests/:requestId/accept", student, acceptRequest);
router.post("/requests/:requestId/reject", student, rejectRequest);

// Merging two groups that fit together
router.post("/groups/:groupId/merge-proposals", student, proposeMerge);
router.post("/merge-proposals/:proposalId/withdraw", student, withdrawMerge);
router.post("/merge-proposals/:proposalId/accept", student, acceptMerge);
router.post("/merge-proposals/:proposalId/decline", student, declineMerge);

router.get("/audit", readers, listAudit);
router.post("/", coordinator, createProject);
router.patch("/:id", coordinator, updateProject);
router.post("/:id/open", coordinator, openProject);
router.post("/:id/close", coordinator, closeProject);

export default router;
