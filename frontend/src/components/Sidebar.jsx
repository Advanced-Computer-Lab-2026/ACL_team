import { NavLink, useNavigate } from "react-router-dom";
import {
  LogOut,
  CalendarDays,
  BookOpen,
  ArrowLeftRight,
  Users,
  Search,
  GraduationCap,
  FileText,
  Sun,
  Moon,
} from "lucide-react";

import { useAuth } from "../context/useAuth.js";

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

function Sidebar({ theme, toggleTheme }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  const links = [
    { to: "/", label: "Schedule", icon: CalendarDays },
    { to: "/assign-group", label: "Assign group", icon: Users },
    { to: "/swap-groups", label: "Swap groups", icon: ArrowLeftRight },
    { to: "/courses", label: "Registered Courses", icon: BookOpen },
    { to: "/offerings", label: "Offerings", icon: Search },
    { to: "/plan", label: "Graduation Plan", icon: GraduationCap },
    { to: "/requests", label: "Requests", icon: FileText },
     { to: "/students", label: "Student Directory", icon: Users },
  ];

  return (
    <aside className="sidebar">
      <div>
        <div className="university-brand">
          <div className="university-logo">NU</div>

          <div>
            <h2>Northgate University</h2>
            <p>Spring 2025 · Week 07</p>
          </div>
        </div>

        <nav className="sidebar-nav">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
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
        <div className="credit-card">
          <span>Current credits</span>
          <strong>15 / 24</strong>
        </div>

        <button className="theme-toggle" onClick={toggleTheme}>
          {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}

          <span>
            {theme === "light" ? "Dark mode" : "Light mode"}
          </span>
        </button>

        <button className="theme-toggle" onClick={handleLogout}>
          <LogOut size={18} />
          <span>Log out</span>
        </button>

        <div className="student-profile">
          <div className="avatar">{initials(user?.fullName)}</div>

          <div>
            <strong>{user?.fullName}</strong>
            <span>{ROLE_LABELS[user?.role] ?? user?.role}</span>
          </div>
        </div>
      </div>
    </aside>
  );
}

export default Sidebar;