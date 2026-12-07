import { matchPath } from "react-router-dom";

/*
| Which pages each role may open, and where each role lands after login.
| These rules mirror the backend's role checks, so a user is never sent to a
| page whose data their role cannot load.
|
| Adding a page? Add its path here with the roles that may open it, and add a
| sidebar link in components/Sidebar.jsx. Paths that are not listed here are
| allowed for every logged-in user.
*/

const ALL = ["student", "advisor", "coordinator", "administrator"];
const STAFF = ["advisor", "coordinator", "administrator"];

const ROUTE_ACCESS = [
  // Students see their own schedule here; staff get the "View a student's
  // schedule" lookup (Req 31)
  { path: "/dashboard", roles: ALL },
  { path: "/", roles: ALL },
  { path: "/students/:studentId/schedule", roles: STAFF },

  { path: "/profile", roles: ALL },
  { path: "/notifications", roles: ALL },

  // Students
  { path: "/courses", roles: ["student"] },
  { path: "/courses/:courseId", roles: ["student"] },
  { path: "/swap-groups", roles: ["student"], studentTypes: ["normal"] },
  // Member 7 - Whole-schedule swaps (Reqs 35-39)
  { path: "/swap-requests", roles: ["student"], studentTypes: ["normal"] },
  { path: "/slot-changes", roles: ["student"], studentTypes: ["advising"] },
  { path: "/slot-change-requests", roles: ["advisor", "coordinator"] },
  { path: "/slot-change-requests/:requestId", roles: ["advisor", "coordinator"] },
  { path: "/wallet", roles: ["student"], studentTypes: ["advising"] },
  { path: "/my/financial-history", roles: ["student"], studentTypes: ["advising"] },
  { path: "/preferences", roles: ["student"], studentTypes: ["advising"] },
  { path: "/my/academic-history", roles: ["student"], studentTypes: ["advising"] },
  { path: "/my/transcript", roles: ["student"], studentTypes: ["advising"] },
  { path: "/my/extra-hours", roles: ["student"], studentTypes: ["advising"] },
  { path: "/my/extra-hours/return/:requestId", roles: ["student"], studentTypes: ["advising"] },

  // Advisors and coordinators
  { path: "/advisor/students", roles: ["advisor"] },
  { path: "/students/:studentId/advising", roles: ["advisor", "coordinator"] },
  { path: "/students/:studentId/draft", roles: ["advisor", "coordinator"] },
  { path: "/student-preferences", roles: ["advisor", "coordinator"] },
  { path: "/students/:studentId/preferences", roles: ["advisor", "coordinator"] },

  // Member 7 - Graduation plans (Reqs 103-107, 110-114)
  { path: "/graduation-plans", roles: ["advisor"] },
  { path: "/graduation-plans/students/:studentId", roles: ["advisor"] },
  { path: "/graduation-plans/review", roles: ["coordinator"] },
  { path: "/graduation-plans/review/:planId", roles: ["coordinator"] },
  { path: "/my/graduation-plan", roles: ["student"], studentTypes: ["advising"] },
  // Member 7 - Exit exams (Req 109)
  { path: "/exit-exams", roles: ["coordinator"] },

  // Coordinators
  { path: "/advising", roles: ["coordinator"] },
  { path: "/assign-group", roles: ["coordinator"] },
  { path: "/pending-work", roles: ["coordinator"] },
  { path: "/project-allocation", roles: ["coordinator", "administrator"] },
  { path: "/course-projects", roles: ["coordinator", "administrator", "student"] },
  { path: "/course-projects/:projectId", roles: ["student"] },
  { path: "/group-finder", roles: ["student"] },
  { path: "/accessibility/schedule", roles: ["student"] },
  { path: "/accessibility/schedule/:studentId", roles: ["advisor", "coordinator", "administrator"] },
  { path: "/accessibility/planner", roles: ["student"] },
  { path: "/accessibility/planner/:studentId", roles: ["advisor", "coordinator", "administrator"] },
  { path: "/exams", roles: ["student"] },
  { path: "/exams/manage", roles: ["coordinator"] },
  { path: "/exams/manage/new", roles: ["coordinator"] },
  { path: "/exams/manage/:id", roles: ["coordinator"] },
  { path: "/exams/:id", roles: ["student"] },
  { path: "/accommodations", roles: ["student"] },
  { path: "/accommodations/new", roles: ["student"] },
  { path: "/accommodations/review", roles: ["advisor", "coordinator"] },
  { path: "/accommodations/:id", roles: ["student", "advisor", "coordinator"] },
  { path: "/campus-map", roles: ["student", "advisor", "coordinator", "administrator"] },
  // Milestone 3, feature 4: official documents
  { path: "/documents", roles: ["student"] },
  { path: "/documents/:key/request", roles: ["student"] },
  { path: "/documents/payment/:id", roles: ["student"] },
  { path: "/documents/mine/:id", roles: ["student"] },
  { path: "/documents/requests/:id", roles: ["student"] },
  { path: "/document-types/issued/:id", roles: ["administrator"] },
  { path: "/documents/review", roles: ["advisor", "coordinator"] },
  { path: "/documents/review/:id", roles: ["advisor", "coordinator"] },
  { path: "/document-types", roles: ["administrator"] },
  { path: "/document-types/new", roles: ["administrator"] },
  { path: "/document-types/:typeId", roles: ["administrator"] },
  { path: "/advising-schedules/:studentId", roles: ["advisor", "coordinator"] },
  { path: "/schedule-templates", roles: ["coordinator"] },
  { path: "/schedule-history", roles: ["coordinator", "administrator"] },
  { path: "/coordinator/students/:studentId/academic", roles: ["coordinator"] },
{ path: "/coordinator/mandatory-removals", roles: ["coordinator"] },
  { path: "/extra-hours-requests", roles: ["coordinator"] },
  { path: "/coordinator/extra-hours", roles: ["coordinator"] },
  // Coordinators and administrators
  { path: "/students", roles: ["coordinator", "administrator"] },
  { path: "/students/:studentId", roles: ["coordinator", "administrator", "advisor"] },
  { path: "/financial-records", roles: ["coordinator", "administrator"] },
  { path: "/financial-records/:recordId", roles: ["coordinator", "administrator"] },

  // Administrators
  { path: "/offerings", roles: ["administrator"] },
  { path: "/offerings/copy", roles: ["administrator"] },
  { path: "/course-catalogue", roles: ["administrator"] },
  { path: "/terms", roles: ["administrator"] },
];

// The first page each role sees after logging in
const HOME_BY_ROLE = {
  student: "/dashboard",
  advisor: "/dashboard",
  coordinator: "/dashboard",
  administrator: "/dashboard",
};

export function homePathFor(user) {
  return HOME_BY_ROLE[user?.role] ?? "/profile";
}

export function canAccessPath(user, pathname) {
  if (!user) {
    return false;
  }

  const rule = ROUTE_ACCESS.find(({ path }) =>
    matchPath({ path, end: true }, pathname)
  );

  if (!rule) {
    return true;
  }

  if (!rule.roles.includes(user.role)) {
    return false;
  }

  return !rule.studentTypes || rule.studentTypes.includes(user.studentType);
}
