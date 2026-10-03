import { NavLink } from "react-router-dom";
import {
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
import NotificationBell from "./notifications/NotificationBell";

function Sidebar({ theme, toggleTheme }) {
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
        <div className="sidebar-notifications">
  <NotificationBell />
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

        <div className="student-profile">
          <div className="avatar">AM</div>

          <div>
            <strong>Student</strong>
            <span>Computer Science</span>
          </div>
        </div>
      </div>
    </aside>
  );
}

export default Sidebar;