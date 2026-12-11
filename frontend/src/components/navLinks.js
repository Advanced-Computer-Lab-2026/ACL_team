import {
  ArrowLeftRight,
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardList,
  FolderKanban,
  GraduationCap,
  Network,
  HandHelping,
  History,
  LayoutDashboard,
  ListChecks,
  Receipt,
  Search,
  Repeat,
  SlidersHorizontal,
  TrendingUp,
  UserCog,
  UserRound,
  Users,
  UsersRound,
  WalletCards,
} from "lucide-react";
import { Accessibility, ClipboardCheck, FileCheck, Inbox, MapPinned } from "lucide-react";

export const NAV_LINKS = [
  {
    to: "/dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    roles: ["student", "advisor", "coordinator", "administrator"],
  },

  {
    to: "/",
    label: "Schedule",
    icon: CalendarDays,
    roles: ["student"],
  },

  // Staff open any student's schedule from the lookup on the same page (Req 31)
  {
    to: "/",
    label: "Student Schedules",
    icon: CalendarDays,
    roles: ["advisor", "coordinator", "administrator"],
  },

  // Member 5 - Course Offerings (Reqs 22-27 are Administrator actions)
  {
    to: "/offerings",
    label: "Course Offerings",
    icon: BookOpen,
    roles: ["administrator"],
  },

  // Member 5 - Schedule Templates - Req 28 + Req 29
  {
    to: "/schedule-templates",
    label: "Schedule Templates",
    icon: CalendarDays,
    roles: ["coordinator"],
  },

  {
    to: "/schedule-history",
    label: "History Schedules",
    icon: History,
    roles: ["coordinator", "administrator"],
  },

  {
    to: "/courses",
    label: "Registered Courses",
    icon: BookOpen,
    roles: ["student"],
  },

  {
    to: "/slot-changes",
    label: "Slot changes",
    icon: Repeat,
    roles: ["student"],
    studentTypes: ["advising"],
  },

  {
    to: "/swap-groups",
    label: "Swap groups",
    icon: ArrowLeftRight,
    roles: ["student"],
    studentTypes: ["normal"],
  },

  // Member 7 - Whole-schedule swaps (Reqs 35-39)
  {
    to: "/swap-requests",
    label: "Swap requests",
    icon: Repeat,
    roles: ["student"],
    studentTypes: ["normal"],
  },

  {
    to: "/wallet",
    label: "Wallet",
    icon: WalletCards,
    roles: ["student"],
    studentTypes: ["advising"],
  },

  {
    to: "/my/financial-history",
    label: "My Financial History",
    icon: Receipt,
    roles: ["student"],
    studentTypes: ["advising"],
  },

  {
    to: "/my/extra-hours",
    label: "Extra hours",
    icon: ClipboardList,
    roles: ["student"],
    studentTypes: ["advising"],
  },

  {
    to: "/academic-improvement",
    label: "Academic improvement",
    icon: TrendingUp,
    roles: ["student"],
  },
  {
    to: "/academic-improvement/plan",
    label: "My Improvement Plan",
    icon: GraduationCap,
    roles: ["student"],
  },
  {
    to: "/academic-improvement/planner",
    label: "My Planner",
    icon: Network,
    roles: ["student"],
  },
  {
    to: "/academic-improvement/inbox",
    label: "Academic improvement requests",
    icon: TrendingUp,
    roles: ["advisor"],
  },
  {
    to: "/academic-improvement/coordinator",
    label: "Academic improvement overview",
    icon: TrendingUp,
    roles: ["coordinator"],
  },
  {
    to: "/students",
    label: "Student Directory",
    icon: Users,
    roles: ["coordinator", "administrator"],
  },

  {
    to: "/financial-records",
    label: "Financial Records",
    icon: Receipt,
    roles: ["coordinator", "administrator"],
  },

  // Milestone 3, feature 1: bachelor-project allocation
  {
    to: "/project-allocation",
    label: "Bachelor Projects",
    icon: FolderKanban,
    roles: ["administrator"],
  },

  // Milestone 3, feature 3: team projects and group formation
  {
    to: "/course-projects",
    label: "Team Projects",
    icon: UsersRound,
    roles: ["coordinator", "administrator", "student"],
  },

  {
    to: "/campus-map",
    label: "Campus Map",
    icon: MapPinned,
    roles: ["student", "advisor", "coordinator", "administrator"],
  },
  {
    to: "/accommodations",
    label: "Special Arrangements",
    icon: Accessibility,
    roles: ["student"],
  },
  {
    to: "/accommodations/review",
    label: "Arrangement Requests",
    icon: Accessibility,
    roles: ["advisor", "coordinator"],
  },
  // Milestone 3, feature 4: official documents
  {
    to: "/documents",
    label: "Official Documents",
    icon: FileCheck,
    roles: ["student"],
  },
  {
    to: "/documents/review",
    label: "Document Requests",
    icon: FileCheck,
    roles: ["advisor", "coordinator"],
  },
  {
    to: "/document-types",
    label: "Official Documents",
    icon: FileCheck,
    roles: ["administrator"],
  },

  {
    to: "/group-finder",
    label: "Group Finder",
    icon: Search,
    roles: ["student"],
  },

  {
    to: "/slot-change-requests",
    label: "Slot-change requests",
    icon: Repeat,
    roles: ["advisor", "coordinator"],
  },

  {
    to: "/pending-work",
    label: "Pending Work",
    icon: ListChecks,
    roles: ["coordinator"],
  },

  {
    to: "/assign-group",
    label: "Assign group",
    icon: Users,
    roles: ["coordinator"],
  },

  {
    to: "/advising",
    label: "Advisors",
    icon: UserCog,
    roles: ["coordinator"],
  },
    {
    to: "/coordinator/mandatory-removals",
    label: "Removal requests",
    icon: ClipboardList,
    roles: ["coordinator"],
  },
    {
      to: "/extra-hours-requests",
      label: "Extra-hours requests",
      icon: ClipboardList,
      roles: ["coordinator"],
    },

  // Member 7 - Advising students, academic history & transcript
  {
    to: "/advisor/students",
    label: "Advising Students",
    icon: Users,
    roles: ["advisor"],
  },

  {
    to: "/my/academic-history",
    label: "My Academic History",
    icon: GraduationCap,
    roles: ["student"],
    // Reqs 54-56 are for advising students
    studentTypes: ["advising"],
  },

  // Member 7 - Graduation plans (Reqs 103-107, 110-114)
  {
    to: "/graduation-plans",
    label: "Graduation plans",
    icon: GraduationCap,
    roles: ["advisor"],
  },

  {
    to: "/graduation-plans/review",
    label: "Graduation plans",
    icon: GraduationCap,
    roles: ["coordinator"],
  },

  // Member 7 - Exit exams (Req 109)
  {
    to: "/exit-exams",
    label: "Exit-exam requests",
    icon: ClipboardList,
    roles: ["coordinator"],
  },

  {
    to: "/my/graduation-plan",
    label: "My Graduation Plan",
    icon: GraduationCap,
    roles: ["student"],
    studentTypes: ["advising"],
  },

  {
    to: "/profile",
    label: "Profile",
    icon: UserRound,
    roles: ["student", "advisor", "coordinator", "administrator"],
    topBar: true, // shown as an icon at the top right of every page, not in the sidebar
  },

  {
    to: "/course-catalogue",
    label: "Course Catalogue",
    icon: BookOpen,
    roles: ["administrator"],
  },

  {
    to: "/terms",
    label: "Academic Terms",
    icon: CalendarDays,
    roles: ["administrator"],
  },

  // Friend's additions from main
  {
    to: "/preferences",
    label: "Preferences",
    icon: SlidersHorizontal,
    roles: ["student"],
    studentTypes: ["advising"],
  },

  // Sprint 3 - Peer tutoring
  {
    to: "/tutoring",
    label: "Peer tutoring",
    icon: HandHelping,
    roles: ["student"],
  },

  {
    // Flow step 4: the Advisor chooses a student, then assigns tutoring
    to: "/tutoring/assign",
    label: "Assign tutors",
    icon: HandHelping,
    roles: ["advisor"],
  },

  {
    to: "/tutoring/overview",
    label: "Tutoring overview",
    icon: HandHelping,
    roles: ["coordinator"],
  },

  {
    to: "/tutoring/applications",
    label: "Tutor applications",
    icon: HandHelping,
    roles: ["coordinator"],
  },

  {
    to: "/tutoring/messages",
    label: "Session messages",
    icon: HandHelping,
    roles: ["coordinator"],
  },

  {
    to: "/notifications",
    label: "Notifications",
    icon: Bell,
    roles: ["student", "advisor", "coordinator", "administrator"],
    topBar: true, // shown as an icon at the top right of every page, not in the sidebar
  },

  {
    to: "/student-preferences",
    label: "Student Preferences",
    icon: ClipboardList,
    roles: ["advisor", "coordinator"],
  },
];

/*
| Sidebar dropdowns (added by Member 7). For the listed roles, the links whose
| paths are listed here are shown together under one dropdown item instead of
| separately. The links themselves stay in NAV_LINKS unchanged, so their pages,
| access rules and the command palette are not affected. Other roles (e.g. an
| advisor seeing Slot-change requests) still get the normal single link.
*/
export const NAV_GROUPS = [
  /* ---------------------------------------------------------------- staff */
  {
    id: "schedules",
    label: "Schedules",
    icon: CalendarDays,
    roles: ["coordinator", "administrator"],
    paths: ["/", "/schedule-templates", "/schedule-history"],
  },
  {
    id: "students",
    label: "Students",
    icon: Users,
    roles: ["coordinator"],
    paths: ["/students", "/pending-work", "/assign-group", "/student-preferences"],
  },
  {
    // The same heading for an advisor, with the pages an advisor has
    id: "advisor-students",
    label: "Students",
    icon: Users,
    roles: ["advisor"],
    paths: ["/advisor/students", "/", "/student-preferences"],
  },
  {
    // Slot-change requests (Reqs 43-48), mandatory-course removal requests (Reqs 65-69)
    // and extra-hours requests, in this order
    id: "requests",
    label: "Requests",
    icon: Inbox,
    roles: ["coordinator"],
    paths: ["/slot-change-requests", "/coordinator/mandatory-removals", "/extra-hours-requests"],
  },
  {
    // Graduation-plan reviews (Reqs 103-107, 110-114) and exit-exam requests (Req 109) together
    id: "graduation",
    label: "Graduation plans",
    icon: GraduationCap,
    roles: ["coordinator"],
    paths: ["/graduation-plans/review", "/exit-exams"],
    labels: { "/graduation-plans/review": "Plan reviews" },
  },
  {
    id: "academics",
    label: "Academics",
    icon: BookOpen,
    roles: ["administrator"],
    paths: ["/offerings", "/course-catalogue", "/terms"],
  },
  {
    // Sprint 3 - Peer tutoring: the overview (flow step 8) and the applications (steps 2, 6, 7)
    id: "tutoring",
    label: "Peer tutoring",
    icon: HandHelping,
    roles: ["coordinator"],
    paths: ["/tutoring/overview", "/tutoring/applications", "/tutoring/messages"],
    labels: { "/tutoring/overview": "Overview", "/tutoring/applications": "Tutor applications", "/tutoring/messages": "Session messages" },
  },

  /* ------------------------------------------------------------- students */
  {
    id: "my-schedule",
    label: "My schedule",
    icon: CalendarDays,
    roles: ["student"],
    paths: ["/", "/courses", "/slot-changes"],
    labels: { "/": "Weekly schedule" },
  },
  {
    // A normal student's whole-schedule swap pages (Reqs 34-39) under one "Swapping" item.
    // Advising students have neither link, so they never see this dropdown.
    id: "swapping",
    label: "Swapping",
    icon: Repeat,
    roles: ["student"],
    paths: ["/swap-groups", "/swap-requests"],
    // Inside the dropdown the entries are named for what they are here; the links keep their own labels elsewhere
    labels: { "/swap-groups": "Eligible groups", "/swap-requests": "Requests" },
  },
  {
    // Team projects and the group finder together, so forming a team is one place
    id: "team-formation",
    label: "Team formation",
    icon: UsersRound,
    roles: ["student"],
    paths: ["/course-projects", "/group-finder"],
    labels: { "/course-projects": "Team projects", "/group-finder": "Group finder" },
  },
  {
    id: "payments",
    label: "Payments",
    icon: WalletCards,
    roles: ["student"],
    paths: ["/wallet", "/my/financial-history", "/my/extra-hours"],
    labels: { "/my/financial-history": "Financial history" },
  },
  {
    // The whole improvement feature in one place: request help, follow the advisor's plan, and the private planner
    id: "academic-improvement",
    label: "Academic improvement",
    icon: TrendingUp,
    roles: ["student"],
    paths: ["/academic-improvement", "/academic-improvement/plan", "/academic-improvement/planner"],
    labels: { "/academic-improvement": "Improve my grades", "/academic-improvement/plan": "My plan", "/academic-improvement/planner": "My planner" },
  },
  {
    id: "academic-record",
    label: "Academic record",
    icon: GraduationCap,
    roles: ["student"],
    paths: ["/my/academic-history", "/my/transcript", "/my/graduation-plan"],
  },
];

export function canSee(link, user) {
  if (!user || !link.roles.includes(user.role)) {
    return false;
  }

  return (
    !link.studentTypes ||
    link.studentTypes.includes(user.studentType)
  );
}
