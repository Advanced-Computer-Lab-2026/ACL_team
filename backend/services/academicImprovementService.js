import mongoose from "mongoose";
import AcademicRecord from "../models/AcademicRecord.js";
import AcademicImprovementRequest from "../models/AcademicImprovementRequest.js";
import AcademicImprovementPlan from "../models/AcademicImprovementPlan.js";
import Course from "../models/Course.js";
import User from "../models/User.js";
import StudentPlanner from "../models/StudentPlanner.js";
import { ACADEMIC_SIMULATION_POLICY } from "../config/academicSimulation.js";
import { getStudentAcademicHistory } from "./advisingService.js";
import { createNotification } from "./notificationService.js";
import { planningContext, suggestions, unrealistic } from "./improvementPlanning.js";

export class AcademicImprovementError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const fail = (status, code, message) => {
  throw new AcademicImprovementError(status, code, message);
};

const SEASON_ORDER = ["Winter", "Spring", "Summer", "First Makeup", "Second Makeup"];
const attemptOrder = (record) =>
  (parseInt(String(record.academicYear).split("/")[0], 10) || 0) * 10 +
  SEASON_ORDER.indexOf(record.season);

function courseView(course) {
  return {
    code: course.code,
    name: course.name || "Unknown course",
    creditHours: Number(course.creditHours) || 0,
    ...(course.grade !== undefined ? { grade: course.grade ?? null } : {}),
    ...(course.gradePoints !== undefined ? { gradePoints: course.gradePoints ?? null } : {}),
    ...(course.status !== undefined ? { status: course.status ?? null } : {}),
    ...(course.season !== undefined ? { season: course.season ?? null } : {}),
    ...(course.year !== undefined ? { academicYear: course.year ?? null } : {}),
  };
}

async function buildSnapshot(studentId) {
  const history = await getStudentAcademicHistory(studentId, { includeNormal: true });
  const records = await AcademicRecord.find({ student: studentId })
    .populate("course", "code name creditHours")
    .lean();
  records.sort((a, b) => attemptOrder(a) - attemptOrder(b));

  const attempts = records.map((record) =>
    courseView({
      code: record.course?.code || record.courseCode,
      name: record.course?.name,
      creditHours: record.creditHours ?? record.course?.creditHours,
      grade: record.grade,
      gradePoints: record.gradePoints,
      status: record.status,
      season: record.season,
      year: record.academicYear,
    })
  );

  const attemptsByCourse = new Map();
  for (const attempt of attempts) {
    const courseAttempts = attemptsByCourse.get(attempt.code) ?? [];
    courseAttempts.push(attempt);
    attemptsByCourse.set(attempt.code, courseAttempts);
  }

  const failedCourses = [...attemptsByCourse.entries()]
    .filter(([, courseAttempts]) => courseAttempts.some((attempt) => attempt.status === "failed"))
    .map(([, courseAttempts]) => courseAttempts.filter((attempt) => attempt.status === "failed").slice(-1)[0]);
  const repeatedCourses = [...attemptsByCourse.entries()]
    .filter(([, courseAttempts]) => courseAttempts.length > 1)
    .map(([code, courseAttempts]) => ({
      code,
      name: courseAttempts.slice(-1)[0].name,
      attemptCount: courseAttempts.length,
    }));

  const completedCourses = history.completed.map(courseView);
  const currentCourses = history.current.map(courseView);
  const remainingCourses = history.remaining.map(courseView);
  const courseOptionsByCode = new Map();
  const addCourseOption = (course) => {
    if (course?.code && !courseOptionsByCode.has(course.code)) {
      courseOptionsByCode.set(course.code, courseView(course));
    }
  };

  [...completedCourses, ...currentCourses, ...remainingCourses, ...attempts].forEach(addCourseOption);
  for (const course of [
    ...(history.electives?.completed ?? []),
    ...(history.electives?.current ?? []),
    ...(history.electives?.options ?? []),
  ]) {
    addCourseOption(course);
  }

  const requiredRemainingHours = remainingCourses.reduce(
    (sum, course) => sum + course.creditHours,
    0
  );
  const electiveSlots = history.electives?.remainingCount ?? 0;
  const electiveHours = (history.electives?.options ?? [])
    .map((course) => Number(course.creditHours))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const canFillElectiveSlots = electiveHours.length >= electiveSlots;
  const minimum = electiveSlots === 0
    ? requiredRemainingHours
    : canFillElectiveSlots
      ? requiredRemainingHours + electiveHours.slice(0, electiveSlots).reduce((sum, hours) => sum + hours, 0)
      : null;
  const maximum = electiveSlots === 0
    ? requiredRemainingHours
    : canFillElectiveSlots
      ? requiredRemainingHours + electiveHours.slice(-electiveSlots).reduce((sum, hours) => sum + hours, 0)
      : null;

  return {
    capturedAt: new Date(),
    student: {
      fullName: history.student.fullName,
      studentId: history.student.studentId ?? null,
      major: history.student.major ?? null,
      currentSemester: history.student.currentSemester ?? null,
      currentCgpa: history.student.gpa ?? null,
      academicStanding: history.student.academicStanding ?? null,
    },
    completedHours: history.completedHours,
    remainingCreditHours: {
      requiredCourses: requiredRemainingHours,
      electiveSlots,
      minimum,
      maximum,
    },
    completedCourses,
    currentCourses,
    remainingCourses,
    attempts,
    failedCourses,
    repeatedCourses,
    courseOptions: [...courseOptionsByCode.values()].sort((a, b) => a.code.localeCompare(b.code)),
  };
}

// Read-only view for coordinators: the request, the published plan (never drafts) and how the student responded
export async function getCoordinatorRequestDetail(requestId) {
  if (!mongoose.isValidObjectId(requestId)) fail(404, "REQUEST_NOT_FOUND", "That academic improvement request was not found.");
  const request = await AcademicImprovementRequest.findById(requestId)
    .populate("student", "fullName studentId email")
    .populate("advisor", "fullName email")
    .lean();
  if (!request) fail(404, "REQUEST_NOT_FOUND", "That academic improvement request was not found.");
  const plan = await AcademicImprovementPlan.findOne({ request: request._id }).lean();
  return {
    request: {
      ...requestView(request),
      student: request.student ? { fullName: request.student.fullName, studentId: request.student.studentId ?? null, email: request.student.email } : null,
      advisor: request.advisor ? { fullName: request.advisor.fullName, email: request.advisor.email } : null,
      currentCgpa: request.academicSnapshot?.student?.currentCgpa ?? null,
    },
    overview: academicOverview(request.academicSnapshot),
    plan: plan?.published
      ? {
          content: plan.published.content,
          publishedAt: plan.published.publishedAt,
          studentReview: plan.studentReview,
          steps: stepsFor(plan),
          versions: (plan.versions ?? []).map((v) => ({ version: v.version, changeReason: v.changeReason, savedAt: v.savedAt })),
        }
      : null,
  };
}

function requestView(request) {
  return {
    id: String(request._id),
    targetCgpa: request.targetCgpa,
    mode: request.mode ?? "semester",
    strugglingCourses: request.strugglingCourses,
    concerns: request.concerns,
    status: request.status,
    submittedAt: request.submittedAt,
  };
}

export async function getMine(user) {
  const [academicSnapshot, requests, student, baseline] = await Promise.all([
    buildSnapshot(user._id),
    AcademicImprovementRequest.find({ student: user._id }).sort({ submittedAt: -1 }).lean(),
    User.findById(user._id).select("assignedAdvisor").populate("assignedAdvisor", "fullName email").lean(),
    currentGpaBaseline(user._id).then(baselineView, () => null),
  ]);

  const full = baseline ? await currentGpaBaseline(user._id).catch(() => null) : null;
  return {
    academicSnapshot,
    baseline,
    planning: full ? suggestions(await buildContext(academicSnapshot, full)) : null,
    planningNext: full ? suggestions(await buildContext(academicSnapshot, full, [], "cumulative")) : null,
    gradePoints: ACADEMIC_SIMULATION_POLICY.gradePoints,
    advisor: student?.assignedAdvisor
      ? { fullName: student.assignedAdvisor.fullName, email: student.assignedAdvisor.email }
      : null,
    requests: requests.map(requestView),
  };
}

export async function submitRequest(user, body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    fail(400, "INVALID_REQUEST", "Enter your academic improvement request.");
  }
  const mode = body.mode === "cumulative" ? "cumulative" : "semester";
  const targetCgpa = typeof body.targetCgpa === "number"
    ? body.targetCgpa
    : typeof body.targetCgpa === "string" && body.targetCgpa.trim()
      ? Number(body.targetCgpa)
      : Number.NaN;
  if (!Number.isFinite(targetCgpa) || targetCgpa < 0.7 || targetCgpa > 5) {
    fail(400, "INVALID_TARGET_CGPA", "Enter a target CGPA from 0.70 to 5.00.");
  }

  if (typeof body.concerns !== "string") {
    fail(400, "CONCERNS_REQUIRED", "Describe your academic concerns.");
  }
  const concerns = body.concerns.trim();
  if (concerns.length < 10) fail(400, "CONCERNS_TOO_SHORT", "Describe your academic concerns in at least 10 characters.");
  if (concerns.length > 1500) fail(400, "CONCERNS_TOO_LONG", "Keep your concerns under 1500 characters.");

  // Cumulative requests never ask the student to pick courses: the system proposes the next courses and the advisor builds the plan
  if (mode === "semester") {
    if (!Array.isArray(body.strugglingCourses) || body.strugglingCourses.length === 0) {
      fail(400, "COURSES_REQUIRED", "Choose at least one course you are struggling with.");
    }
    if (body.strugglingCourses.length > 20) {
      fail(400, "TOO_MANY_COURSES", "Choose no more than 20 courses.");
    }
  }

  const academicSnapshot = await buildSnapshot(user._id);
  const official = await currentGpaBaseline(user._id).catch(() => null);
  let courseInputs = body.strugglingCourses;
  if (mode === "cumulative") {
    if (!official) fail(409, "NO_OFFICIAL_CGPA", "Your official CGPA and graded credits are needed before a cumulative plan can be built.");
    const proposal = suggestions(await buildContext(academicSnapshot, official, [], "cumulative"));
    courseInputs = proposal.courses.map((course) => course.code);
    if (!courseInputs.length) fail(409, "NO_NEXT_COURSES", "There are no remaining courses to plan.");
  }
  if (official) {
    const { bounds } = suggestions(await buildContext(academicSnapshot, official, [], mode));
    if (targetCgpa < bounds.minTarget - 1e-9) {
      fail(400, "UNREALISTIC_TARGET_CGPA", `${targetCgpa.toFixed(2)} is not realistic from your record for these courses. The best your record supports is about ${bounds.minTarget.toFixed(2)}.`);
    }
  }
  const options = new Map(
    academicSnapshot.courseOptions.map((course) => [course.code.toUpperCase(), course])
  );
  const values = courseInputs.map((course) => {
    if (typeof course !== "string") {
      fail(400, "INVALID_COURSE", "Enter each course as text.");
    }
    const text = course.trim();
    if (!text || text.length > 80) {
      fail(400, "INVALID_COURSE", "Each course must be between 1 and 80 characters.");
    }
    return text;
  });
  const unique = new Map(values.map((value) => [value.toUpperCase(), value]));
  const strugglingCourses = [...unique.values()].map((value) => {
    const knownCourse = options.get(value.toUpperCase());
    return knownCourse
      ? { code: knownCourse.code, name: knownCourse.name }
      : { code: value, name: value };
  });
  if (!strugglingCourses.length) {
    fail(400, "COURSES_REQUIRED", "Choose at least one course you are struggling with.");
  }

  const student = await User.findById(user._id).select("fullName studentId assignedAdvisor").lean();
  const advisor = student?.assignedAdvisor
    ? await User.findOne({ _id: student.assignedAdvisor, role: "advisor", active: true }).select("_id")
    : null;
  if (!advisor) {
    fail(409, "NO_ADVISOR", "You do not currently have an active assigned advisor.");
  }

  const request = await AcademicImprovementRequest.create({
    student: user._id,
    advisor: advisor._id,
    targetCgpa,
    mode,
    strugglingCourses,
    concerns,
    academicSnapshot,
  });

  await createNotification({
    recipient: advisor._id,
    title: "Academic improvement request",
    message: `${student.fullName} (${student.studentId ?? "no student ID"}) requested academic improvement assistance.`,
    type: "academicImprovement",
    link: "/academic-improvement/inbox",
  });

  return requestView(request);
}

// Where each request stands: awaiting a plan, published, acknowledged or changes requested
async function planStatusOf(requests) {
  const plans = await AcademicImprovementPlan.find({ request: { $in: requests.map((r) => r._id) } }).select("request published studentReview").lean();
  const byRequest = new Map(plans.map((p) => [String(p.request), p]));
  return (request) => {
    const plan = byRequest.get(String(request._id));
    return !plan?.published ? "Awaiting plan"
      : plan.studentReview?.status === "Change requested" ? "Changes requested"
      : plan.studentReview?.status === "Acknowledged" ? "Acknowledged"
      : `Published v${plan.published.content.version}`;
  };
}

export async function listForAdvisor(user) {
  const requests = await AcademicImprovementRequest.find({ advisor: user._id })
    .sort({ submittedAt: -1 })
    .limit(100)
    .populate("student", "fullName studentId email")
    .lean();

  const planStatus = await planStatusOf(requests);

  return requests.map((request) => ({
    ...requestView(request),
    planStatus: planStatus(request),
    student: request.student
      ? {
          id: String(request.student._id),
          fullName: request.student.fullName,
          studentId: request.student.studentId ?? null,
          email: request.student.email,
        }
      : null,
    academicSnapshot: request.academicSnapshot,
  }));
}

export async function listForCoordinator() {
  const requests = await AcademicImprovementRequest.find({})
    .sort({ submittedAt: -1 })
    .populate("student", "fullName studentId email")
    .populate("advisor", "fullName email")
    .lean();

  const planStatus = await planStatusOf(requests);
  return requests.map((request) => ({
    ...requestView(request),
    planStatus: planStatus(request),
    student: request.student
      ? {
          id: String(request.student._id),
          fullName: request.student.fullName,
          studentId: request.student.studentId ?? null,
          email: request.student.email,
        }
      : null,
    advisor: request.advisor
      ? { fullName: request.advisor.fullName, email: request.advisor.email }
      : null,
    academicSnapshot: request.academicSnapshot,
  }));
}

function termRank(year, season) {
  const startYear = Number.parseInt(String(year).split("/")[0], 10) || 0;
  return startYear * 10 + Math.max(0, SEASON_ORDER.indexOf(season));
}

function academicOverview(snapshot) {
  const sessions = new Map();
  for (const attempt of snapshot.attempts) {
    if (typeof attempt.gradePoints !== "number" || attempt.creditHours <= 0) continue;
    const key = `${attempt.academicYear}|${attempt.season}`;
    const session = sessions.get(key) ?? {
      academicYear: attempt.academicYear,
      season: attempt.season,
      points: 0,
      hours: 0,
    };
    session.points += attempt.gradePoints * attempt.creditHours;
    session.hours += attempt.creditHours;
    sessions.set(key, session);
  }

  const semesterGpas = [...sessions.values()]
    .sort((a, b) => termRank(a.academicYear, a.season) - termRank(b.academicYear, b.season))
    .map((session) => ({
      academicYear: session.academicYear,
      season: session.season,
      gpa: Number((session.points / session.hours).toFixed(2)),
    }));
  const previous = semesterGpas.at(-2)?.gpa;
  const latest = semesterGpas.at(-1)?.gpa;
  const gpaTrend = previous === undefined || latest === undefined
    ? "insufficient_history"
    : latest > previous + 0.01
      ? "declining"
      : latest < previous - 0.01
        ? "improving"
        : "stable";

  return {
    repeatedCourseCount: snapshot.repeatedCourses.length,
    failedCourseCount: snapshot.failedCourses.length,
    semesterGpas,
    gpaTrend,
    interpretation: "These are indicators for advisor review, not diagnoses or predictions.",
  };
}

async function getCourseWorkloadIndicators(codes) {
  const uniqueCodes = [...new Set(codes.filter(Boolean))];
  if (!uniqueCodes.length) return [];

  const courses = await Course.find({ code: { $in: uniqueCodes } })
    .select("code name")
    .lean();
  const byCode = new Map(courses.map((course) => [course.code, course]));
  const codeById = new Map(courses.map((course) => [String(course._id), course.code]));
  const records = courses.length
    ? await AcademicRecord.find({ course: { $in: courses.map((course) => course._id) } })
        .select("course student grade gradePoints status academicYear")
        .lean()
    : [];
  const grouped = new Map();
  for (const record of records) {
    const code = codeById.get(String(record.course));
    if (!code || typeof record.gradePoints !== "number") continue;
    const values = grouped.get(code) ?? [];
    values.push(record);
    grouped.set(code, values);
  }

  return uniqueCodes.map((code) => {
    const course = byCode.get(code);
    const attempts = grouped.get(code) ?? [];
    const grades = {};
    const attemptsByStudent = new Map();
    for (const attempt of attempts) {
      if (attempt.grade) grades[attempt.grade] = (grades[attempt.grade] ?? 0) + 1;
      const studentId = String(attempt.student);
      attemptsByStudent.set(studentId, (attemptsByStudent.get(studentId) ?? 0) + 1);
    }

    const years = attempts.map((attempt) => attempt.academicYear).filter(Boolean).sort();
    const repeatedStudents = [...attemptsByStudent.values()].filter((count) => count > 1).length;
    const failedAttempts = attempts.filter((attempt) => attempt.status === "failed").length;
    const sampleSize = attempts.length;
    return {
      code,
      name: course?.name ?? code,
      period: years.length ? { from: years[0], to: years[years.length - 1] } : null,
      sampleSize,
      studentCount: attemptsByStudent.size,
      sufficientSample: sampleSize >= ACADEMIC_SIMULATION_POLICY.minimumCourseSampleSize,
      gradeDistribution: grades,
      failureRate: sampleSize ? Number((failedAttempts / sampleSize).toFixed(3)) : null,
      repeatRate: attemptsByStudent.size
        ? Number((repeatedStudents / attemptsByStudent.size).toFixed(3))
        : null,
      sampleNote: sampleSize >= ACADEMIC_SIMULATION_POLICY.minimumCourseSampleSize
        ? `Based on ${sampleSize} graded attempts from ${years[0]} to ${years[years.length - 1]}.`
        : `Limited historical data (${sampleSize} graded attempts); do not treat this as a reliable course difficulty rating.`,
    };
  });
}

async function advisorRequest(user, requestId) {
  if (!mongoose.isValidObjectId(requestId)) return null;
  return AcademicImprovementRequest.findOne({ _id: requestId, advisor: user._id })
    .populate("student", "fullName studentId email")
    .lean();
}

async function currentGpaBaseline(studentId) {
  const [student, attempts] = await Promise.all([
    User.findById(studentId).select("gpa").lean(),
    AcademicRecord.find({
      student: studentId,
      gradePoints: { $type: "number" },
      creditHours: { $gt: 0 },
    })
      .select("gradePoints creditHours")
      .lean(),
  ]);
  const gpaCredits = attempts.reduce((sum, attempt) => sum + attempt.creditHours, 0);
  if (typeof student?.gpa !== "number" || gpaCredits <= 0) {
    fail(409, "CGPA_BASELINE_UNAVAILABLE", "A current official CGPA and graded credit history are required before scenarios can be calculated.");
  }
  return {
    cgpa: student.gpa,
    credits: gpaCredits,
    points: student.gpa * gpaCredits,
  };
}

// What a realistic plan looks like for this student, from the official record and past results of each course
async function buildContext(snapshot, baseline, extraCodes = [], mode = "semester", pick = null) {
  const base = planningContext({ snapshot, baseline, mode, pick });
  const indicators = await getCourseWorkloadIndicators([...base.ahead, ...(mode === "cumulative" ? base.candidates : []), ...extraCodes]);
  return planningContext({ snapshot, baseline, indicators, mode, pick });
}

function normalizeSupportActions(actions) {
  if (!Array.isArray(actions) || actions.length === 0 || actions.length > 10) {
    fail(400, "INVALID_SUPPORT_ACTIONS", "Add between 1 and 10 support actions.");
  }
  return actions.map((action) => {
    const description = String(action?.description ?? "").trim();
    if (description.length < 5 || description.length > 300) {
      fail(400, "INVALID_SUPPORT_ACTION", "Each support action must be between 5 and 300 characters.");
    }
    let dueDate = null;
    if (action.dueDate) {
      dueDate = new Date(action.dueDate);
      if (Number.isNaN(dueDate.getTime())) fail(400, "INVALID_ACTION_DATE", "Choose a valid support-action due date.");
    }
    const category = ACADEMIC_SIMULATION_POLICY.supportCategories.includes(action.category) ? action.category : "Other";
    return { description, category, dueDate };
  });
}

async function calculateScenarios(courseOptions, body, baseline, snapshot) {
  if (!Array.isArray(body.scenarios) || body.scenarios.length < 2 || body.scenarios.length > 5) {
    fail(400, "INVALID_SCENARIOS", "Compare at least two and no more than five scenarios.");
  }
  const knownCourses = new Map(
    courseOptions.map((course) => [course.code.toUpperCase(), course])
  );
  const names = new Set();
  const requestedCourses = [];
  const pending = [];
  const cleanScenarios = body.scenarios.map((scenario) => {
    const name = String(scenario?.name ?? "").trim();
    const termLabel = String(scenario?.termLabel ?? "").trim();
    if (name.length < 2 || name.length > 60 || names.has(name.toLowerCase())) {
      fail(400, "INVALID_SCENARIO_NAME", "Give each scenario a unique name between 2 and 60 characters.");
    }
    names.add(name.toLowerCase());
    if (termLabel.length < 2 || termLabel.length > 80) {
      fail(400, "INVALID_SCENARIO_TERM", "Give each scenario a term or workload label between 2 and 80 characters.");
    }
    if (!Array.isArray(scenario.courses) || !scenario.courses.length || scenario.courses.length > 15) {
      fail(400, "INVALID_SCENARIO_COURSES", "Each scenario needs between 1 and 15 planned courses.");
    }
    const courses = [];
    const included = new Set();
    for (const line of scenario.courses) {
      const code = String(line?.code ?? "").trim();
      const key = code.toUpperCase();
      const targetGrade = String(line?.targetGrade ?? "").trim();
      if (!knownCourses.has(key)) {
        fail(400, "UNKNOWN_SCENARIO_COURSE", `Course ${code || "(blank)"} is not in this student's academic course list.`);
      }
      if (included.has(key)) fail(400, "DUPLICATE_SCENARIO_COURSE", `Course ${knownCourses.get(key).code} appears more than once in a scenario.`);
      if (!Object.hasOwn(ACADEMIC_SIMULATION_POLICY.gradePoints, targetGrade)) {
        fail(400, "INVALID_TARGET_GRADE", `Choose a valid target grade for ${knownCourses.get(key).code}.`);
      }
      included.add(key);
      requestedCourses.push(knownCourses.get(key).code);
      pending.push({ code: knownCourses.get(key).code, targetGrade });
      courses.push({ code: knownCourses.get(key).code, targetGrade });
    }
    return { name, termLabel, courses };
  });

  // A scenario can never be unrealistic: the best grade worth planning depends on this student's own record
  if (snapshot) {
    const ctx = await buildContext(snapshot, baseline, requestedCourses);
    for (const { code, targetGrade } of pending) {
      const why = unrealistic(code, targetGrade, ctx);
      if (why) fail(400, "UNREALISTIC_GRADE", why);
    }
  }

  const catalogue = await Course.find({
    code: { $in: requestedCourses },
    active: { $ne: false },
  })
    .select("code name creditHours")
    .lean();
  const coursesByCode = new Map(catalogue.map((course) => [course.code.toUpperCase(), course]));
  const indicators = new Map(
    (await getCourseWorkloadIndicators(requestedCourses)).map((indicator) => [indicator.code.toUpperCase(), indicator])
  );

  return cleanScenarios.map((scenario) => {
    let plannedCreditHours = 0;
    let futurePoints = 0;
    const courses = scenario.courses.map((line) => {
      const course = coursesByCode.get(line.code.toUpperCase());
      if (!course || course.creditHours <= 0) {
        fail(400, "COURSE_UNAVAILABLE", `Course ${line.code} is no longer available for planning.`);
      }
      const gradePoints = ACADEMIC_SIMULATION_POLICY.gradePoints[line.targetGrade];
      plannedCreditHours += course.creditHours;
      futurePoints += gradePoints * course.creditHours;
      const indicator = indicators.get(course.code.toUpperCase());
      return {
        code: course.code,
        name: course.name,
        creditHours: course.creditHours,
        targetGrade: line.targetGrade,
        gradePoints,
        failureRate: indicator?.sufficientSample ? indicator.failureRate : null,
        sampleSize: indicator?.sampleSize ?? 0,
      };
    });
    const workloadFlags = workloadFlagsFor(courses, plannedCreditHours);
    const projectedCgpa = Number(
      ((baseline.points + futurePoints) / (baseline.credits + plannedCreditHours)).toFixed(2)
    );
    // Likely range: every course one grade step better or worse (an estimate, never a promise)
    const order = Object.keys(ACADEMIC_SIMULATION_POLICY.gradePoints).filter((grade) => grade !== "F");
    const shifted = (step) => {
      const points = courses.reduce((sum, course) => {
        const at = Math.max(0, Math.min(order.length - 1, order.indexOf(course.targetGrade) + step));
        return sum + ACADEMIC_SIMULATION_POLICY.gradePoints[order[at]] * course.creditHours;
      }, 0);
      return Number(((baseline.points + points) / (baseline.credits + plannedCreditHours)).toFixed(2));
    };
    return {
      name: scenario.name,
      termLabel: scenario.termLabel,
      courses,
      plannedCreditHours,
      plannedGpa: Number((futurePoints / plannedCreditHours).toFixed(2)),
      projectedCgpa,
      bestCgpa: Math.min(projectedCgpa, shifted(-1)),
      worstCgpa: Math.max(projectedCgpa, shifted(1)),
      workloadFlags,
    };
  });
}

// Credit hours and historical difficulty are reported separately; flags only
// prompt advisor review and never block a scenario.
function workloadFlagsFor(courses, creditHours) {
  const flags = [];
  const { heavyCreditLoad, highFailureRate, demandingCourseThreshold } = ACADEMIC_SIMULATION_POLICY;
  if (creditHours > heavyCreditLoad) {
    flags.push(`Heavy credit load: ${creditHours} credits (above ${heavyCreditLoad}).`);
  }
  const demanding = courses.filter((course) => course.failureRate !== null && course.failureRate >= highFailureRate);
  if (demanding.length >= demandingCourseThreshold) {
    flags.push(`${demanding.length} courses with historically high failure rates: ${demanding.map((course) => course.code).join(", ")}.`);
  }
  const limited = courses.filter((course) => course.sampleSize < ACADEMIC_SIMULATION_POLICY.minimumCourseSampleSize);
  if (limited.length) {
    flags.push(`Limited historical data for ${limited.map((course) => course.code).join(", ")}; difficulty not assessed.`);
  }
  return flags;
}

function baselineView(baseline) {
  return { cgpa: baseline.cgpa, credits: baseline.credits };
}

export async function simulateForAdvisor(user, requestId, body = {}) {
  const request = await advisorRequest(user, requestId);
  if (!request) fail(404, "REQUEST_NOT_FOUND", "That academic improvement request was not found.");
  const [snapshot, baseline] = await Promise.all([
    buildSnapshot(request.student._id),
    currentGpaBaseline(request.student._id),
  ]);
  return {
    baseline: baselineView(baseline),
    targetCgpa: request.targetCgpa,
    scenarios: await calculateScenarios(snapshot.courseOptions, body, baseline, snapshot),
  };
}

// Student what-if: always computed from the caller's own official record and
// never persisted, so it cannot alter grades or anyone else's data.
export async function simulateForStudent(user, body = {}) {
  const [snapshot, baseline] = await Promise.all([buildSnapshot(user._id), currentGpaBaseline(user._id)]);
  return {
    baseline: baselineView(baseline),
    scenarios: await calculateScenarios(snapshot.courseOptions, body, baseline, snapshot),
  };
}

function contentVersion(plan) {
  return Math.max(plan.draft?.version ?? 0, plan.published?.content?.version ?? 0);
}

function versionSnapshot(plan, content, user, reason) {
  if (!content || plan.versions.some((version) => version.version === content.version)) return;
  plan.versions.push({
    version: content.version,
    changedBy: user._id,
    changeReason: reason,
    savedAt: new Date(),
    content,
  });
}

export async function getAdvisorRequestDetail(user, requestId) {
  const request = await advisorRequest(user, requestId);
  if (!request) fail(404, "REQUEST_NOT_FOUND", "That academic improvement request was not found.");
  const [academicSnapshot, plan] = await Promise.all([
    buildSnapshot(request.student._id),
    AcademicImprovementPlan.findOne({ request: request._id, advisor: user._id }).lean(),
  ]);
  const plannedCodes = [
    ...(plan?.draft?.scenarios ?? []).flatMap((scenario) => scenario.courses.map((course) => course.code)),
    ...(plan?.published?.content?.scenarios ?? []).flatMap((scenario) => scenario.courses.map((course) => course.code)),
  ];
  const workloadIndicators = await getCourseWorkloadIndicators([
    ...request.strugglingCourses.map((course) => course.code),
    ...plannedCodes,
  ]);
  const baseline = await currentGpaBaseline(request.student._id).catch(() => null);
  const mode = request.mode ?? "semester";
  const chosen = request.strugglingCourses.map((course) => course.code);
  const planning = baseline
    ? suggestions(await buildContext(academicSnapshot, baseline, [], mode, mode === "cumulative" ? chosen : null), request.targetCgpa)
    : null;

  return {
    request: {
      ...requestView(request),
      student: request.student,
      academicSnapshot: request.academicSnapshot,
    },
    academicSnapshot,
    overview: academicOverview(academicSnapshot),
    workloadIndicators,
    baseline: baseline ? baselineView(baseline) : null,
    planning,
    plan,
    gradePoints: ACADEMIC_SIMULATION_POLICY.gradePoints,
  };
}

export async function savePlanDraft(user, requestId, body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    fail(400, "INVALID_PLAN", "Enter an improvement plan.");
  }
  const request = await advisorRequest(user, requestId);
  if (!request) fail(404, "REQUEST_NOT_FOUND", "That academic improvement request was not found.");
  const plan = await AcademicImprovementPlan.findOne({ request: request._id, advisor: user._id });
  const changeReason = String(body.changeReason ?? "").trim();
  if (plan && changeReason.length < 5) {
    fail(400, "CHANGE_REASON_REQUIRED", "Explain the plan update in at least 5 characters.");
  }

  const baseline = await currentGpaBaseline(request.student._id);
  const scenarios = await calculateScenarios(request.academicSnapshot.courseOptions, body, baseline, await buildSnapshot(request.student._id));
  const selectedScenarioName = String(body.selectedScenarioName ?? "").trim();
  if (!scenarios.some((scenario) => scenario.name === selectedScenarioName)) {
    fail(400, "INVALID_SELECTED_SCENARIO", "Select one of the saved scenarios for your recommendation.");
  }
  const supportActions = normalizeSupportActions(body.supportActions);
  const known = new Set(request.academicSnapshot.courseOptions.map((course) => course.code));
  const attentionCourses = [...new Set(Array.isArray(body.attentionCourses) ? body.attentionCourses : [])]
    .filter((code) => typeof code === "string" && known.has(code))
    .slice(0, 20);
  const reviewDate = new Date(body.reviewDate);
  if (!body.reviewDate || Number.isNaN(reviewDate.getTime())) {
    fail(400, "INVALID_REVIEW_DATE", "Choose a review date for this plan.");
  }

  // The advisor works on the student's target, or proposes another one with a note when it is unrealistic
  const advisorNote = String(body.advisorNote ?? "").trim().slice(0, 1000);
  let planTarget = request.targetCgpa;
  if (body.targetCgpa !== undefined && body.targetCgpa !== null && body.targetCgpa !== "") {
    planTarget = Number(body.targetCgpa);
    if (!Number.isFinite(planTarget) || planTarget < 0.7 || planTarget > 5) fail(400, "INVALID_TARGET_CGPA", "Enter a target CGPA from 0.70 to 5.00.");
    if (Math.abs(planTarget - request.targetCgpa) > 1e-9 && advisorNote.length < 5) {
      fail(400, "NOTE_REQUIRED", "Add a short note explaining why you suggest a different target.");
    }
  }
  const nextVersion = (plan ? contentVersion(plan) : 0) + 1;
  const content = {
    version: nextVersion,
    targetCgpa: planTarget,
    requestedTargetCgpa: request.targetCgpa,
    mode: request.mode ?? "semester",
    advisorNote,
    baselineCgpa: baseline.cgpa,
    baselineGpaCredits: baseline.credits,
    policyId: ACADEMIC_SIMULATION_POLICY.id,
    scenarios,
    selectedScenarioName,
    attentionCourses,
    supportActions,
    reviewDate,
  };

  if (!plan) {
    await AcademicImprovementPlan.create({
      request: request._id,
      student: request.student._id,
      advisor: user._id,
      draft: content,
    });
    return getAdvisorRequestDetail(user, requestId);
  }

  versionSnapshot(plan, plan.draft, user, changeReason || "Revised improvement plan.");
  versionSnapshot(plan, plan.published?.content, user, changeReason || "Revised improvement plan.");
  plan.draft = content;
  await plan.save();
  return getAdvisorRequestDetail(user, requestId);
}

export async function publishImprovementPlan(user, requestId) {
  const request = await advisorRequest(user, requestId);
  if (!request) fail(404, "REQUEST_NOT_FOUND", "That academic improvement request was not found.");
  const plan = await AcademicImprovementPlan.findOne({ request: request._id, advisor: user._id });
  if (!plan?.draft) fail(409, "PLAN_DRAFT_REQUIRED", "Save an improvement plan draft before publishing it.");
  if (plan.published?.content.version === plan.draft.version) {
    fail(409, "PLAN_ALREADY_PUBLISHED", "Save a revised draft before publishing another version.");
  }

  const publishedAt = new Date();
  plan.published = { content: plan.draft, publishedAt };
  plan.studentReview = { status: "Pending", note: "", reviewedAt: null };
  await plan.save();
  await createNotification({
    recipient: request.student._id,
    title: "Your academic improvement plan is ready",
    message: "Your advisor published an academic improvement plan for you to review.",
    type: "academicImprovement",
    link: "/academic-improvement/plan",
  });
  return getAdvisorRequestDetail(user, requestId);
}

function progressForPlan(plan, user, attempts) {
  const published = plan.published;
  const publishedAt = published.publishedAt;
  const newAttempts = attempts.filter(
    (attempt) => attempt.createdAt && new Date(attempt.createdAt) > new Date(publishedAt)
  );
  const gradedAttempts = newAttempts.filter((attempt) => typeof attempt.gradePoints === "number");
  const content = published.content;
  const selected = content.scenarios.find((scenario) => scenario.name === content.selectedScenarioName);
  const courseProgress = (selected?.courses ?? []).map((course) => {
    const actual = gradedAttempts
      .filter((attempt) => attempt.courseCode.toUpperCase() === course.code.toUpperCase())
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
    return {
      code: course.code,
      name: course.name,
      targetGrade: course.targetGrade,
      actualGrade: actual?.grade ?? null,
      status: !actual
        ? "Awaiting results"
        : actual.gradePoints <= course.gradePoints
          ? "Target met"
          : "Below target",
    };
  });

  let cgpaProgress = { status: "Awaiting results", actualCgpa: null };
  if (gradedAttempts.length && typeof user.gpa === "number") {
    const difference = user.gpa - content.targetCgpa;
    cgpaProgress = {
      actualCgpa: user.gpa,
      status: difference <= 0
        ? "Target achieved"
        : difference <= ACADEMIC_SIMULATION_POLICY.closeTargetMargin
          ? "Close to target"
          : "Below target",
    };
  }

  return {
    resultsAvailable: gradedAttempts.length > 0,
    cgpa: cgpaProgress,
    courses: courseProgress,
    assumptions: "Scenario values are estimates, not guarantees. Actual CGPA uses the official student record.",
  };
}

// The map's steps: every advisor action (always present, only the tick is the student's) plus the student's own steps
function stepsFor(plan) {
  const saved = plan.steps ?? [];
  const done = new Map(saved.filter((s) => !s.own).map((s) => [s.text, s.done]));
  const advisor = (plan.published?.content?.supportActions ?? []).map((a) => ({ text: a.description.slice(0, 120), own: false, done: done.get(a.description.slice(0, 120)) ?? false, category: a.category }));
  return [...advisor, ...saved.filter((s) => s.own)];
}

export async function getMyPlanner(user) {
  const planner = await StudentPlanner.findOne({ student: user._id }).lean();
  return { entries: planner?.entries ?? [] };
}

export async function saveMyPlanner(user, body = {}) {
  const sent = Array.isArray(body.entries) ? body.entries : [];
  if (sent.length > 10) fail(400, "TOO_MANY_ENTRIES", "Your planner can hold up to 10 goals.");
  const entries = sent
    .map((e) => ({ goal: String(e?.goal ?? "").trim().slice(0, 200), target: String(e?.target ?? "").trim().slice(0, 60), done: Boolean(e?.done) }))
    .filter((e) => e.goal);
  const planner = await StudentPlanner.findOneAndUpdate({ student: user._id }, { entries }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
  return { entries: planner.entries };
}

export async function saveMySteps(user, planId, body = {}) {
  if (!mongoose.isValidObjectId(planId)) fail(404, "PLAN_NOT_FOUND", "That improvement plan was not found.");
  const plan = await AcademicImprovementPlan.findOne({ _id: planId, student: user._id });
  if (!plan?.published) fail(404, "PLAN_NOT_FOUND", "That improvement plan was not found.");
  const sent = Array.isArray(body.steps) ? body.steps : [];
  const own = sent.filter((s) => s?.own).map((s) => ({ text: String(s.text ?? "").trim().slice(0, 120), own: true, done: Boolean(s.done) })).filter((s) => s.text);
  if (own.length > 5) fail(400, "TOO_MANY_STEPS", "You can add up to 5 steps of your own.");
  const ticks = new Map(sent.filter((s) => !s?.own).map((s) => [String(s.text), Boolean(s.done)]));
  const advisor = stepsFor(plan).filter((s) => !s.own).map((s) => ({ text: s.text, own: false, done: ticks.get(s.text) ?? s.done }));
  plan.steps = [...advisor, ...own];
  await plan.save();
  return { steps: stepsFor(plan.toObject()) };
}

export async function listMyImprovementPlans(user) {
  const [plans, student, attempts] = await Promise.all([
    AcademicImprovementPlan.find({ student: user._id, "published.content": { $exists: true } })
      .sort({ "published.publishedAt": -1 })
      .populate("request", "targetCgpa concerns strugglingCourses submittedAt")
      .lean(),
    User.findById(user._id).select("gpa").lean(),
    AcademicRecord.find({ student: user._id, gradePoints: { $type: "number" } })
      .select("courseCode grade gradePoints createdAt")
      .lean(),
  ]);
  return plans.map((plan) => ({
    id: String(plan._id),
    steps: stepsFor(plan),
    publishedAt: plan.published.publishedAt,
    content: plan.published.content,
    studentReview: plan.studentReview,
    progress: progressForPlan(plan, student ?? {}, attempts),
    request: plan.request,
  }));
}

export async function reviewImprovementPlan(user, planId, body = {}) {
  if (!mongoose.isValidObjectId(planId)) fail(404, "PLAN_NOT_FOUND", "That improvement plan was not found.");
  const plan = await AcademicImprovementPlan.findOne({ _id: planId, student: user._id });
  if (!plan?.published) fail(404, "PLAN_NOT_FOUND", "That improvement plan was not found.");
  const decision = body.decision;
  if (!["Acknowledged", "Change requested"].includes(decision)) {
    fail(400, "INVALID_REVIEW", "Choose acknowledge or request changes.");
  }
  const note = String(body.note ?? "").trim();
  if (decision === "Change requested" && (note.length < 10 || note.length > 1000)) {
    fail(400, "REVIEW_NOTE_REQUIRED", "Explain the changes you need in 10 to 1000 characters.");
  }
  plan.studentReview = { status: decision, note, reviewedAt: new Date() };
  await plan.save();

  if (decision === "Change requested") {
    await createNotification({
      recipient: plan.advisor,
      title: "Academic improvement plan changes requested",
      message: `A student requested changes to academic improvement plan version ${plan.published.content.version}.`,
      type: "academicImprovement",
      link: `/academic-improvement/inbox/${plan.request}`,
    });
  }
  return { status: plan.studentReview.status, note: plan.studentReview.note, reviewedAt: plan.studentReview.reviewedAt };
}
