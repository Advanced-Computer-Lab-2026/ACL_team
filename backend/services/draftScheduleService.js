import mongoose from "mongoose";
import User from "../models/User.js";
import AcademicTerm from "../models/AcademicTerm.js";
import Course from "../models/Course.js";
import CourseOffering from "../models/CourseOffering.js";
import StudentSchedule from "../models/StudentSchedule.js";
import AcademicRecord from "../models/AcademicRecord.js";
import Slot from "../models/Slot.js";
import ExtraHoursRequest from "../models/ExtraHoursRequest.js";
import {
  belongsToMajor,
  calculateBachelorEligibility,
  calculateCreditHourAllowance,
  getStudentAcademicHistory,
  semesterForMajor,
} from "./advisingService.js";
// Slot rules and editable statuses are shared with Requirements 75-78 and 80-82
import { EDITABLE_STATUSES, describe, offeredGroups, overlaps, requiredTypes } from "./advisingSlotService.js";
import { evaluateProcessingAllowance } from "./extraHoursActivationService.js";
import { sumScheduleCourseCreditHours } from "../utils/scheduleCreditHours.js";

/*
============================================================
M1 – Building advising drafts (Requirements 60, 62, 63, 70-74, 79)
============================================================
*/

export class DraftScheduleError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function termSummary(term) {
  return {
    _id: term._id,
    academicYear: term.academicYear,
    season: term.season,
    advisingDeadline: term.advisingDeadline,
    advisingDeadlinePassed: term.isPastDeadline("advising"),
  };
}

async function loadStudent(studentId) {
  if (!mongoose.isValidObjectId(studentId)) {
    throw new DraftScheduleError(400, "INVALID_STUDENT_ID", "Invalid student ID.");
  }

  const student = await User.findOne({ _id: studentId, role: "student", studentType: "advising" })
    .select("fullName email studentId major currentSemester gpa academicStanding advisingReason assignedAdvisor")
    .populate("assignedAdvisor", "fullName email")
    .lean();

  if (!student) {
    throw new DraftScheduleError(404, "ADVISING_STUDENT_NOT_FOUND", "Advising student was not found.");
  }

  return student;
}

// Coordinators may build any advising student's schedule; Advisors only their own students'
function ensureCanBuild(viewer, student) {
  if (viewer.role === "coordinator") return;

  if (
    viewer.role !== "advisor" ||
    String(student.assignedAdvisor?._id) !== String(viewer._id)
  ) {
    throw new DraftScheduleError(
      403,
      "NOT_ASSIGNED_ADVISOR",
      "Only the student's assigned advisor or a coordinator can build this schedule."
    );
  }
}

async function loadTerm(termId) {
  if (!mongoose.isValidObjectId(termId)) {
    throw new DraftScheduleError(400, "INVALID_TERM_ID", "Choose a valid academic term.");
  }

  const term = await AcademicTerm.findById(termId);
  if (!term) {
    throw new DraftScheduleError(404, "TERM_NOT_FOUND", "Academic term was not found.");
  }

  return term;
}

function ensureAdvisingOpen(term) {
  if (term.isPastDeadline("advising")) {
    throw new DraftScheduleError(
      409,
      "ADVISING_DEADLINE_PASSED",
      `The advising deadline for ${term.season} ${term.academicYear} has passed.`
    );
  }
}

/*
 * Requirement 60: with the bachelor project a student may take at most four
 * other courses: at most two core and at most two humanities (German, Seminar,
 * Introduction to Management, Project Management).
 */
export const BACHELOR_MAX_COURSES = 4;
export const BACHELOR_MAX_PER_KIND = 2;

const hasBachelorProject = (schedule) => Boolean(schedule?.bachelorProject?.season);

const isHumanities = (course) => course.courseType === "huma" || /seminar/i.test(course.name || "");

// Why these courses cannot go with the bachelor project (null when they can)
function bachelorLimitIssue(courses) {
  const humanities = courses.filter(isHumanities).length;
  const core = courses.length - humanities;
  if (courses.length > BACHELOR_MAX_COURSES) {
    return `With the bachelor project at most ${BACHELOR_MAX_COURSES} other courses are allowed (${courses.length} selected).`;
  }
  if (core > BACHELOR_MAX_PER_KIND) {
    return `With the bachelor project at most ${BACHELOR_MAX_PER_KIND} core courses are allowed (${core} selected).`;
  }
  if (humanities > BACHELOR_MAX_PER_KIND) {
    return `With the bachelor project at most ${BACHELOR_MAX_PER_KIND} humanities courses are allowed (${humanities} selected).`;
  }
  return null;
}

// Hours the draft's courses may use without extra hours. Courses taken with the
// bachelor project are all extra hours.
const allowedCourseHours = (schedule, allowance) =>
  hasBachelorProject(schedule) ? 0 : allowance.allowedHours;

function draftSummary(schedule) {
  if (!schedule) return null;

  const mandatoryIds = new Set((schedule.mandatoryCourses || []).map(String));

  return {
    _id: schedule._id,
    status: schedule.status,
    editable: EDITABLE_STATUSES.includes(schedule.status),
    version: schedule.version,
    courses: (schedule.courses || []).map((course) => ({
      ...course,
      mandatory: mandatoryIds.has(String(course._id)),
    })),
    slots: schedule.slots || [],
    mandatorySelectedAt: schedule.mandatorySelectedAt || null,
    bachelorProject: hasBachelorProject(schedule)
      ? { season: schedule.bachelorProject.season, addedAt: schedule.bachelorProject.addedAt }
      : null,
    createdBy: schedule.createdBy || null,
    updatedBy: schedule.updatedBy || null,
    notes: schedule.draftNotes || "",
    savedAt: schedule.savedAt || null,
    savedBy: schedule.savedBy || null,
    createdAt: schedule.createdAt,
    updatedAt: schedule.updatedAt,
  };
}

// Course ids with a published offering in the term (only these can be scheduled)
async function publishedCourseIds(termId) {
  const ids = await CourseOffering.distinct("course", { term: termId, published: true });
  return new Set(ids.map(String));
}

/*
 * Requirement 63 (with 61): the student's mandatory candidates, whether each is
 * offered in the term and whether it is already selected in the draft.
 */
async function mandatoryView(student, term, schedule) {
  const { mandatoryCandidates } = await getStudentAcademicHistory(student._id);
  const courses = await Course.find({ code: { $in: mandatoryCandidates.map((c) => c.code) } })
    .select("code offeringSeason")
    .lean();
  const idByCode = new Map(courses.map((c) => [c.code, String(c._id)]));
  const seasonsByCode = new Map(courses.map((c) => [c.code, c.offeringSeason || []]));
  const offered = await publishedCourseIds(term._id);
  // A student in an odd semester is in Winter and one in an even semester is in Spring: only the mandatory
  // courses given in that season can be selected (a Summer term follows its own offerings)
  const studentSeason = student.currentSemester % 2 === 1 ? "Winter" : "Spring";
  const selected = new Set((schedule?.mandatoryCourses || []).map(String));

  const candidates = mandatoryCandidates.map((candidate) => {
    const courseId = idByCode.get(candidate.code) || null;
    const courseSeasons = seasonsByCode.get(candidate.code) || [];
    let unavailableReason = null;
    if (!courseId || !offered.has(courseId)) {
      unavailableReason = "No published offering this term";
    } else if (term.season !== "Summer" && term.season !== studentSeason) {
      unavailableReason = `${studentSeason} student: mandatory courses open in ${studentSeason} only`;
    } else if (term.season !== "Summer" && courseSeasons.length && !courseSeasons.includes(studentSeason)) {
      unavailableReason = `Not given in ${studentSeason}`;
    }
    return {
      courseId,
      code: candidate.code,
      name: candidate.name,
      creditHours: candidate.creditHours,
      reason: candidate.reason,
      lastResult: candidate.lastGrade ? `${candidate.lastGrade} (${candidate.lastSession})` : null,
      offeredInTerm: unavailableReason === null,
      unavailableReason,
      selected: Boolean(courseId && selected.has(courseId)),
    };
  });

  return {
    candidates,
    selectedHours: candidates
      .filter((c) => c.selected)
      .reduce((sum, c) => sum + c.creditHours, 0),
  };
}

/*
 * Requirement 70: the other courses the student may take in the term. A course
 * qualifies when it has a published offering in the term, belongs to the
 * student's major, is offered in the term's season, sits at or before the
 * student's current semester and has every prerequisite passed. Completed,
 * in-progress and mandatory courses are left out (mandatory ones are chosen
 * in Req 63). With the bachelor project the semester limit does not apply.
 */
async function eligibleView(student, term, schedule, mandatory) {
  const records = await AcademicRecord.find({ student: student._id }).select("courseCode status").lean();
  const passed = new Set(records.filter((r) => r.status === "passed").map((r) => r.courseCode));
  const inProgress = new Set(records.filter((r) => r.status === "inProgress").map((r) => r.courseCode));
  const mandatoryCodes = new Set(mandatory.candidates.map((c) => c.code));
  const inDraft = new Set((schedule?.courses || []).map((c) => String(c._id || c)));

  const offerings = await CourseOffering.find({ term: term._id, published: true })
    .populate("course")
    .lean();

  const courses = offerings
    .map((offering) => offering.course)
    .filter((course) => {
      if (!course || course.active === false) return false;
      if (passed.has(course.code) || inProgress.has(course.code)) return false;
      if (mandatoryCodes.has(course.code)) return false;
      if (!belongsToMajor(course, student.major)) return false;
      if (course.offeringSeason?.length && !course.offeringSeason.includes(term.season)) return false;
      const semester = semesterForMajor(course, student.major);
      // Courses that go with the bachelor project (Req 60) may come from later semesters
      if (semester && semester > (student.currentSemester || 0) && !hasBachelorProject(schedule)) {
        return false;
      }
      return (course.prerequisites || []).every((code) => passed.has(code));
    })
    .map((course) => ({
      courseId: String(course._id),
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      courseType: course.courseType,
      semester: semesterForMajor(course, student.major) ?? null,
      inDraft: inDraft.has(String(course._id)),
    }))
    .sort((a, b) => (a.semester || 99) - (b.semester || 99) || a.code.localeCompare(b.code));

  return { courses };
}

/*
 * Extra hours approved and then paid, or confirmed onto the next installment,
 * and activated for this draft (Requirements 87, 91 and 92). Read from the
 * extra-hours flow so both sides count the same hours.
 */
async function paidExtraHours(student, schedule, term) {
  if (!schedule) return 0;

  const requests = await ExtraHoursRequest.find({ student: student._id, schedule: schedule._id, term: term._id })
    .select("decision settlementOption settlementStatus schedule term activation eligibility")
    .lean();
  if (!requests.length) return 0;

  // Only the paid hours are used, so the selected courses are not needed here
  const result = evaluateProcessingAllowance({
    student,
    schedule: { _id: schedule._id, studentType: "advising", courses: [] },
    term,
    requests,
  });
  return result.allowedExtraHours || 0;
}

/*
 * Requirement 73: selected, allowed, extra and remaining credit hours.
 * Extra hours are the selected hours above the allowance; the part of them not
 * covered by approved (paid and activated) extra hours still needs approval.
 * Remaining hours are what can still be added within the allowance plus
 * approved extra hours.
 */
function hoursSummary(schedule, allowance, approvedExtraHours) {
  const courses = schedule?.courses || [];
  const mandatoryIds = new Set((schedule?.mandatoryCourses || []).map(String));
  const selectedHours = sumScheduleCourseCreditHours(courses);
  const mandatoryHours = sumScheduleCourseCreditHours(
    courses.filter((course) => mandatoryIds.has(String(course._id)))
  );
  const allowedHours = allowedCourseHours(schedule, allowance);
  const extraHours = Math.max(0, selectedHours - allowedHours);

  return {
    selectedHours,
    mandatoryHours,
    otherHours: selectedHours - mandatoryHours,
    allowedHours,
    approvedExtraHours,
    extraHours,
    unapprovedExtraHours: Math.max(0, extraHours - approvedExtraHours),
    remainingHours: Math.max(0, allowedHours + approvedExtraHours - selectedHours),
    bachelorProject: hasBachelorProject(schedule),
  };
}


/*
 * Requirement 79: every issue that stops the draft from being processed.
 * Missing mandatory courses, missing required slots, unmet prerequisites,
 * unpublished offerings, timetable clashes, full slots and hours above the
 * allowed / approved credit hours. The draft is ready only with no issues.
 */
async function validationView(student, term, schedule, mandatory, hours, allowance) {
  const issues = [];
  // courses: the course codes the issue is about, so the page can point at them
  const add = (type, message, courses = []) => issues.push({ type, message, courses: courses.filter(Boolean) });
  const courses = schedule.courses || [];

  if (!courses.length) add("NO_COURSES", "The draft has no courses.");

  // Mandatory courses
  if (mandatory.candidates.length && !schedule.mandatorySelectedAt) {
    add("MANDATORY_NOT_SELECTED", "The mandatory courses have not been selected yet.");
  }
  for (const c of mandatory.candidates.filter((c) => !c.selected && c.offeredInTerm)) {
    add("MISSING_MANDATORY", `Mandatory course ${c.code} (${c.reason.toLowerCase()}) is not in the draft.`, [c.code]);
  }
  // Not offered this term, so nothing can be done now: listed as notes, not issues
  const notes = mandatory.candidates
    .filter((c) => !c.offeredInTerm)
    .map((c) => ({
      type: "MANDATORY_NOT_OFFERED",
      message: `Mandatory course ${c.code} (${c.reason.toLowerCase()}) cannot be selected: ${(c.unavailableReason || "no published offering this term").toLowerCase()}.`,
    }));

  // Offerings and prerequisites
  const published = await publishedCourseIds(term._id);
  const passed = new Set(
    await AcademicRecord.distinct("courseCode", { student: student._id, status: "passed" })
  );
  for (const course of courses) {
    if (!published.has(String(course._id))) {
      add("UNPUBLISHED_OFFERING", `${course.code} has no published offering in ${term.season} ${term.academicYear}.`, [course.code]);
    }
    const missing = (course.prerequisites || []).filter((code) => !passed.has(code));
    if (missing.length) {
      add("UNMET_PREREQUISITE", `${course.code} needs ${missing.join(", ")} passed first.`, [course.code]);
    }
  }

  // Slots: every required component, no clashes, free seats.
  // Uses the same rules and wording as the slot page (Requirements 75-78).
  const slots = await Slot.find({ _id: { $in: schedule.slots || [] } })
    .populate("course", "code")
    .lean();
  for (const course of courses) {
    const offered = new Set((await offeredGroups(course._id, term._id)).map((g) => g.type));
    const chosenTypes = new Set(
      slots.filter((s) => String(s.course?._id) === String(course._id)).map((s) => s.type)
    );
    for (const type of requiredTypes(course, offered).filter((t) => !chosenTypes.has(t))) {
      add("MISSING_SLOT", `${course.code} still needs a ${type.toLowerCase()} group.`, [course.code]);
    }
  }
  for (let i = 0; i < slots.length; i += 1) {
    for (let j = i + 1; j < slots.length; j += 1) {
      if (overlaps(slots[i], slots[j])) {
        add("TIMETABLE_CLASH", `${describe(slots[i])} overlaps ${describe(slots[j])}.`, [slots[i].course?.code, slots[j].course?.code]);
      }
    }
  }
  for (const slot of slots.filter((s) => s.assignedCount >= s.maxCapacity)) {
    add("SLOT_FULL", `${describe(slot)} has no free seats.`, [slot.course?.code]);
  }

  // Bachelor project: at most two core and two humanities courses with it
  if (hasBachelorProject(schedule)) {
    const issue = bachelorLimitIssue(courses);
    if (issue) add("BACHELOR_COURSE_LIMIT", issue);
  }

  // Credit hours
  if (hours.unapprovedExtraHours > 0) {
    add(
      "CREDIT_HOURS",
      `${hours.selectedHours} hours selected but only ${hours.allowedHours + hours.approvedExtraHours} are allowed` +
        (allowance.onProbation
          ? " (the student is on probation, so no increase can be approved)."
          : `; ${hours.unapprovedExtraHours} extra hour(s) need approval.`)
    );
  }

  return { ready: issues.length === 0, issues, notes };
}

// Everything the Build Schedule page needs for one student and term
async function draftView(student, term) {
  const schedule = await findSchedule(student._id, term._id);
  const mandatory = await mandatoryView(student, term, schedule);
  const allowance = calculateCreditHourAllowance(student);
  const hours = hoursSummary(schedule, allowance, await paidExtraHours(student, schedule, term));

  return {
    student,
    term: termSummary(term),
    allowance,
    hours,
    draft: draftSummary(schedule),
    mandatory,
    eligible: await eligibleView(student, term, schedule, mandatory),
    bachelorEligibility: await calculateBachelorEligibility(student),
    validation: schedule
      ? await validationView(student, term, schedule, mandatory, hours, allowance)
      : null,
  };
}

/*
 * Requirement 79 (also used before Ready for Review / Process, Reqs 80-81):
 * the validation result of the student's draft for the term.
 */
export async function validateDraft({ viewer, studentId, termId }) {
  const student = await loadStudent(studentId);
  if (viewer) ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);
  const view = await draftView(student, term);
  if (!view.draft) {
    throw new DraftScheduleError(404, "DRAFT_NOT_FOUND", "Create a draft schedule first.");
  }
  return view.validation;
}

/*
 * The draft a change is made to: it must exist, still be editable, and the
 * advising deadline must not have passed.
 */
async function loadEditableDraft(student, term) {
  ensureAdvisingOpen(term);

  const schedule = await StudentSchedule.findOne({ student: student._id, term: term._id });
  if (!schedule) {
    throw new DraftScheduleError(404, "DRAFT_NOT_FOUND", "Create a draft schedule first.");
  }
  if (!EDITABLE_STATUSES.includes(schedule.status)) {
    throw new DraftScheduleError(
      409,
      "DRAFT_NOT_EDITABLE",
      `The schedule is "${schedule.status}" and can no longer be edited.`
    );
  }

  return schedule;
}

async function findSchedule(studentId, termId) {
  return StudentSchedule.findOne({ student: studentId, term: termId })
    .populate("courses", "code name creditHours courseType prerequisites lectureHours tutorialHours labHours")
    .populate("createdBy", "fullName")
    .populate("updatedBy", "fullName")
    .populate("savedBy", "fullName")
    .lean();
}

/*
 * Terms a draft can be built for: the advising deadline has not passed yet.
 */
export async function listDraftTerms() {
  const terms = await AcademicTerm.find({ advisingDeadline: { $gte: new Date() } }).sort({ termStart: 1 });
  return { terms: terms.map(termSummary) };
}

/*
 * The student's schedule for one term (null when no draft was created yet).
 */
export async function getDraft({ viewer, studentId, termId }) {
  const student = await loadStudent(studentId);
  ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);

  return draftView(student, term);
}

/*
 * Requirement 62
 * Creates an open (Draft) schedule for the student in the chosen term.
 * Preferences are shown on the page but are optional: they never block this.
 */
export async function createDraft({ viewer, studentId, termId }) {
  const student = await loadStudent(studentId);
  ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);
  ensureAdvisingOpen(term);

  const existing = await StudentSchedule.exists({ student: student._id, term: term._id });
  if (existing) {
    throw new DraftScheduleError(
      409,
      "SCHEDULE_EXISTS",
      `${student.fullName} already has a schedule for ${term.season} ${term.academicYear}.`
    );
  }

  try {
    await StudentSchedule.create({
      student: student._id,
      term: term._id,
      studentType: "advising",
      status: "Draft",
      courses: [],
      slots: [],
      createdBy: viewer._id,
      updatedBy: viewer._id,
    });
  } catch (error) {
    // Two staff members created it at the same moment: the unique index wins
    if (error?.code === 11000) {
      throw new DraftScheduleError(409, "SCHEDULE_EXISTS", "A schedule for this term already exists.");
    }
    throw error;
  }

  return draftView(student, term);
}

/*
 * Requirement 63
 * Saves which mandatory courses the draft includes. They are selected before
 * other courses and consume the allowance first; going over it is shown as
 * extra hours (Req 73) and flagged by validation (Req 79) rather than blocked,
 * because the courses are required. Only mandatory candidates with a published
 * offering in the term can be selected. The new selection replaces the old one.
 */
export async function selectMandatoryCourses({ viewer, studentId, termId, courseIds }) {
  if (!Array.isArray(courseIds)) {
    throw new DraftScheduleError(400, "INVALID_COURSES", "courseIds must be a list of course IDs.");
  }

  const student = await loadStudent(studentId);
  ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);
  const schedule = await loadEditableDraft(student, term);

  const { candidates } = await mandatoryView(student, term, schedule);
  const byId = new Map(candidates.filter((c) => c.courseId).map((c) => [c.courseId, c]));
  const chosen = [...new Set(courseIds.map(String))];

  for (const id of chosen) {
    const candidate = byId.get(id);
    if (!candidate) {
      throw new DraftScheduleError(
        400,
        "NOT_MANDATORY",
        "Only the student's failed or unattended courses can be selected as mandatory."
      );
    }
    if (!candidate.offeredInTerm) {
      throw new DraftScheduleError(
        409,
        "NOT_OFFERED",
        `${candidate.code} cannot be selected: ${candidate.unavailableReason?.toLowerCase() ?? "not offered"} (${term.season} ${term.academicYear}).`
      );
    }
  }

  // Swap the previous mandatory selection for the new one, keeping other courses
  const previous = new Set(schedule.mandatoryCourses.map(String));
  const others = schedule.courses.filter((id) => !previous.has(String(id)));
  schedule.courses = [...chosen, ...others.filter((id) => !chosen.includes(String(id)))];
  schedule.mandatoryCourses = chosen;
  schedule.mandatorySelectedAt = new Date();
  schedule.updatedBy = viewer._id;
  await schedule.save();

  return draftView(student, term);
}

// The courses currently in the draft (for hour and bachelor-project checks)
async function draftCourses(schedule) {
  return Course.find({ _id: { $in: schedule.courses } }).select("code name creditHours courseType").lean();
}

/*
 * Requirement 71
 * Adds one eligible (Req 70) non-mandatory course. Mandatory courses must be
 * selected first (Req 63), and once the allowance is used up no other course
 * can be added unless extra hours were approved for the draft.
 */
export async function addCourse({ viewer, studentId, termId, courseId }) {
  const student = await loadStudent(studentId);
  ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);
  const schedule = await loadEditableDraft(student, term);

  if (!schedule.mandatorySelectedAt) {
    throw new DraftScheduleError(
      409,
      "MANDATORY_NOT_SELECTED",
      "Save the mandatory course selection before adding other courses."
    );
  }

  if (schedule.courses.some((id) => String(id) === String(courseId))) {
    throw new DraftScheduleError(409, "ALREADY_IN_DRAFT", "This course is already in the draft.");
  }

  const mandatory = await mandatoryView(student, term, schedule);
  const { courses } = await eligibleView(student, term, schedule, mandatory);
  const course = courses.find((c) => c.courseId === String(courseId));
  if (!course) {
    throw new DraftScheduleError(
      400,
      "NOT_ELIGIBLE",
      "The student is not eligible for this course in this term."
    );
  }

  const current = await draftCourses(schedule);
  if (hasBachelorProject(schedule)) {
    const issue = bachelorLimitIssue([...current, course]);
    if (issue) throw new DraftScheduleError(409, "BACHELOR_COURSE_LIMIT", issue);
  }

  const limit =
    allowedCourseHours(schedule, calculateCreditHourAllowance(student)) +
    (await paidExtraHours(student, schedule, term));
  const hours = current.reduce((sum, c) => sum + (c.creditHours || 0), 0);
  if (hours + course.creditHours > limit) {
    throw new DraftScheduleError(
      409,
      "EXTRA_HOURS_NOT_APPROVED",
      `Adding ${course.code} makes ${hours + course.creditHours} hours, above the ${limit} allowed. ` +
        "Approved extra hours are needed first."
    );
  }

  schedule.courses.push(course.courseId);
  schedule.updatedBy = viewer._id;
  await schedule.save();

  return draftView(student, term);
}

/*
 * Requirement 72
 * Removes a non-mandatory course (and any of its slots) from the draft.
 * Mandatory courses cannot be removed here: they leave the draft only through
 * the mandatory selection (Req 63) or an approved removal request (Req 64).
 */
export async function removeCourse({ viewer, studentId, termId, courseId }) {
  const student = await loadStudent(studentId);
  ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);
  const schedule = await loadEditableDraft(student, term);

  if (!schedule.courses.some((id) => String(id) === String(courseId))) {
    throw new DraftScheduleError(404, "COURSE_NOT_IN_DRAFT", "This course is not in the draft.");
  }
  if (schedule.mandatoryCourses.some((id) => String(id) === String(courseId))) {
    throw new DraftScheduleError(
      409,
      "MANDATORY_COURSE",
      "Mandatory courses cannot be removed here. Change the mandatory selection or request a removal."
    );
  }

  const courseSlots = new Set(
    (await Slot.find({ _id: { $in: schedule.slots }, course: courseId }).select("_id").lean()).map((s) =>
      String(s._id)
    )
  );
  // The draft held a seat in each of those slots; give them back
  await Slot.releaseSeats([...courseSlots]);
  schedule.courses = schedule.courses.filter((id) => String(id) !== String(courseId));
  schedule.slots = schedule.slots.filter((id) => !courseSlots.has(String(id)));
  schedule.updatedBy = viewer._id;
  await schedule.save();

  return draftView(student, term);
}

/*
 * Requirement 74
 * Saves the draft as it is, complete or not, with optional notes, so the
 * Advisor / Coordinator can continue later. Nothing is validated and the
 * status stays Draft (or Reopened); every course change is already stored.
 */
export async function saveDraft({ viewer, studentId, termId, notes }) {
  if (notes !== undefined && notes !== null && typeof notes !== "string") {
    throw new DraftScheduleError(400, "INVALID_NOTES", "Notes must be text.");
  }
  if (typeof notes === "string" && notes.trim().length > 2000) {
    throw new DraftScheduleError(400, "INVALID_NOTES", "Notes can be at most 2000 characters.");
  }

  const student = await loadStudent(studentId);
  ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);
  const schedule = await loadEditableDraft(student, term);

  if (typeof notes === "string") schedule.draftNotes = notes.trim();
  schedule.savedAt = new Date();
  schedule.savedBy = viewer._id;
  schedule.updatedBy = viewer._id;
  await schedule.save();

  return draftView(student, term);
}

/*
 * Requirement 60
 * Adds the bachelor project to an eligible student's draft and records whether
 * it is done in Winter or Spring. Up to four other courses may go with it (at
 * most two core and two humanities); they all count as extra hours and follow
 * the extra-hours approval and payment flow.
 */
export async function addBachelorProject({ viewer, studentId, termId, season }) {
  if (!["Winter", "Spring"].includes(season)) {
    throw new DraftScheduleError(400, "INVALID_SEASON", "Choose Winter or Spring for the bachelor project.");
  }

  const student = await loadStudent(studentId);
  ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);
  const schedule = await loadEditableDraft(student, term);

  const eligibility = await calculateBachelorEligibility(student);
  if (!eligibility.eligible) {
    throw new DraftScheduleError(
      409,
      "NOT_BACHELOR_ELIGIBLE",
      `${student.fullName} is not eligible for the bachelor project: ${eligibility.reasons.join("; ")}`
    );
  }

  const issue = bachelorLimitIssue(await draftCourses(schedule));
  if (issue) throw new DraftScheduleError(409, "BACHELOR_COURSE_LIMIT", `${issue} Remove courses first.`);

  schedule.bachelorProject = { season, addedAt: new Date(), addedBy: viewer._id };
  schedule.updatedBy = viewer._id;
  await schedule.save();

  return draftView(student, term);
}

/*
 * Requirement 60: takes the bachelor project out of the draft again.
 */
export async function removeBachelorProject({ viewer, studentId, termId }) {
  const student = await loadStudent(studentId);
  ensureCanBuild(viewer, student);
  const term = await loadTerm(termId);
  const schedule = await loadEditableDraft(student, term);

  if (!hasBachelorProject(schedule)) {
    throw new DraftScheduleError(404, "NO_BACHELOR_PROJECT", "The draft has no bachelor project.");
  }

  schedule.bachelorProject = undefined;
  schedule.updatedBy = viewer._id;
  await schedule.save();

  return draftView(student, term);
}
