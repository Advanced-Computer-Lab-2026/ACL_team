/*
| The official documents of the university system (feature 4) and the wording of each: six general ones and the
| peer tutoring certificate. Chosen because a student
| really shows them to someone outside the university: an embassy, an employer, another university, a sponsor.
| Fees are in EGP and are only a starting point: the Administrator changes everything in the database.
*/

export const DOCUMENTS = [
  {
    key: "enrollment-certificate",
    name: "Enrollment Certificate",
    description: "Proves that you are currently enrolled at the university.",
    fee: 0,
    eligibility: ["activeStudent"],
    approvalFlow: [],
    validityDays: 180,
    disclosedFields: ["studentName", "studentId", "issueDate", "expiryDate"],
    template: {
      title: "Enrollment Certificate",
      body: "This is to certify that {{studentName}}, student ID {{studentId}}, is currently enrolled at the {{faculty}} of the German University in Cairo.\n\nThis certificate was issued on {{issueDate}} at the student's request for the following purpose: {{purpose}}.\n\nDocument ID: {{documentId}}",
    },
  },
  {
    key: "registration-certificate",
    name: "Current Semester Registration Certificate",
    description: "Lists the courses you are registered in this term.",
    fee: 20,
    eligibility: ["activeStudent", "registeredThisTerm"],
    approvalFlow: [],
    validityDays: 120,
    disclosedFields: ["studentName", "studentId", "issueDate", "expiryDate"],
    template: {
      title: "Semester Registration Certificate",
      body: "This is to certify that {{studentName}}, student ID {{studentId}}, is registered for {{currentTerm}} in the following courses:\n\n{{registeredCourses}}\n\nIssued on {{issueDate}} for: {{purpose}}.\n\nDocument ID: {{documentId}}",
    },
  },
  {
    key: "good-standing-certificate",
    name: "Good Academic Standing Certificate",
    description: "Confirms that you are in good academic standing.",
    fee: 50,
    eligibility: ["activeStudent", "goodStanding", "hasGradedCourses"],
    approvalFlow: [],
    validityDays: 90,
    disclosedFields: ["studentName", "issueDate", "expiryDate"],
    template: {
      title: "Good Academic Standing Certificate",
      body: "This is to certify that {{studentName}}, student ID {{studentId}}, of the {{faculty}}, is in {{standing}} as of {{issueDate}}.\n\nCumulative GPA on the German University scale: {{gpa}}.\n\nIssued for: {{purpose}}.\n\nDocument ID: {{documentId}}",
    },
  },
  {
    key: "official-transcript",
    name: "Official Academic Transcript",
    description: "Your complete record of courses and grades, reviewed by the Coordinator.",
    fee: 150,
    eligibility: ["activeStudent", "hasGradedCourses"],
    approvalFlow: ["coordinator"],
    validityDays: 180,
    disclosedFields: ["studentName", "studentId", "issueDate", "expiryDate"],
    template: {
      title: "Official Academic Transcript",
      body: "Official transcript of {{studentName}}, student ID {{studentId}}, {{faculty}}.\n\n{{transcriptTable}}\n\nCumulative GPA: {{gpa}}.\n\nIssued on {{issueDate}} for: {{purpose}}.\n\nDocument ID: {{documentId}}",
    },
  },
  {
    key: "expected-graduation-letter",
    name: "Expected Graduation Letter",
    description: "States when you are expected to graduate, based on your accepted graduation plan. Approved by your advisor, then the Coordinator.",
    fee: 100,
    eligibility: ["activeStudent", "acceptedGraduationPlan", "hasAdvisor"],
    approvalFlow: ["advisor", "coordinator"],
    validityDays: 90,
    disclosedFields: ["studentName", "studentId", "issueDate", "expiryDate"],
    template: {
      title: "Expected Graduation Letter",
      body: "This letter confirms that {{studentName}}, student ID {{studentId}}, of the {{faculty}}, is expected to graduate in {{expectedGraduation}}, according to the graduation plan accepted for the student.\n\nThe student's academic advisor is {{advisorName}}. This expectation depends on successfully completing the planned courses.\n\nIssued on {{issueDate}} for: {{purpose}}.\n\nDocument ID: {{documentId}}",
    },
  },
  {
    key: "recommendation-letter",
    name: "Academic Recommendation Letter",
    description: "A letter written and signed off by your advisor. Needs an advisor who knows your work.",
    fee: 0,
    eligibility: ["activeStudent", "hasGradedCourses", "hasAdvisor"],
    approvalFlow: ["advisor"],
    validityDays: 365,
    disclosedFields: ["studentName", "issueDate", "expiryDate"],
    template: {
      title: "Academic Recommendation Letter",
      body: "To whom it may concern,\n\nI have advised {{studentName}}, student ID {{studentId}}, of the {{faculty}}.\n\n{{recommendationText}}\n\n{{advisorName}}\nAcademic Advisor\n\nIssued on {{issueDate}} for: {{purpose}}.\n\nDocument ID: {{documentId}}",
    },
  },
  // Peer tutoring (Sprint 3): the hours and courses come from the tutor's completed sessions
  {
    key: "peer-tutoring-certificate",
    name: "Peer Tutoring Certificate",
    description: "Certifies the courses you tutored and your tutoring hours. Reviewed by the Coordinator.",
    fee: 0,
    eligibility: ["activeStudent", "hasTutored"],
    approvalFlow: ["coordinator"],
    validityDays: null,
    requiresPurpose: false,
    disclosedFields: ["studentName", "studentId", "issueDate"],
    template: {
      title: "Peer Tutoring Certificate",
      body: "This is to certify that {{studentName}}, student ID {{studentId}}, of the {{faculty}}, served as a peer tutor at the German University in Cairo, approved by the Coordinator.\n\nCourses tutored: {{tutoringCourses}}.\n\n{{studentName}} completed {{tutoringSessions}} tutoring sessions, a total of {{tutoringHours}} hours of tutoring. Average learner rating: {{tutoringRating}}.\n\nIssued on {{issueDate}}.\n\nDocument ID: {{documentId}}",
    },
  },
];
