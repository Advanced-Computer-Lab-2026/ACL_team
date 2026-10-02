import mongoose from "mongoose";
import User from "../models/User.js";
import { notifyUser } from "./notificationService.js";
import { sendAdvisorSystemEmail } from "./emailService.js";

export class AdvisingError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function validateGucEmail(email) {
  return /^[a-zA-Z0-9._%+-]+@guc\.edu\.eg$/i.test(email);
}

/*
============================================================
REQUIREMENT 11
Coordinator adds an advisor using GUC email.
============================================================
*/
export async function addAdvisorByEmail(email) {
  const normalizedEmail = normalizeEmail(email);

  if (!validateGucEmail(normalizedEmail)) {
    throw new AdvisingError(
      400,
      "INVALID_GUC_EMAIL",
      "Please provide a valid GUC email address."
    );
  }

  const advisor = await User.findOne({
    email: normalizedEmail,
    role: "advisor",
  });

  if (!advisor) {
    throw new AdvisingError(
      404,
      "ADVISOR_NOT_FOUND",
      "No advisor account was found with this GUC email."
    );
  }

  if (!advisor.active) {
    throw new AdvisingError(
      400,
      "ADVISOR_ACCOUNT_INACTIVE",
      "This advisor account is inactive."
    );
  }

  if (advisor.inAdvisingSystem) {
    throw new AdvisingError(
      409,
      "ADVISOR_ALREADY_ADDED",
      "This advisor is already part of the advising system."
    );
  }

  /*
   * Do not create another advisor account.
   * The existing User account is used.
   */
  advisor.inAdvisingSystem = true;

  await advisor.save();

  /*
   * In-app notification.
   */
  await notifyUser(advisor._id, {
    title: "Added to Advising System",
    message:
      "You have been added to the University Advising System as an advisor.",
    type: "advising",
    link: "/advising",
  });

  /*
   * Email goes to the advisor's GUC email.
   *
   * advisor.email = something@guc.edu.eg
   */
  try {
    await sendAdvisorSystemEmail({
      advisorEmail: advisor.email,
      advisorName: advisor.fullName,
      action: "added",
    });
  } catch (error) {
    /*
     * Email failure should not undo the database action.
     */
    console.error(
      "Failed to send advisor-added email:",
      error.message
    );
  }

  return {
    advisor: {
      id: advisor._id,
      fullName: advisor.fullName,
      email: advisor.email,
      inAdvisingSystem: advisor.inAdvisingSystem,
    },
  };
}

/*
============================================================
REQUIREMENT 12
Coordinator removes an advisor using GUC email.
============================================================
*/
export async function removeAdvisorByEmail(email) {
  const normalizedEmail = normalizeEmail(email);

  if (!validateGucEmail(normalizedEmail)) {
    throw new AdvisingError(
      400,
      "INVALID_GUC_EMAIL",
      "Please provide a valid GUC email address."
    );
  }

  const advisor = await User.findOne({
    email: normalizedEmail,
    role: "advisor",
  });

  if (!advisor) {
    throw new AdvisingError(
      404,
      "ADVISOR_NOT_FOUND",
      "No advisor account was found with this GUC email."
    );
  }

  if (!advisor.inAdvisingSystem) {
    throw new AdvisingError(
      409,
      "ADVISOR_NOT_IN_SYSTEM",
      "This advisor is not currently part of the advising system."
    );
  }

  /*
   * IMPORTANT:
   *
   * We do NOT delete the advisor User.
   *
   * We only remove them from the current advising system.
   */
  advisor.inAdvisingSystem = false;

  await advisor.save();

  /*
   * We deliberately do NOT delete:
   *
   * - advisorHistory
   * - student records
   * - schedule records
   * - previous advising actions
   *
   * The advisor User remains in MongoDB.
   */

  await notifyUser(advisor._id, {
    title: "Removed from Advising System",
    message:
      "You have been removed from the University Advising System. Your previous advising history remains preserved.",
    type: "advising",
    link: "/advising",
  });

  /*
   * Email goes to the advisor's GUC email.
   */
  try {
    await sendAdvisorSystemEmail({
      advisorEmail: advisor.email,
      advisorName: advisor.fullName,
      action: "removed",
    });
  } catch (error) {
    console.error(
      "Failed to send advisor-removed email:",
      error.message
    );
  }

  return {
    advisor: {
      id: advisor._id,
      fullName: advisor.fullName,
      email: advisor.email,
      inAdvisingSystem: advisor.inAdvisingSystem,
    },
  };
}

/*
============================================================
REQUIREMENT 14
Coordinator assigns/reassigns an advisor to an advising student.
============================================================
*/
export async function assignAdvisorToStudent({
  studentId,
  advisorEmail,
  assignedBy,
}) {
  const normalizedEmail = normalizeEmail(advisorEmail);

  if (!mongoose.isValidObjectId(studentId)) {
    throw new AdvisingError(
      400,
      "INVALID_STUDENT_ID",
      "Invalid student ID."
    );
  }

  if (!validateGucEmail(normalizedEmail)) {
    throw new AdvisingError(
      400,
      "INVALID_GUC_EMAIL",
      "Please provide a valid GUC email address."
    );
  }

  if (!assignedBy || !mongoose.isValidObjectId(assignedBy)) {
    throw new AdvisingError(
      401,
      "ASSIGNER_NOT_FOUND",
      "The coordinator could not be identified."
    );
  }

  const [student, advisor] = await Promise.all([
    User.findOne({
      _id: studentId,
      role: "student",
      studentType: "advising",
    }),

    User.findOne({
      email: normalizedEmail,
      role: "advisor",
      active: true,
      inAdvisingSystem: true,
    }),
  ]);

  if (!student) {
    throw new AdvisingError(
      404,
      "ADVISING_STUDENT_NOT_FOUND",
      "Advising student was not found."
    );
  }

  if (!advisor) {
    throw new AdvisingError(
      404,
      "AVAILABLE_ADVISOR_NOT_FOUND",
      "No active advisor in the advising system was found with this email."
    );
  }

  /*
   * If the student already has this advisor,
   * don't create a duplicate history entry.
   */
  if (
    student.assignedAdvisor &&
    student.assignedAdvisor.toString() === advisor._id.toString()
  ) {
    return {
      student: {
        id: student._id,
        studentId: student.studentId,
        fullName: student.fullName,
      },

      advisor: {
        id: advisor._id,
        fullName: advisor.fullName,
        email: advisor.email,
      },

      reassigned: false,

      message: "This advisor is already assigned to the student.",
    };
  }

  const now = new Date();

  /*
   * Close the currently active advisor history record.
   */
  if (student.advisorHistory?.length) {
    for (let i = student.advisorHistory.length - 1; i >= 0; i--) {
      const historyEntry = student.advisorHistory[i];

      if (!historyEntry.unassignedAt) {
        historyEntry.unassignedAt = now;
        break;
      }
    }
  }

  /*
   * Add the new advisor assignment to history.
   */
  student.advisorHistory.push({
    advisor: advisor._id,
    assignedBy,
    assignedAt: now,
  });

  /*
   * Update only the current advisor.
   */
  student.assignedAdvisor = advisor._id;

  await student.save();

  /*
   * IMPORTANT:
   *
   * We do NOT modify StudentSchedule.
   *
   * The schedule belongs to the student, not the advisor.
   *
   * Therefore reassignment does not delete/change:
   *
   * - student's schedule
   * - scheduling preferences
   * - requests
   * - plans
   * - previous advisor history
   */

  await notifyUser(advisor._id, {
    title: "New Advising Student Assigned",
    message: `${student.fullName} has been assigned to you as an advising student.`,
    type: "advising",
    link: "/advising",
  });

  return {
    student: {
      id: student._id,
      studentId: student.studentId,
      fullName: student.fullName,
    },

    advisor: {
      id: advisor._id,
      fullName: advisor.fullName,
      email: advisor.email,
    },

    reassigned: true,

    preserved: {
      schedule: true,
      requests: true,
      plans: true,
      advisorHistory: true,
    },
  };
}

/*
============================================================
REQUIREMENT 15
Advising student views their assigned advisor.
============================================================
*/
export async function getMyAdvisor(userId) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    throw new AdvisingError(
      401,
      "UNAUTHENTICATED",
      "You need to be signed in."
    );
  }

  const student = await User.findOne({
    _id: userId,
    role: "student",
    studentType: "advising",
  })
    .select("fullName email studentId assignedAdvisor")
    .populate("assignedAdvisor", "fullName email");

  if (!student) {
    throw new AdvisingError(
      404,
      "ADVISING_STUDENT_NOT_FOUND",
      "Advising student was not found."
    );
  }

  if (!student.assignedAdvisor) {
    return {
      assigned: false,
      advisor: null,
    };
  }

  return {
    assigned: true,

    advisor: {
      id: student.assignedAdvisor._id,
      fullName: student.assignedAdvisor.fullName,
      email: student.assignedAdvisor.email,
    },
  };
}

/*
============================================================
Coordinator: list advisors currently in advising system.
============================================================
*/
export async function listAdvisingAdvisors() {
  const advisors = await User.find({
    role: "advisor",
    inAdvisingSystem: true,
  })
    .select("fullName email active inAdvisingSystem")
    .sort({ fullName: 1 })
    .lean();

  return advisors;
}

/*
============================================================
Coordinator: list advising students.
============================================================
*/
export async function listAdvisingStudents() {
  const students = await User.find({
    role: "student",
    studentType: "advising",
  })
    .select(
      "fullName email studentId faculty major currentSemester advisingReason assignedAdvisor advisorHistory"
    )
    .populate("assignedAdvisor", "fullName email")
    .populate("advisorHistory.advisor", "fullName email")
    .populate("advisorHistory.assignedBy", "fullName email")
    .sort({ fullName: 1 })
    .lean();

  return students;
}
/*
============================================================

/*
============================================================
REQUIREMENT 50, 51, 52
Advisor views/searches/filters advising students.
============================================================
*/
async function calculateWorkflow(student, schedule) {
  if (schedule) {
    return {
      workflowStatus: schedule.status,
      blockingStep: schedule.blockingStep || null,
      lastUpdateTime: schedule.updatedAt || null,
    };
  }
  if (student.studentType === "advising") {
    return {
      workflowStatus: "Not Started",
      blockingStep: null,
      lastUpdateTime: null,
    };
  }
  return {
    workflowStatus: "Not Assigned",
    blockingStep: null,
    lastUpdateTime: null,
  };
}

export async function searchAndFilterAdvisingStudents({
  query, filters, currentAdvisorId
}) {
  const filterQuery = { role: "student", studentType: "advising" };
  if (query) {
    const q = query.trim();
    filterQuery.$or = [
      { studentId: { $regex: q, options: "i" } },
      { fullName: { $regex: q, options: "i" } },
      { email: { $regex: q, options: "i" } },
    ];
  }
  if (filters) {
    if (filters.advisorId) {
      const aid = filters.advisorId === "me" ? currentAdvisorId : filters.advisorId;
      filterQuery.assignedAdvisor = aid;
    }
    if (filters.major) filterQuery.major = filters.major;
    if (filters.advisingReason) filterQuery.advisingReason = filters.advisingReason;
    if (filters.scheduleStatus) filterQuery.scheduleStatus = filters.scheduleStatus;
    if (filters.pendingRequestType) filterQuery.pendingRequestType = filters.pendingRequestType;
  }
  const students = await User.find(filterQuery)
    .select("fullName email studentId faculty major currentSemester advisingReason assignedAdvisor workflowStatus blockingStep lastUpdateTime")
    .populate("assignedAdvisor", "fullName email")
    .sort({ fullName: 1 })
    .lean();
  
  const currentTerm = await AcademicTerm.findOne({ 
    termStart: { $lte: new Date() }, 
    termEnd: { $gte: new Date() }
  }).sort({ termStart: -1 }).select("_id").lean();
  
  if (currentTerm) {
    const schedules = await StudentSchedule.find({ 
      student: { $in: students.map(s => s._id) }, 
      term: currentTerm._id 
    }).lean();
    const scheduleMap = new Map(schedules.map(s => [String(s.student), s]));
    
    students.forEach(s => {
      const workflow = calculateWorkflow(s, scheduleMap.get(String(s._id)));
      Object.assign(s, workflow);
    });
  }
  return students;
}

/*
============================================================
REQUIREMENT 54, 61
Academic History: Completed, Current, Remaining, and Mandatory Candidates.
============================================================
*/
export async function getStudentTranscriptByYear(studentId, year) {
  if (!mongoose.isValidObjectId(studentId)) throw new AdvisingError(400, "INVALID_STUDENT_ID", "Invalid student ID.");
  const records = await AcademicRecord.find({ student: studentId, academicYear: year })
    .populate("course", "code name creditHours").lean();
  if (!records.length) throw new AdvisingError(404, "NO_RECORDS_FOUND", `No records found for the academic year ${year}.`);
  const seasons = ["Winter", "Spring", "Summer", "First Makeup", "Second Makeup"];
  const transcript = {};
  seasons.forEach(s => {
    transcript[s] = records.filter(r => r.season === s).map(r => ({
      code: r.course?.code || r.courseCode, name: r.course?.name || "Unknown",
      grade: r.grade, status: r.status, creditHours: r.creditHours
    }));
  });
  return { year, studentId, records: transcript };
}
export async function getStudentYears(studentId) {
  if (!mongoose.isValidObjectId(studentId)) {
    throw new AdvisingError(400, "INVALID_STUDENT_ID", "Invalid student ID provided.");
  }
  const records = await AcademicRecord.find({ student: studentId })
    .distinct("academicYear");

  return { years: records.sort().reverse() };
}

export async function getStudentAcademicHistory(studentId) {
  if (!mongoose.isValidObjectId(studentId)) {
    throw new AdvisingError(400, "INVALID_STUDENT_ID", "Invalid student ID provided.");
  }
  const student = await User.findOne({ _id: studentId, role: "student" })
    .select("fullName major currentSemester assignedAdvisor studentId gpa")
    .populate("assignedAdvisor", "fullName email");
  if (!student) throw new AdvisingError(404, "STUDENT_NOT_FOUND", "Student not found.");

  // 1. Completed Courses
  const completedRecords = await AcademicRecord.find({ student: studentId, status: "passed" })
    .populate("course", "code name creditHours").lean();
  const completedCourses = completedRecords.map(r => ({
    code: r.course?.code || r.courseCode, name: r.course?.name || "Unknown",
    grade: r.grade, creditHours: r.creditHours, season: r.season, year: r.academicYear
  }));

  // Compute completed hours
  const completedHours = completedCourses.reduce((sum, r) => sum + (r.creditHours || 0), 0);

  // 2. Current Courses
  const currentRecords = await AcademicRecord.find({ student: studentId, status: { $nin: ["passed", "failed"] } })
    .populate("course", "code name creditHours").lean();
  const currentCourses = currentRecords.map(r => ({
    code: r.course?.code || r.courseCode, name: r.course?.name || "Unknown",
    creditHours: r.creditHours, season: r.season
  }));

  // 3. Remaining & Mandatory (Req 61)
  const allMajorCourses = await Course.find({
    $or: [
      { major: student.major },
      { major: "both" }
    ]
  }).lean();

  const completedCourseCodes = new Set(completedCourses.map(c => c.code));
  const remaining = [];
  const mandatoryCandidates = [];

  // Approved removals stub (Requirement 61)
  const approvedRemovals = await getApprovedRemovals(studentId);

  for (const course of allMajorCourses) {
    if (completedCourseCodes.has(course.code)) continue;
    if (approvedRemovals.includes(course.code)) continue;

    // It is a remaining course
    remaining.push({
      code: course.code, name: course.name, creditHours: course.creditHours,
      prerequisites: course.prerequisites, offeringSeason: course.offeringSeason
    });

    // Check if it's mandatory (Failed OR Unattended)
    let isMandatory = false;
    let reason = "";

    // Case A: Failed (and never passed later)
    const failure = await AcademicRecord.findOne({ student: studentId, course: course._id, status: "failed" });
    if (failure) {
      isMandatory = true;
      reason = "Failed attempt";
    } else {
      // Case B: Unattended
      // Requirement: Required curriculum course, recommended semester < current, never attempted (no records)
      const hasAnyRecord = await AcademicRecord.findOne({ student: studentId, course: course._id });
      const isCore = course.courseType === "core";
      const isEnglishOrGerman = course.code.startsWith("AS") || course.code.startsWith("SM") ||
                                course.code.startsWith("CPS") || course.code.startsWith("RPW") ||
                                course.code.startsWith("DE");

      if ((isCore || isEnglishOrGerman) &&
          course.recommendedSemester < student.currentSemester &&
          !hasAnyRecord) {
        isMandatory = true;
        reason = "Unattended core course";
      }
    }

    if (isMandatory) {
      mandatoryCandidates.push({ code: course.code, name: course.name, reason: reason });
    }
  }

  return {
    student: {
      fullName: student.fullName,
      studentId: student.studentId,
      major: student.major,
      currentSemester: student.currentSemester,
      gpa: student.gpa,
      assignedAdvisor: student.assignedAdvisor ? {
        fullName: student.assignedAdvisor.fullName,
        email: student.assignedAdvisor.email
      } : null,
    },
    completedHours,
    completed: completedCourses, current: currentCourses, remaining: remaining,
    mandatoryCandidates: mandatoryCandidates
  };
}

async function getApprovedRemovals(studentId) {
  // Stub: removes nothing for now as per requirements
  return [];
}
