/*
 * Stakeholder identities retained from the existing evaluation database.
 * Passwords are not stored here. The writer hashes a caller-supplied
 * password with bcrypt, which is what login compares.
 */

export const ADVISORS = Object.freeze([
  { key: "sara", fullName: "Sara Ahmed", email: "sara.ahmed@guc.edu.eg" },
  { key: "mohamed", fullName: "Mohamed Hassan", email: "mohamed.hassan@guc.edu.eg" },
  { key: "nadia", fullName: "Nadia Ali", email: "nadia.ali@guc.edu.eg" },
  { key: "karim", fullName: "Karim Adel", email: "karim.adel@guc.edu.eg" },
  { key: "dina", fullName: "Dina Samir", email: "dina.samir@guc.edu.eg" },
]);

const ASSIGNMENT_DATE = "2026-09-01";

function ordinal(semester) {
  const suffix = semester % 10 === 1 && semester !== 11
    ? "st"
    : semester % 10 === 2 && semester !== 12
      ? "nd"
      : semester % 10 === 3 && semester !== 13
        ? "rd"
        : "th";

  return `${semester}${suffix} semester`;
}

function studentEmail(fullName) {
  const [first, ...rest] = fullName.trim().toLowerCase().split(/\s+/);
  const last = rest[rest.length - 1] ?? "";

  return `${[first, last].filter(Boolean).join(".")}@student.guc.edu.eg`;
}

function advisingStudent(profile) {
  return {
    ...profile,
    role: "student",
    studentType: profile.studentType ?? "advising",
    faculty: "MET",
    email: studentEmail(profile.fullName),
    studyGroup: ordinal(profile.currentSemester),
    active: profile.enrollmentStatus === "active",
    inAdvisingSystem: profile.studentType !== "normal",
    recordThroughSemester: profile.recordThroughSemester ?? profile.currentSemester,
    inProgress: profile.inProgress ?? "current",
    failed: profile.failed ?? [],
    unattended: profile.unattended ?? [],
    makeup: profile.makeup ?? [],
    consecutiveProbationSemesters: profile.consecutiveProbationSemesters ?? 0,
  };
}

function normalStudent(profile) {
  return advisingStudent({
    ...profile,
    studentType: "normal",
    advisingReason: undefined,
    advisor: null,
    inAdvisingSystem: false,
    academicStanding: profile.gpa == null ? undefined : "Good Academic Standing",
  });
}

const ADVISING = [
  advisingStudent({
    studentId: "64-12345",
    fullName: "Ahmed Ali",
    major: "CS",
    currentSemester: 3,
    gpa: 3.2,
    academicStanding: "Good Academic Standing",
    enrollmentStatus: "active",
    advisingReason: "failedCourses",
    advisor: "sara",
    failed: ["ENGD 301", "ELCT 201", "DE 202"],
  }),
  advisingStudent({
    studentId: "64-12346",
    fullName: "Mariam Hassan",
    major: "DMET",
    currentSemester: 3,
    gpa: 3.5,
    academicStanding: "Good Academic Standing",
    enrollmentStatus: "active",
    advisingReason: "failedCourses",
    advisor: "mohamed",
    failed: ["CHEMp 102", "CHEMt 102", "EDPT 201"],
  }),
  advisingStudent({
    studentId: "64-12347",
    fullName: "Omar Mohamed",
    major: "CS",
    currentSemester: 4,
    gpa: 2.8,
    academicStanding: "Good Academic Standing",
    enrollmentStatus: "active",
    advisingReason: "unattendedCourses",
    advisor: "nadia",
    unattended: ["PHYSp 301"],
  }),
  advisingStudent({
    studentId: "64-12348",
    fullName: "Nour Ibrahim",
    major: "DMET",
    currentSemester: 4,
    gpa: 3.75,
    academicStanding: "Probation",
    enrollmentStatus: "active",
    advisingReason: "probation",
    advisor: "karim",
    failed: ["EDPT 201", "PHYSt 301"],
  }),
  advisingStudent({
    studentId: "64-12349",
    fullName: "Youssef Samir",
    major: "CS",
    currentSemester: 5,
    gpa: 2.5,
    academicStanding: "Good Academic Standing",
    enrollmentStatus: "active",
    advisingReason: "transfer",
    advisor: "dina",
    failed: ["CHEMt 102"],
    representedBySchedule: "current",
  }),
  advisingStudent({
    studentId: "64-12350",
    fullName: "Salma Adel",
    major: "DMET",
    currentSemester: 5,
    gpa: 3.9,
    academicStanding: "Probation",
    enrollmentStatus: "active",
    advisingReason: "probation",
    advisor: "sara",
    failed: ["MATH 401", "ELCT 401"],
    inProgress: ["MATH 501", "DMET 501", "CSEN 503", "CSEN 605", "DMET 502"],
    representedBySchedule: ["MATH 501", "DMET 501", "CSEN 503", "CSEN 605", "DMET 502"],
  }),
  advisingStudent({
    studentId: "64-12351",
    fullName: "Kareem Mostafa",
    major: "CS",
    currentSemester: 6,
    gpa: 2.95,
    academicStanding: "Good Academic Standing",
    enrollmentStatus: "active",
    advisingReason: "failedCourses",
    advisor: "mohamed",
    failed: ["MATH 401", "ELCT 401", "CSEN 403"],
  }),
  advisingStudent({
    studentId: "64-12352",
    fullName: "Farah Tarek",
    major: "DMET",
    currentSemester: 6,
    gpa: 3.1,
    academicStanding: "Good Academic Standing",
    enrollmentStatus: "inactive",
    advisingReason: "unattendedCourses",
    advisor: "nadia",
    unattended: ["MATH 501", "CSEN 605"],
    recordThroughSemester: 5,
    inProgress: [],
  }),
  advisingStudent({
    studentId: "64-12353",
    fullName: "Adam Hany",
    major: "CS",
    currentSemester: 9,
    gpa: 2.7,
    academicStanding: "Good Academic Standing",
    enrollmentStatus: "active",
    advisingReason: "transfer",
    advisor: null,
    failed: ["CSEN 704"],
    inProgress: ["DMET 901", "CSEN 901", "CSEN 903"],
    makeup: [{ code: "DE 101" }],
  }),
  advisingStudent({
    studentId: "64-12354",
    fullName: "Laila Amr",
    major: "DMET",
    currentSemester: 7,
    gpa: 3.8,
    academicStanding: "Probation",
    enrollmentStatus: "active",
    advisingReason: "probation",
    advisor: "karim",
    failed: ["DMET 602", "DE 404"],
    inProgress: ["CSEN 701", "DMET 703", "DMET 704", "DMET 706"],
    consecutiveProbationSemesters: 1,
  }),
];

const NORMAL = [
  normalStudent({
    studentId: "64-11111",
    fullName: "Mariam Ahmed",
    major: "CS",
    currentSemester: 1,
    gpa: null,
    enrollmentStatus: "active",
  }),
  normalStudent({
    studentId: "64-12355",
    fullName: "Hana Khaled",
    major: "CS",
    currentSemester: 5,
    gpa: 1.85,
    enrollmentStatus: "active",
  }),
  normalStudent({
    studentId: "64-12356",
    fullName: "Ziad Fathy",
    major: "CS",
    currentSemester: 5,
    gpa: 2.3,
    enrollmentStatus: "active",
    recordThroughSemester: 4,
    inProgress: [],
  }),
  normalStudent({
    studentId: "64-12357",
    fullName: "Omar Farouk",
    major: "CS",
    currentSemester: 5,
    gpa: 3.1,
    enrollmentStatus: "active",
  }),
  normalStudent({
    studentId: "64-12358",
    fullName: "Laila Hassan",
    major: "CS",
    currentSemester: 5,
    gpa: 3.4,
    enrollmentStatus: "active",
  }),
  normalStudent({
    studentId: "64-12359",
    fullName: "Yassin Ali",
    major: "CS",
    currentSemester: 5,
    gpa: 2.9,
    enrollmentStatus: "active",
  }),
  normalStudent({
    studentId: "64-12360",
    fullName: "Mariam Nour",
    major: "CS",
    currentSemester: 5,
    gpa: 3.6,
    enrollmentStatus: "active",
    recordThroughSemester: 4,
    inProgress: [],
  }),
  normalStudent({
    studentId: "64-12361",
    fullName: "Kareem Zaki",
    major: "CS",
    currentSemester: 5,
    gpa: 2.7,
    enrollmentStatus: "active",
  }),
  normalStudent({
    studentId: "64-12362",
    fullName: "Selim Darwish",
    major: "DMET",
    currentSemester: 5,
    gpa: 2.4,
    enrollmentStatus: "active",
  }),
  normalStudent({
    studentId: "64-12363",
    fullName: "Hania Fathy",
    major: "DMET",
    currentSemester: 5,
    gpa: 2.1,
    enrollmentStatus: "active",
  }),
  normalStudent({
    studentId: "64-12364",
    fullName: "Ramy Nader",
    major: "CS",
    currentSemester: 5,
    gpa: 3.0,
    enrollmentStatus: "active",
  }),
];

function staffUser(person, role) {
  return {
    ...person,
    role,
    active: true,
    inAdvisingSystem: role === "advisor",
    faculty: "MET",
  };
}

export function buildStakeholders() {
  const advisors = ADVISORS.map((advisor) => staffUser(advisor, "advisor"));
  const coordinator = staffUser(
    { key: "coordinator", fullName: "Project Coordinator", email: "coordinator@guc.edu.eg" },
    "coordinator"
  );
  const administrator = staffUser(
    { key: "administrator", fullName: "System Administrator", email: "admin@guc.edu.eg" },
    "administrator"
  );
  const students = [...ADVISING, ...NORMAL].map((student) => {
    const advisor = student.advisor == null ? null : ADVISORS.find((person) => person.key === student.advisor);

    return {
      ...student,
      assignedAdvisorEmail: advisor?.email ?? null,
      advisorHistory: advisor
        ? [{
            advisorEmail: advisor.email,
            assignedByEmail: coordinator.email,
            assignedAt: ASSIGNMENT_DATE,
            open: true,
          }]
        : [],
    };
  });

  return {
    users: [...students, ...advisors, coordinator, administrator],
    students,
    advisors,
    coordinator,
    administrator,
  };
}
