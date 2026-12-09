import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useConfirm, useToast } from "./feedbackContext.js";
import {
  LogOut,
  Sun,
  Moon,
  PanelLeftOpen,
  X,
  ChevronDown,
} from "lucide-react";

import { useAuth } from "../context/useAuth.js";
import { NAV_GROUPS, NAV_LINKS, canSee } from "./navLinks.js";

/*
| Sidebar dropdowns (added by Member 7). Links that belong to a NAV_GROUPS entry
| for the user's role are shown once, as a dropdown placed where the first of
| them used to be; every other link is shown exactly as before.
*/
function withGroups(links, user) {
  // A dropdown is only worth having when it holds at least two of the pages this person can open
  const groups = NAV_GROUPS.filter((group) => group.roles.includes(user?.role)).filter(
    (group) => group.paths.filter((path) => links.some((l) => l.to === path)).length >= 2
  );
  const items = [];
  const placed = new Set();

  for (const link of links) {
    const group = groups.find((g) => g.paths.includes(link.to));

    if (!group) {
      items.push({ type: "link", link });
    } else if (!placed.has(group.id)) {
      placed.add(group.id);
      const children = group.paths
        .map((path) => links.find((l) => l.to === path))
        .filter(Boolean)
        .map((link) => ({ ...link, label: group.labels?.[link.to] ?? link.label }));
      items.push({ type: "group", group, children });
    }
  }

  return items;
}

function SidebarGroup({ group, links }) {
  const location = useLocation();
  const containsCurrentPage = links.some(
    (link) => location.pathname === link.to || location.pathname.startsWith(`${link.to}/`)
  );
  const [open, setOpen] = useState(containsCurrentPage);
  const Icon = group.icon;

  // Opening one of its pages from elsewhere (a link, the command palette) opens the dropdown
  useEffect(() => {
    if (containsCurrentPage) setOpen(true);
  }, [containsCurrentPage]);

  return (
    <div className={`sidebar-group${open ? " open" : ""}`}>
      <button
        type="button"
        className={`sidebar-link sidebar-group-toggle${containsCurrentPage ? " has-active" : ""}`}
        aria-expanded={open}
        aria-controls={`sidebar-group-${group.id}`}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon size={19} />
        <span>{group.label}</span>
        <ChevronDown size={17} className="sidebar-group-chevron" aria-hidden="true" />
      </button>

      {open && (
        <div className="sidebar-subnav" id={`sidebar-group-${group.id}`}>
          {links.map(({ to, label, icon: ChildIcon }) => (
            <NavLink
              key={`${to}-${label}`}
              to={to}
              className={({ isActive }) => `sidebar-link sidebar-sublink ${isActive ? "active" : ""}`}
            >
              <ChildIcon size={17} />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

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
  const links = NAV_LINKS.filter((link) => canSee(link, user) && !link.topBar);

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
            end={to === "/" || to === "/academic-improvement"}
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

  const links = NAV_LINKS.filter((link) => canSee(link, user) && !link.topBar);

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
          {withGroups(links, user).map((item) =>
            item.type === "group" ? (
              <SidebarGroup key={`group-${item.group.id}`} group={item.group} links={item.children} />
            ) : (
              <NavLink
                key={`${item.link.to}-${item.link.label}`}
                to={item.link.to}
                end={item.link.to === "/" || item.link.to === "/academic-improvement"}
                className={({ isActive }) =>
                  `sidebar-link ${isActive ? "active" : ""}`
                }
              >
                <item.link.icon size={19} />
                <span>{item.link.label}</span>
              </NavLink>
            )
          )}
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