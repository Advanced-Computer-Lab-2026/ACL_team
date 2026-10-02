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

function Sidebar({ theme, toggleTheme }) {
  // Note: In a real app, these would be filtered by user role from a global state/context
  const links = [
    { to: "/", label: "Schedule", icon: CalendarDays },
    { to: "/assign-group", label: "Assign group", icon: Users },
    { to: "/swap-groups", label: "Swap groups", icon: ArrowLeftRight },
    { to: "/courses", label: "Registered Courses", icon: BookOpen },
    { to: "/offerings", label: "Offerings", icon: Search },
    { to: "/plan", label: "Graduation Plan", icon: GraduationCap },
    { to: "/requests", label: "Requests", icon: FileText },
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
          
          {/* Conditional links for Advisor/Advising Student (Logic to be connected to actual Auth context) */}
          <NavLink 
            to="/advisor/students" 
            className={({ isActive }) => `sidebar-link ${isActive ? "active" : ""}`}
          >
            <Users size={19} />
            <span>Advising Students</span>
          </NavLink>
          
          <NavLink 
            to="/my/academic-history" 
            className={({ isActive }) => `sidebar-link ${isActive ? "active" : ""}`}
          >
            <GraduationCap size={19} />
            <span>My Academic History</span>
          </NavLink>
          
          <NavLink 
            to="/my/transcript" 
            className={({ isActive }) => `sidebar-link ${isActive ? "active" : ""}` }
          >
            <FileText size={19} />
            <span>My Transcript</span>
          </NavLink>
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
            <span>Computer Science</strong>
          </div>
        </div>
      </div>
    </aside>
  );
}

export default Sidebar;
