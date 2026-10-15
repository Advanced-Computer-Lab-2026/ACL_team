import { NavLink, useNavigate } from "react-router-dom";

import {
  LogOut,
  CalendarDays,
  BookOpen,
  ArrowLeftRight,
  Users,
  UserCog,
  UserRound,
  WalletCards,
  Sun,
  Moon,
  GraduationCap,
  FileText,
  SlidersHorizontal,
  Bell,
  ClipboardList,
  Receipt,
  PanelLeftOpen,
  X,
} from "lucide-react";

import { useAuth } from "../context/useAuth.js";

const ROLE_LABELS = {
  student: "Student",
  advisor: "Advisor",
  coordinator: "Coordinator",
  administrator: "Administrator",
};

const LINKS = [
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
    to: "/courses",
    label: "Registered Courses",
    icon: BookOpen,
    roles: ["student"],
  },

  {
    to: "/swap-groups",
    label: "Swap groups",
    icon: ArrowLeftRight,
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

function canSee(link, user) {
  if (!user || !link.roles.includes(user.role)) {
    return false;
  }

  return (
    !link.studentTypes ||
    link.studentTypes.includes(user.studentType)
  );
}

function initials(fullName = "") {
  return fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

// Shown instead of the sidebar while it is closed: the GUC logo reopens it
export function SidebarRail({ onOpen }) {
  return (
    <aside className="sidebar-rail">
      <button
        type="button"
        className="sidebar-rail-open"
        onClick={onOpen}
        aria-label="Open sidebar"
        title="Open sidebar"
      >
        <span className="university-logo">GUC</span>
        <PanelLeftOpen size={18} />
      </button>
    </aside>
  );
}

function Sidebar({ theme, toggleTheme, onClose }) {
  const { user, currentTerm, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/welcome", { replace: true });
  }

  const links = LINKS.filter((link) => canSee(link, user));

  return (
    <aside className="sidebar">
      <div>
        <div className="university-brand">
          <div className="university-logo">GUC</div>

          <div>
            <h2>German University in Cairo</h2>

            <p>
              {currentTerm
                ? currentTerm.label
                : "Schedule Management"}
            </p>
          </div>

          {onClose && (
            <button
              type="button"
              className="sidebar-close"
              onClick={onClose}
              aria-label="Close sidebar"
              title="Close sidebar"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <nav className="sidebar-nav">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={`${to}-${label}`}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? "active" : ""}`
              }
            >
              <Icon size={19} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="sidebar-bottom">
        {/* Light / Dark switch: each button only acts when it is not already selected */}
        <div className="theme-switch" role="group" aria-label="Appearance">
          <button
            type="button"
            className={theme === "light" ? "active" : ""}
            aria-pressed={theme === "light"}
            onClick={() => theme !== "light" && toggleTheme()}
          >
            <Sun size={16} />
            <span>Light</span>
          </button>

          <button
            type="button"
            className={theme === "dark" ? "active" : ""}
            aria-pressed={theme === "dark"}
            onClick={() => theme !== "dark" && toggleTheme()}
          >
            <Moon size={16} />
            <span>Dark</span>
          </button>
        </div>

        <button
          className="theme-toggle"
          onClick={handleLogout}
        >
          <LogOut size={18} />
          <span>Log out</span>
        </button>

        <div className="student-profile">
          <div className="avatar">
            {initials(user?.fullName)}
          </div>

          <div>
            <strong>{user?.fullName}</strong>

            <span>
              {ROLE_LABELS[user?.role] ?? user?.role}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}

export default Sidebar;