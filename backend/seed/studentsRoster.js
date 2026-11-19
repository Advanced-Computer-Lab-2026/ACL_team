/*
 * Test roster for scheduleDB_courses: advising and normal students across
 * every semester, built to exercise the rules in the Functional Requirements
 * sheet (advising reasons, probation boundary, credit-hour allowances,
 * bachelor-project eligibility, mandatory/failed/unattended courses,
 * makeups, exit exam, graduation plan, extra hours, advisor assignment).
 *
 * Failed / unattended codes must belong to the student's major and to a
 * semester before the current one; the seed script validates this.
 */

export const ADVISORS = [
  { key: "sara", fullName: "Sara Ahmed", email: "sara.ahmed@guc.edu.eg", inSystem: true },
  { key: "mohamed", fullName: "Mohamed Hassan", email: "mohamed.hassan@guc.edu.eg", inSystem: true },
  { key: "nadia", fullName: "Nadia Ali", email: "nadia.ali@guc.edu.eg", inSystem: true },
  { key: "karim", fullName: "Karim Adel", email: "karim.adel@guc.edu.eg", inSystem: true },
  { key: "dina", fullName: "Dina Samir", email: "dina.samir@guc.edu.eg", inSystem: true },
  // Not in the advising system yet: lets the Coordinator test "add advisor".
  { key: "rana", fullName: "Rana Ezzat", email: "rana.ezzat@guc.edu.eg", inSystem: false },
];

export const COORDINATOR = { fullName: "Project Coordinator", email: "coordinator@guc.edu.eg" };
export const ADMINISTRATOR = { fullName: "System Administrator", email: "admin@guc.edu.eg" };

// [id, name, major, semester, gpa, reason, advisor, extras, note]
// major null = undeclared. extras: failed, unattended, makeup, consec,
// inactive, wallet, reassignedFrom.
const ADVISING = [
  // ---- Semester 3
  ["64-20001", "Ahmed Nabil", "CS", 3, 3.45, "failedCourses", "sara", { failed: ["MATH 203", "PHYS 202", "ENGD 301"], wallet: 0 }],
  ["64-20002", "Mariam Fouad", "DMET", 3, 3.72, "probation", "mohamed", { failed: ["MATH 203"], consec: 0, wallet: 0 }],
  ["64-20003", "Omar Gamal", "CS", 3, 2.6, "unattendedCourses", "nadia", { unattended: ["SM 101", "DE 202"], wallet: 1500 }],
  ["64-20004", "Nour Sherif", null, 3, 3.1, "undeclaredMajor", "karim", { wallet: 0 }],
  ["64-20005", "Youssef Hamdy", "DMET", 3, 2.9, "transfer", "dina", { failed: ["CSEN 202"], wallet: 800 }],
  // ---- Semester 4
  ["64-20006", "Salma Reda", "CS", 4, 3.69, "failedCourses", "sara", { failed: ["MATH 301", "PHYSt 301", "ELCT 301", "CSEN 301"], wallet: 2500 }],
  ["64-20007", "Kareem Essam", "DMET", 4, 3.7, "probation", "mohamed", { failed: ["CSEN 301"], consec: 1, wallet: 0 }],
  ["64-20008", "Farah Wael", "CS", 4, 3.05, "unattendedCourses", "nadia", { unattended: ["CPS 402", "DE 303"], wallet: 500 }],
  ["64-20009", "Adam Lotfy", null, 4, 2.85, "undeclaredMajor", "karim", { wallet: 0 }],
  ["64-20010", "Laila Medhat", "CS", 4, 2.4, "transfer", "dina", { inactive: true, wallet: 0 }],
  // ---- Semester 5
  ["64-20011", "Hana Osama", "CS", 5, 3.85, "probation", "sara", { failed: ["MATH 401", "ELCT 401"], consec: 2, wallet: 0 }],
  ["64-20012", "Ziad Maher", "DMET", 5, 3.3, "failedCourses", "mohamed", { failed: ["MATH 401", "CSEN 403", "CSIS 402"], makeup: ["MATH 301"], wallet: 10000, reassignedFrom: "karim" }],
  ["64-20013", "Rawan Yasser", "CS", 5, 2.7, "unattendedCourses", "nadia", { unattended: ["CSEN 403"], wallet: 0 }],
  ["64-20014", "Tamer Ashraf", "DMET", 5, 3.95, "probation", "karim", { failed: ["MATH 301", "CSEN 301", "COMM 401"], consec: 3, wallet: 0 }],
  ["64-20015", "Jana Magdy", "CS", 5, 2.2, "transfer", "dina", { failed: ["CSEN 301", "MATH 301"], wallet: 4000 }],
  // ---- Semester 6
  ["64-20016", "Mostafa Ehab", "CS", 6, 3.4, "failedCourses", "sara", { failed: ["MATH 501", "CSEN 501", "CSEN 503"], wallet: 1200 }],
  ["64-20017", "Dalia Hossam", "DMET", 6, 3.78, "probation", "mohamed", { failed: ["MATH 501"], consec: 1, wallet: 0 }],
  ["64-20018", "Seif Tarek", "CS", 6, 2.95, "unattendedCourses", "nadia", { unattended: ["CSEN 605"], wallet: 0 }],
  ["64-20019", "Reem Anwar", "DMET", 6, 3.0, "transfer", null, { wallet: 300 }],
  // ---- Semester 7
  ["64-20020", "Hazem Selim", "CS", 7, 3.2, "failedCourses", "sara", { failed: ["CSEN 601", "CSEN 602", "CSEN 603"], wallet: 0 }],
  ["64-20021", "Yara Samy", "DMET", 7, 3.71, "probation", "mohamed", { consec: 0, wallet: 0 }],
  ["64-20022", "Bassem Raafat", "CS", 7, 2.6, "unattendedCourses", "nadia", { unattended: ["CSEN 604"], wallet: 2000 }],
  ["64-20023", "Habiba Salah", "DMET", 7, 2.8, "transfer", "karim", { failed: ["DMET 602"], wallet: 6000 }],
  ["64-20024", "Marwan Zaki", "CS", 7, 3.0, "failedCourses", "dina", { failed: ["RPW 401", "MATH 401", "CSEN 403"], wallet: 0 }],
  // ---- Semester 8 (the sheet lists no semester-8 courses; allowance is 24)
  ["64-20025", "Judy Kamal", "CS", 9, 2.9, "transfer", "sara", { wallet: 0 }],
  ["64-20026", "Ibrahim Nasser", "DMET", 9, 3.8, "probation", "mohamed", { failed: ["DMET 702"], consec: 2, wallet: 0 }],
  // ---- Semester 9
  ["64-20027", "Malak Sobhy", "CS", 9, 2.4, "failedCourses", "nadia", { failed: ["CSEN 703", "CSEN 702", "CSEN 704"], wallet: 0 }],
  ["64-20028", "Eyad Fares", "DMET", 9, 3.1, "unattendedCourses", "karim", { unattended: ["DMET 706"], inactive: true, wallet: 0 }],
  ["64-20029", "Nada Hatem", "CS", 9, 2.7, "transfer", "dina", { makeup: ["CSEN 701"], wallet: 20000 }],
  ["64-20030", "Fady Remon", "DMET", 9, 3.9, "probation", "sara", { consec: 1, wallet: 0 }],
  // ---- Semester 10
  ["64-20031", "Lina Waleed", "CS", 10, 3.75, "probation", "mohamed", { failed: ["CSEN 901"], consec: 1, wallet: 0 }],
  ["64-20032", "Karim Sayed", "DMET", 10, 2.5, "failedCourses", "dina", { failed: ["DMET 901", "DMET 902", "DMET 904"], wallet: 1000 }],
  ["64-20033", "Aya Mahran", "DMET", 10, 3.0, "unattendedCourses", "karim", { unattended: ["DMET 904"], wallet: 3000 }],
  ["64-20034", "Hamza Adly", "CS", 10, 3.3, "transfer", "sara", { failed: ["CSEN 901", "CSEN 903"], wallet: 0 }],
  ["64-20035", "Salah Mourad", "CS", 10, 2.8, "unattendedCourses", "nadia", { unattended: ["CSEN 903"], wallet: 0 }],
  // ---- Added for exit-exam / bachelor-eligibility cases
  // One remaining failed course each: exit-exam approved / rejected cases
  ["64-20036", "Tamer Okasha", "DMET", 10, 3.2, "transfer", "mohamed", { failed: ["DMET 901"], wallet: 0 }],
  ["64-20037", "Reham Fawzy", "CS", 10, 2.9, "transfer", "karim", { failed: ["CSEN 903"], wallet: 700 }],
  // Two failed courses from semesters 1-6 with English complete: still bachelor-eligible
  ["64-20038", "Osama Lashin", "CS", 9, 2.9, "transfer", "sara", { failed: ["MATH 401", "ELCT 401"], wallet: 0 }],
];

// [id, name, major, semester, gpa, extras]
const NORMAL = [
  // ---- Semester 1 (no transcript yet, so no GPA)
  ["64-30001", "Mariam Adel", "CS", 1, null],
  ["64-30002", "Omar Nagy", "CS", 1, null],
  ["64-30003", "Nour Hegazy", "CS", 1, null],
  ["64-30004", "Selim Abdo", "DMET", 1, null],
  ["64-30005", "Jomana Fekry", "DMET", 1, null],
  ["64-30006", "Karim Lashin", "DMET", 1, null, { inactive: true }],
  // ---- Semester 2
  ["64-30007", "Hana Zayed", "CS", 2, 2.2],
  ["64-30008", "Ziad Barakat", "CS", 2, 3.1],
  ["64-30009", "Rola Younis", "CS", 2, 1.4],
  ["64-30010", "Tarek Shawky", "DMET", 2, 2.7],
  ["64-30011", "Mona Ghoneim", "DMET", 2, 3.6],
  ["64-30012", "Adham Rizk", "DMET", 2, 1.9],
  // ---- Semester 3
  ["64-30013", "Yassin Moustafa", "CS", 3, 2.5],
  ["64-30014", "Lamar Hegab", "CS", 3, 3.3],
  ["64-30015", "Sherif Okasha", "DMET", 3, 2.0],
  ["64-30016", "Dina Latif", "DMET", 3, 2.9],
  // ---- Semester 4
  ["64-30017", "Ahmed Taha", "CS", 4, 2.3],
  ["64-30018", "Basma Helmy", "CS", 4, 3.75],
  ["64-30019", "Moaz Refaat", "DMET", 4, 2.6],
  ["64-30020", "Sama Elwan", "DMET", 4, 1.7],
  // ---- Semester 5
  ["64-30021", "Hesham Kassem", "CS", 5, 3.1],
  ["64-30022", "Nada Ismail", "CS", 5, 2.4],
  ["64-30023", "Ramy Sabry", "CS", 5, 3.4],
  ["64-30024", "Salma Azmy", "DMET", 5, 2.8],
  ["64-30025", "Amir Dessouky", "DMET", 5, 3.0],
  ["64-30026", "Noura Madkour", "DMET", 5, 2.2],
  // ---- Semester 6
  ["64-30027", "Walid Ragab", "CS", 6, 2.6],
  ["64-30028", "Heba Shokry", "CS", 6, 3.2],
  ["64-30029", "Mahmoud Eid", "DMET", 6, 2.9],
  ["64-30030", "Ola Bakry", "DMET", 6, 2.1],
  // ---- Semester 7
  ["64-30031", "Fares Abbas", "CS", 7, 2.7],
  ["64-30032", "Tala Kandil", "CS", 7, 3.0],
  ["64-30033", "Anas Ghazy", "DMET", 7, 2.5],
  // ---- Semester 9
  ["64-30034", "Mira Soliman", "CS", 9, 2.8],
  ["64-30035", "Zeina Hafez", "DMET", 9, 3.2],
  // ---- Semester 10
  ["64-30036", "Tarek Anis", "CS", 10, 2.6],
  ["64-30037", "Layla Mansour", "DMET", 10, 2.9],
];

export function ordinal(n) {
  const s = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
  return `${n}${s} semester`;
}

function emailFor(fullName) {
  const [first, ...rest] = fullName.trim().toLowerCase().split(/\s+/);
  return `${first}.${rest[rest.length - 1]}@student.guc.edu.eg`;
}

function base(id, fullName, major, semester, gpa, extras = {}) {
  return {
    studentId: id,
    fullName,
    email: emailFor(fullName),
    role: "student",
    faculty: "MET",
    major, // null = undeclared
    // Undeclared students only have common semester 1-4 courses.
    recordMajor: major ?? "CS",
    currentSemester: semester,
    studyGroup: ordinal(semester),
    gpa,
    academicStanding: gpa == null ? undefined : gpa >= 3.7 ? "Probation" : "Good Academic Standing",
    enrollmentStatus: extras.inactive ? "inactive" : "active",
    active: !extras.inactive,
    failed: extras.failed ?? [],
    unattended: extras.unattended ?? [],
    makeup: (extras.makeup ?? []).map((code) => ({ code })),
    consecutiveProbationSemesters: extras.consec ?? 0,
    walletBalance: extras.wallet ?? 0,
    reassignedFrom: extras.reassignedFrom ?? null,
    recordThroughSemester: semester,
    inProgress: "current",
  };
}

export function buildRoster() {
  const advising = ADVISING.map(([id, name, major, sem, gpa, reason, advisor, extras]) => ({
    ...base(id, name, major, sem, gpa, extras),
    studentType: "advising",
    advisingReason: reason,
    advisor,
    inAdvisingSystem: true,
  }));
  const normal = NORMAL.map(([id, name, major, sem, gpa, extras]) => ({
    ...base(id, name, major, sem, gpa, extras),
    studentType: "normal",
    advisingReason: undefined,
    advisor: null,
    inAdvisingSystem: false,
  }));
  return [...advising, ...normal];
}
