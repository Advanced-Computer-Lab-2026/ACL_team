import { Link } from "react-router-dom";
import {
  ArrowRight,
  CalendarDays,
  GraduationCap,
  LayoutGrid,
  Moon,
  ShieldCheck,
  Sun,
  Users,
} from "lucide-react";

import { useAuth } from "../context/useAuth.js";
import { homePathFor } from "../navigation.js";

// What each kind of user can do, shown as cards under the hero
const FEATURES = [
  {
    icon: CalendarDays,
    title: "Students",
    text: "See your weekly timetable, registered courses and group swaps in one place.",
  },
  {
    icon: GraduationCap,
    title: "Advisors",
    text: "Follow your advising students, their preferences and academic history.",
  },
  {
    icon: LayoutGrid,
    title: "Coordinators",
    text: "Build schedule templates and place students in their standard groups.",
  },
  {
    icon: ShieldCheck,
    title: "Administrators",
    text: "Manage academic terms, the course catalogue and course offerings.",
  },
];

// A small decorative week preview for the hero
const PREVIEW = [
  { day: "Sat", slots: ["lecture", "", "tutorial"] },
  { day: "Sun", slots: ["", "lab", "lecture"] },
  { day: "Mon", slots: ["tutorial", "lecture", ""] },
  { day: "Tue", slots: ["lecture", "", "lab"] },
  { day: "Wed", slots: ["", "tutorial", "lecture"] },
];

// The public page visitors see first. Accounts are created by the university,
// so there is no sign-up here, only a way to log in.
function Landing({ theme, toggleTheme }) {
  const { user } = useAuth();

  const action = user ? (
    <Link className="button primary landing-cta" to={homePathFor(user)}>
      Open my dashboard <ArrowRight size={18} />
    </Link>
  ) : (
    <Link className="button primary landing-cta" to="/login">
      Log in <ArrowRight size={18} />
    </Link>
  );

  return (
    <div className="landing-page">
      <header className="landing-nav">
        <div className="landing-brand">
          <div className="university-logo">GUC</div>
          <div>
            <strong>German University in Cairo</strong>
            <span>Schedule Management</span>
          </div>
        </div>

        <div className="landing-nav-actions">
          <button
            type="button"
            className="landing-theme"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
          >
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          {!user && (
            <Link className="button secondary" to="/login">
              Log in
            </Link>
          )}
        </div>
      </header>

      <main className="landing-hero">
        <div className="landing-copy">
          <p className="eyebrow">University Schedule Management System</p>
          <h1>Your whole semester, arranged in one calm place.</h1>
          <p className="landing-lead">
            Timetables, groups, advising and course offerings for every student
            and staff member at the GUC.
          </p>

          <div className="landing-actions">{action}</div>

          <p className="landing-note">
            <Users size={16} />
            Accounts are provided by the university. Use your GUC email to log in.
          </p>
        </div>

        <div className="landing-preview" aria-hidden="true">
          <div className="landing-preview-head">
            <span>This week</span>
            <span className="landing-preview-pill">Winter term</span>
          </div>

          <div className="landing-week">
            {PREVIEW.map(({ day, slots }) => (
              <div key={day} className="landing-day">
                <span>{day}</span>
                {slots.map((kind, index) => (
                  <i key={index} className={kind ? `landing-slot ${kind}` : "landing-slot"} />
                ))}
              </div>
            ))}
          </div>

          <div className="landing-legend">
            <span><i className="landing-slot lecture" />Lecture</span>
            <span><i className="landing-slot tutorial" />Tutorial</span>
            <span><i className="landing-slot lab" />Lab</span>
          </div>
        </div>
      </main>

      <section className="landing-features">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <article key={title} className="landing-feature">
            <span className="landing-feature-icon">
              <Icon size={20} />
            </span>
            <h2>{title}</h2>
            <p>{text}</p>
          </article>
        ))}
      </section>

      <footer className="landing-footer">
        © {new Date().getFullYear()} German University in Cairo · Advanced Computer Lab
      </footer>
    </div>
  );
}

export default Landing;
