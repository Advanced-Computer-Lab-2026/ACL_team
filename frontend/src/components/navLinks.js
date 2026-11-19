import {
  ArrowLeftRight,
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardList,
  FileText,
  GraduationCap,
  History,
  LayoutDashboard,
  ListChecks,
  Receipt,
  Repeat,
  SlidersHorizontal,
  UserCog,
  UserRound,
  Users,
  WalletCards,
} from "lucide-react";
import { Inbox } from "lucide-react";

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

  {
    to: "/my/transcript",
    label: "My Transcript",
    icon: FileText,
    roles: ["student"],
    studentTypes: ["advising"],
  },
  { to: "/my/extra-hours", label: "Extra Hours", icon: ClipboardList, roles: ["student"], studentTypes: ["advising"] },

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

  {
    to: "/notifications",
    label: "Notifications",
    icon: Bell,
    roles: ["student", "advisor", "coordinator", "administrator"],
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
  {
    id: "requests",
    label: "Requests",
    icon: Inbox,
    roles: ["coordinator"],
    // Slot-change requests (Reqs 43-48), mandatory-course removal requests
    // (Reqs 65-69) and exit-exam requests (Req 109), in this order
    paths: ["/slot-change-requests", "/coordinator/mandatory-removals", "/exit-exams"],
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
