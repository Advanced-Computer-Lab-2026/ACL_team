/*
 * Issues that block a faithful reading of the application, but that this
 * seed must not paper over by changing feature behaviour.
 */

export const INTEGRATION_ISSUES = Object.freeze([
  {
    id: "I8",
    status: "open",
    title: "The offering controller has no Instructor model",
    module: "backend/controllers/courseOfferingController.js",
    detail:
      "INSTRUCTOR_MODEL_NAMES lists Instructor, and the model import is commented out. Offerings store instructor names as strings. These fixtures do the same.",
  },
  {
    id: "I13",
    status: "preserved",
    title: "Offerings cannot be created after a term has started",
    module: "backend/controllers/courseOfferingController.js",
    detail:
      "checkTermNotStarted still rejects creation once termStart has passed. Winter 2026/2027 started on 20 September 2026, so the current-term offerings are records of data created before the term started. The seed does not call the creation route and does not weaken the check.",
  },
  {
    id: "I14",
    status: "pre-existing",
    title: "Extra-hours season test expects the wrong recommended semester",
    test: "extra-hours requests reject courses not offered in the current season",
    module: "backend/services/advisingService.js",
    functions: ["semesterForMajor", "getStudentAcademicHistory"],
    confirmedOn: "4c8f3790f85087f5cd952db7ad028fd03674486a",
    detail:
      "On a clean origin/main checkout the assertion fails with actual 4 and expected 2. semesterForMajor returns the curriculum semester, and the test helper stores that same semester. The test and the service were left unchanged. origin/main moved to cc5505c with notification calls only; the assertion was not part of that diff.",
  },
  {
    id: "I15",
    status: "resolved",
    title: "Even-semester completed courses were dated in the open Winter",
    module: "backend/seed/unified/fixtures/records.js",
    detail:
      "Omar, Nour, Kareem and Farah keep their semester numbers. Completed odd-semester rows now sit in Winter 2025/2026. They missed Spring 2025/2026 and are not enrolled in the open Winter. Spring 2026/2027 is the resume term. GPA and standing are unchanged.",
  },
  {
    id: "I16",
    status: "resolved",
    title: "A cohort clash cannot be stored on a published offering",
    module: "backend/controllers/courseOfferingController.js",
    detail:
      "A CSEN 503 tutorial whose lecture group matches Salma's DMET 502 lecture fails publication. A tutorial with a different section number can share that clock time and still publish, because sharedStudentsReason does not treat it as the same students. That publication-safe tutorial is stored. Slot-change approval uses the same student rule, so it would also allow the time overlap. Draft assignment uses raw time overlap and would reject it.",
  },
  {
    id: "I17",
    status: "open",
    title: "Slot.reserveSeat creates an overflow twin when the last seat is taken",
    module: "backend/models/Slot.js",
    detail:
      "reserveSeat calls createOverflowGroup once assignedCount reaches maxCapacity. The twin has the same time and a free seat, so the slot does not stay uniquely full. Normal assignment and advising slot assignment increment assignedCount directly and do not create a twin. The canonical fixtures use those paths. A full-slot demonstration belongs in an isolated workflow and must not shrink a template slot.",
  },
  {
    id: "I18",
    status: "resolved",
    title: "Draft eligibility excludes courses already marked in progress",
    module: "backend/services/draftScheduleService.js",
    detail:
      "addCourse refuses a course that already has an in-progress transcript row. Youssef's six courses and Salma's five courses are therefore not stored as in-progress rows. The draft is their current enrollment. GPA, failures and semester numbers are unchanged. Nour's 34-hour draft cannot be saved: her semester-4 courses are in progress, and adding eligible hours past the 26-hour probation allowance is rejected. She has no canonical schedule.",
  },
  {
    id: "I19",
    status: "noted",
    title: "origin/main notifications are not merged into this branch",
    module: "backend/services/notificationService.js",
    detail:
      "cc5505c adds notification calls after assignment, swaps, slot changes, exit exams and graduation plans. It does not change schedule validation, occupancy, mandatory selection or extra-hours rules. The uncommitted seed was left on 4c8f379 so that merge would not be applied on top of local work.",
  },
  {
    id: "I20",
    status: "open",
    title: "markReady does not see a missing mandatory course",
    module: "backend/services/advisingWorkflowService.js",
    detail:
      "validateDraft reports MISSING_MANDATORY when CHEMt 102 is offered and not selected. markReady uses findIssues, which checks courses, offerings, components and clashes only. Youssef's draft therefore stays Draft in the fixture. The workflow transition was observed and then the status was put back, because changing markReady is outside this seed.",
  },
  {
    id: "I21",
    status: "pre-existing",
    title: "Two draft-schedule tests already fail on main",
    test: "Req 73 hours above the allowance; Req 60 bachelor-project course limit",
    module: "backend/tests/draftSchedule.test.js",
    confirmedOn: "4c8f3790f85087f5cd952db7ad028fd03674486a",
    detail:
      "On a clean checkout, Req 73 gets remainingHours 2 where the test expects 4, and Req 60 gets 409 for CSEN 902 where the test expects 200. The tests and the draft service were left unchanged.",
  },
  {
    id: "I22",
    status: "repaired-for-parse",
    title: "origin/main notificationService.js does not parse",
    module: "backend/services/notificationService.js",
    confirmedOn: "cc5505c3bed20a60604fc5783dc06f189c0ac05d",
    detail:
      "The merge of Notifications into main left notifyMany unclosed and declared it twice, and dropped the User import and notifyRole. The file is restored to the previous helpers plus notifyOnce, notifyStudent, and notifyRole from 069a4d5. Production notification behaviour of createNotification, notifyUser, notifyMany, and createNotifications is unchanged. The merge itself is not committed.",
  },
  {
    id: "I23",
    status: "pre-existing",
    title: "Four extra-hours allowance tests already fail on main",
    test: "extraHoursActivation.test.js and extraHoursProcessingGate.test.js",
    module: "backend/services/advisingWorkflowService.js",
    confirmedOn: "4c8f3790f85087f5cd952db7ad028fd03674486a",
    detail:
      "On a clean checkout, the second paid request does not return EXTRA_ALLOWANCE_EXCEEDED, two processing-gate cases throw EXTRA_HOURS_UNPAID at 34 hours against a 33-hour maximum, and the deferred-hours message cites a 27-hour maximum. The tests and the allowance service were left unchanged.",
  },
]);
