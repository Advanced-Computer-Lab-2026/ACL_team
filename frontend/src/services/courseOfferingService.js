import api from "./api.js";
 
function requireValue(value, message) {
  if (!value) {
    throw new Error(message);
  }
}
 
/** Offerings of a term (admins get all, everyone else only published). */
export async function getCourseOfferingsByTerm(termId, publishedOnly = false) {
  requireValue(termId, "Academic term is required.");
 
  const response = await api.get("/course-offerings", {
    params: {
      term: termId,
      ...(publishedOnly ? { publishedOnly: true } : {}),
    },
  });
 
  return response.data;
}
 
export async function getPublishedCourseOfferingsByTerm(termId) {
  return getCourseOfferingsByTerm(termId, true);
}
 
export async function getCourseOfferingById(offeringId) {
  requireValue(offeringId, "Course offering ID is required.");
 
  const response = await api.get(`/course-offerings/${offeringId}`);
  return response.data;
}
 
/** Instructors for the picker: [{ _id, name, instructorId, email }] */
export async function getInstructors() {
  const response = await api.get("/course-offerings/instructors");
  return response.data?.instructors || [];
}
 
export async function createCourseOffering(data) {
  requireValue(data, "Course offering data is required.");
 
  const response = await api.post("/course-offerings", data);
  return response.data;
}
 
export async function updateCourseOffering(offeringId, data) {
  requireValue(offeringId, "Course offering ID is required.");
 
  const response = await api.patch(`/course-offerings/${offeringId}`, data);
  return response.data;
}
 
export async function addCourseOfferingSlot(offeringId, data) {
  requireValue(offeringId, "Course offering ID is required.");
  requireValue(data, "Slot data is required.");
 
  const response = await api.post(
    `/course-offerings/${offeringId}/slots`,
    data
  );
  return response.data;
}
 
/** Clashes already saved in a term's slots (room, instructor, same students). */
export async function getTermConflicts(termId) {
  requireValue(termId, "Academic term is required.");

  const response = await api.get("/course-offerings/conflicts", { params: { term: termId } });
  return response.data;
}

/** Copies a full slot into the next group number (allowed for coordinators too). */
export async function createOverflowGroup(offeringId, slotId) {
  requireValue(offeringId, "Course offering ID is required.");
  requireValue(slotId, "Slot ID is required.");

  const response = await api.post(`/course-offerings/${offeringId}/overflow-group`, {
    slotId,
  });
  return response.data;
}

export async function updateCourseOfferingSlot(offeringId, slotId, data) {
  requireValue(offeringId, "Course offering ID is required.");
  requireValue(slotId, "Slot ID is required.");
 
  const response = await api.patch(
    `/course-offerings/${offeringId}/slots/${slotId}`,
    data
  );
  return response.data;
}
 
export async function deleteCourseOfferingSlot(offeringId, slotId) {
  requireValue(offeringId, "Course offering ID is required.");
  requireValue(slotId, "Slot ID is required.");
 
  const response = await api.delete(
    `/course-offerings/${offeringId}/slots/${slotId}`
  );
  return response.data;
}
 
export async function updateCourseOfferingPublication(offeringId, published) {
  requireValue(offeringId, "Course offering ID is required.");
 
  if (typeof published !== "boolean") {
    throw new Error("published must be true or false.");
  }
 
  const response = await api.patch(
    `/course-offerings/${offeringId}/publication`,
    { published }
  );
  return response.data;
}
 
export async function updateTermPublication(termId, published) {
  requireValue(termId, "Academic term is required.");
 
  if (typeof published !== "boolean") {
    throw new Error("published must be true or false.");
  }
 
  const response = await api.patch(
    `/course-offerings/term/${termId}/publication`,
    { published }
  );
  return response.data;
}
 
export async function deleteCourseOffering(offeringId) {
  requireValue(offeringId, "Course offering ID is required.");
 
  const response = await api.delete(`/course-offerings/${offeringId}`);
  return response.data;
}

/** Req 24: copy an earlier term's offerings into a target term as unpublished drafts. */
// onConflict "skip" leaves out any course that would clash with the target term; "flag" copies it and reports the clash
export async function duplicateCourseOfferings(sourceTerm, targetTerm, { dryRun = false, onConflict = "flag" } = {}) {
  requireValue(sourceTerm, "Choose the term to copy from.");
  requireValue(targetTerm, "Choose the term to copy into.");

  const response = await api.post("/course-offerings/duplicate", { sourceTerm, targetTerm, dryRun, onConflict });
  return response.data;
}
