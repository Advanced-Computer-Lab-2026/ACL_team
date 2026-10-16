import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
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

// A small decorative timetable for the hero: time rows, one column per day
const TIMES = ["08:15", "10:00", "12:15"];

const WEEK = [
  { day: "Sat", cells: [{ type: "Lecture", room: "H1" }, null, { type: "Tutorial", room: "C3" }] },
  { day: "Sun", cells: [null, { type: "Lab", room: "L2" }, { type: "Lecture", room: "H2" }] },
  { day: "Mon", cells: [{ type: "Tutorial", room: "C1" }, { type: "Lecture", room: "H1" }, null] },
  { day: "Tue", cells: [{ type: "Lecture", room: "H3" }, null, { type: "Lab", room: "L1" }] },
  { day: "Wed", cells: [null, { type: "Tutorial", room: "C2" }, { type: "Lecture", room: "H2" }] },
];

// The public page visitors see first. Accounts are created by the university,
// so there is no sign-up here, only a way to log in.
const REDIRECT_SECONDS = 20;

function Landing({ theme, toggleTheme }) {
  const { user } = useAuth();
  const navigate = useNavigate();

  // Visitors are welcomed, then taken to the login page; they can stay or skip
  const [redirecting, setRedirecting] = useState(!user);
  const [secondsLeft, setSecondsLeft] = useState(REDIRECT_SECONDS);

  useEffect(() => {
    if (!redirecting) return undefined;

    const timer = setInterval(() => setSecondsLeft((value) => value - 1), 1000);
    return () => clearInterval(timer);
  }, [redirecting]);

  useEffect(() => {
    if (redirecting && secondsLeft <= 0) navigate("/login", { replace: true });
  }, [redirecting, secondsLeft, navigate]);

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
          <p className="eyebrow">Welcome to the GUC</p>
          <h1>
            Your whole semester, arranged in one <span className="grad-text">calm place.</span>
          </h1>
          <p className="landing-lead">
            Timetables, groups, advising and course offerings for every student
            and staff member at the GUC.
          </p>

          <div className="landing-actions">{action}</div>

          {redirecting && (
            <div className="landing-redirect" role="status">
              <div className="landing-redirect-bar">
                <i style={{ animationDuration: `${REDIRECT_SECONDS}s` }} />
              </div>

              <p>
                Welcome! Taking you to the login page in {Math.max(secondsLeft, 0)}s.{" "}
                <button type="button" onClick={() => setRedirecting(false)}>
                  Stay here
                </button>
              </p>
            </div>
          )}

          <p className="landing-note">
            <Users size={16} />
            Accounts are provided by the university. Use your GUC email to log in.
          </p>
        </div>

        <div className="landing-preview lp-glass" aria-hidden="true">
          <span className="landing-chip chip-a"><ShieldCheck size={16} /> Clash-free schedules</span>
          <span className="landing-chip chip-b"><LayoutGrid size={16} /> Live seat counts</span>
          <span className="landing-chip chip-c"><CalendarDays size={16} /> Cairo time</span>

          <div className="lp-head">
            <div>
              <strong>My week</strong>
              <span>Winter term</span>
            </div>

            <div className="lp-tags">
              <span>Lecture group 1</span>
              <span>Tutorial 2</span>
            </div>
          </div>

          <div className="lp-grid">
            <div className="lp-corner" />

            {WEEK.map(({ day }) => (
              <div key={day} className="lp-day">{day}</div>
            ))}

            {TIMES.map((time, row) => (
              <div key={time} className="lp-row">
                <div className="lp-time">{time}</div>

                {WEEK.map(({ day, cells }) => {
                  const cell = cells[row];

                  return cell ? (
                    <div key={day + time} className={`lp-slot ${cell.type.toLowerCase()}`}>
                      <strong>{cell.type}</strong>
                      <span>{cell.room}</span>
                    </div>
                  ) : (
                    <div key={day + time} className="lp-slot free" />
                  );
                })}
              </div>
            ))}
          </div>

          <div className="lp-foot">
            <div className="lp-meter">
              <span>Lecture 1 seats</span>
              <i><b style={{ width: "82%" }} /></i>
              <strong>82%</strong>
            </div>

            <span className="lp-ok"><ShieldCheck size={15} /> No clashes</span>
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
