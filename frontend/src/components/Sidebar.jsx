import { NavLink, useNavigate } from "react-router-dom";
import { useConfirm, useToast } from "./feedbackContext.js";

import {
  LogOut,
  Sun,
  Moon,
  PanelLeftOpen,
  X,
} from "lucide-react";

import { useAuth } from "../context/useAuth.js";
import { NAV_LINKS, canSee } from "./navLinks.js";

const ROLE_LABELS = {
  student: "Student",
  advisor: "Advisor",
  coordinator: "Coordinator",
  administrator: "Administrator",
};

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
  const { user } = useAuth();
  const links = NAV_LINKS.filter((link) => canSee(link, user));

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

      <nav className="sidebar-rail-nav" aria-label="Pages">
        {links.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={`${to}-${label}`}
            to={to}
            end={to === "/"}
            title={label}
            aria-label={label}
            className={({ isActive }) => `rail-link ${isActive ? "active" : ""}`}
          >
            <Icon size={19} />
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}

function Sidebar({ theme, toggleTheme, onClose }) {
  const { user, currentTerm, logout } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();

  async function handleLogout() {
    const confirmed = await confirm({
      title: "Log out?",
      message: "You will need to sign in again to continue.",
      confirmLabel: "Log out",
    });

    if (!confirmed) {
      return;
    }

    logout();
    navigate("/welcome", { replace: true });
    toast.info("You have been logged out safely.");
  }

  const links = NAV_LINKS.filter((link) => canSee(link, user));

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