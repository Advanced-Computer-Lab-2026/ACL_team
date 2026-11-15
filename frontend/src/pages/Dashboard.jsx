import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowLeftRight,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  CircleAlert,
  ClipboardList,
  Clock,
  FileText,
  GraduationCap,
  Layers,
  Library,
  RefreshCw,
  SlidersHorizontal,
  UserCog,
  Users,
  WalletCards,
} from "lucide-react";

import { useAuth } from "../context/useAuth.js";
import { getMyDashboard } from "../services/dashboardService.js";

/* ------------------------------------------------------------ helpers */

function greeting() {
  const hour = Number(
    new Date().toLocaleTimeString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Africa/Cairo" }).slice(0, 2)
  );

  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

const firstName = (fullName = "") => fullName.split(" ")[0];

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" })
    : "—";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

const ROLE_TITLES = {
  coordinator: "Coordinator",
  administrator: "Administrator",
};

// Coordinator and administrator accounts are shared roles, so they are greeted by role; people by first name
function greetingName(user) {
  return ROLE_TITLES[user?.role] ?? firstName(user?.fullName);
}

/* ------------------------------------------------------------ building blocks */

function StatCard({ icon: Icon, label, value, hint, tone = "blue", to }) {
  const body = (
    <>
      <span className={`dash-stat-icon tone-${tone}`}>
        <Icon size={20} />
      </span>

      <div className="dash-stat-text">
        <span className="dash-stat-label">{label}</span>
        {/* A long status such as "Change Request Pending" is shown smaller and wraps, instead of being cut off */}
        <strong className={`dash-stat-value${String(value).length > 9 ? " is-long" : ""}`}>{value}</strong>
        {hint && <span className="dash-stat-hint">{hint}</span>}
      </div>
    </>
  );

  return to ? (
    <Link to={to} className="dash-stat dash-stat-link">
      {body}
    </Link>
  ) : (
    <div className="dash-stat">{body}</div>
  );
}

function Panel({ title, action, children, className = "" }) {
  return (
    <section className={`dash-panel ${className}`}>
      <header>
        <h2>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

function Bar({ label, value, max, suffix = "", tone = "blue" }) {
  const width = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;

  return (
    <div className="dash-bar">
      <div className="dash-bar-top">
        <span>{label}</span>
        <strong>
          {value}
          {suffix}
        </strong>
      </div>

      <div className="dash-bar-track" role="presentation">
        <div className={`dash-bar-fill tone-${tone}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function QuickActions({ actions }) {
  return (
    <>
    <h2 className="dash-section-title">Quick actions</h2>
    <nav className="dash-quick-strip" aria-label="Quick actions">
      {actions.map(({ to, label, hint, icon: Icon }) => (
        <Link key={to + label} to={to} className="dash-quick-item" title={hint}>
          <Icon size={18} />
          <span>
            <strong>{label}</strong>
            <small>{hint}</small>
          </span>
          <ArrowRight size={15} className="dash-quick-arrow" />
        </Link>
      ))}
    </nav>
    </>
  );
}

function Attention({ items }) {
  if (!items?.length) {
    return (
      <Panel title="Needs your attention">
        <p className="dash-allclear">
          <CalendarCheck size={20} /> Everything is in order. Nothing needs your attention right now.
        </p>
      </Panel>
    );
  }

  return (
    <Panel title="Needs your attention">
      <ul className="dash-attention">
        {items.map((item) => (
          <li key={item.key}>
            <Link to={item.to} className={`tone-${item.tone}`}>
              <CircleAlert size={18} />
              <span>{item.label}</span>
              <ArrowRight size={16} />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function TermBanner({ term }) {
  if (!term) {
    return (
      <div className="dash-term">
        <CalendarDays size={20} />
        <div>
          <strong>No academic term yet</strong>
          <span>An administrator needs to create one.</span>
        </div>
      </div>
    );
  }

  const detail =
    term.phase === "in progress"
      ? `${plural(term.daysLeft, "day")} left · ends ${formatDate(term.end)}`
      : term.phase === "upcoming"
        ? `Starts in ${plural(term.daysUntilStart, "day")} · ${formatDate(term.start)}`
        : `Ended ${formatDate(term.end)}`;

  return (
    <div className="dash-term">
      <CalendarDays size={20} />

      <div>
        <strong>{term.label}</strong>
        <span>{detail}</span>
      </div>

      <span className={`dash-phase phase-${term.phase.replace(" ", "-")}`}>{term.phase}</span>

      {term.phase === "in progress" && (
        <div className="dash-term-progress" title={`${term.progressPercent}% of the term has passed`}>
          <div style={{ width: `${term.progressPercent}%` }} />
        </div>
      )}
    </div>
  );
}

function Notifications({ data }) {
  return (
    <Panel
      title="Latest notifications"
      action={
        <Link to="/notifications" className="dash-link">
          View all
        </Link>
      }
    >
      {data.latestNotifications?.length ? (
        <ul className="dash-notes">
          {data.latestNotifications.map((note) => (
            <li key={note.id} className={note.read ? "" : "unread"}>
              <span className="dash-dot" aria-hidden="true" />
              <div>
                <strong>{note.title}</strong>
                <span>{note.message}</span>
              </div>
              <time>{formatDate(note.createdAt)}</time>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dash-empty">You have no notifications yet.</p>
      )}
    </Panel>
  );
}

function StatusChart({ rows }) {
  const max = Math.max(0, ...rows.map((r) => r.count));

  return rows.length ? (
    <div className="dash-bars">
      {rows.map((row) => (
        <Bar key={row.status} label={row.status} value={row.count} max={max} />
      ))}
    </div>
  ) : (
    <p className="dash-empty">No schedules have been created for this term yet.</p>
  );
}

function SeatsChart({ seats }) {
  const types = Object.entries(seats?.byType ?? {});

  if (!types.length || !seats.capacity) {
    return <p className="dash-empty">No seats have been created for this term yet.</p>;
  }

  return (
    <div className="dash-bars">
      {types.map(([type, row]) => (
        <Bar
          key={type}
          label={`${type} seats · ${row.assigned} of ${row.capacity}`}
          value={row.percent}
          max={100}
          suffix="%"
          tone={row.percent >= 90 ? "red" : row.percent >= 70 ? "orange" : "green"}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ role views */

function CoordinatorView({ data }) {
  const { stats } = data;

  return (
    <>
      <div className="dash-stats">
        <StatCard icon={Users} label="Students" value={stats.students} hint={`${stats.normalStudents} normal · ${stats.advisingStudents} advising`} to="/students" />
        <StatCard icon={Clock} label="Without a schedule" value={stats.unscheduledStudents} hint="Normal students" tone={stats.unscheduledStudents ? "orange" : "green"} to="/assign-group" />
        <StatCard icon={CalendarDays} label="Templates" value={stats.templatesPublished} hint={`${stats.templatesDraft} still in draft`} tone="purple" to="/schedule-templates" />
        <StatCard icon={Layers} label="Seats used" value={`${stats.seatsUsedPercent}%`} hint="All lectures, tutorials and labs" tone="green" />
      </div>

      <QuickActions
        actions={[
            { to: "/assign-group", label: "Assign students", hint: "Place students in a group", icon: Users },
            { to: "/schedule-templates", label: "Schedule templates", hint: "Build and publish templates", icon: CalendarDays },
            { to: "/students", label: "Student directory", hint: "Search and open students", icon: GraduationCap },
            { to: "/advising", label: "Advisors", hint: "Assign advisors", icon: UserCog },
            { to: "/coordinator/mandatory-removals", label: "Mandatory courseremovals", hint: "Review and approve removal requests", icon: ClipboardList },
          ]}
      />

      <div className="dash-grid">
        <Attention items={data.attention} />

        <Panel title="Schedule status">
          <StatusChart rows={data.charts.statusDistribution} />
        </Panel>

        <Panel
          title="Waiting for a schedule"
          action={
            <Link to="/assign-group" className="dash-link">
              Assign
            </Link>
          }
        >
          {data.unscheduledPreview.length ? (
            <ul className="dash-people">
              {data.unscheduledPreview.map((s) => (
                <li key={s.studentId}>
                  <span className="dash-avatar">{s.fullName.slice(0, 1)}</span>
                  <div>
                    <strong>{s.fullName}</strong>
                    <span>{s.studentId}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="dash-empty">Every active normal student has a schedule.</p>
          )}
        </Panel>

        <Panel title="Seat usage">
          <SeatsChart seats={data.charts.seats} />
        </Panel>

        <Notifications data={data} />
      </div>
    </>
  );
}

function AdministratorView({ data }) {
  const { stats } = data;

  return (
    <>
      <div className="dash-stats">
        <StatCard icon={BookOpen} label="Course offerings" value={stats.offerings} hint={`${stats.offeringsPublished} published · ${stats.offeringsUnpublished} not`} to="/offerings" />
        <StatCard icon={CircleAlert} label="Schedule clashes" value={stats.conflicts} hint="Rooms, instructors, students" tone={stats.conflicts ? "red" : "green"} to="/offerings" />
        <StatCard icon={Library} label="Courses" value={stats.courses} hint={`${stats.coursesActive} active in the catalogue`} tone="purple" to="/course-catalogue" />
        <StatCard icon={Users} label="Accounts" value={stats.accounts} hint={`${stats.accountsDeactivated} deactivated`} tone="orange" to="/students" />
      </div>

      <QuickActions
        actions={[
            { to: "/offerings", label: "Course offerings", hint: "Create slots and publish", icon: BookOpen },
            { to: "/course-catalogue", label: "Course catalogue", hint: "Add or edit courses", icon: Library },
            { to: "/terms", label: "Academic terms", hint: "Dates and deadlines", icon: CalendarDays },
            { to: "/students", label: "Student directory", hint: "Activate or deactivate accounts", icon: Users },
          ]}
      />

      <div className="dash-grid">
        <Attention items={data.attention} />

        <Panel title="Seat usage">
          <SeatsChart seats={data.charts.seats} />
        </Panel>


        <Notifications data={data} />
      </div>
    </>
  );
}

function AdvisorView({ data }) {
  const { stats } = data;

  return (
    <>
      <div className="dash-stats">
        <StatCard icon={Users} label="My students" value={stats.myStudents} hint="Assigned to you" to="/advisor/students" />
        <StatCard icon={GraduationCap} label="Advising students" value={stats.advisingStudents} hint="In the whole system" tone="purple" />
        <StatCard icon={Clock} label="Without an advisor" value={stats.studentsWithoutAdvisor} tone={stats.studentsWithoutAdvisor ? "orange" : "green"} />
      </div>

      <QuickActions
        actions={[
            { to: "/advisor/students", label: "Advising students", hint: "Review and approve", icon: Users },
            { to: "/student-preferences", label: "Student preferences", hint: "What students asked for", icon: ClipboardList },
            { to: "/", label: "Student schedules", hint: "Look up any student", icon: CalendarDays },
          ]}
      />

      <div className="dash-grid">
        <Attention items={data.attention} />

        <Panel
          title="My students"
          action={
            <Link to="/advisor/students" className="dash-link">
              View all
            </Link>
          }
        >
          {data.myStudentsPreview.length ? (
            <ul className="dash-people">
              {data.myStudentsPreview.map((s) => (
                <li key={s.studentId}>
                  <span className="dash-avatar">{s.fullName.slice(0, 1)}</span>
                  <div>
                    <strong>{s.fullName}</strong>
                    <span>
                      {s.studentId} · {s.major} · semester {s.semester}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="dash-empty">No students are assigned to you yet.</p>
          )}
        </Panel>

        <Panel title="Schedule status of advising students">
          <StatusChart rows={data.charts.statusDistribution} />
        </Panel>


        <Notifications data={data} />
      </div>
    </>
  );
}

function ClassCard({ slot, label }) {
  return (
    <div className="dash-class">
      <span className={`dash-class-type type-${slot.type.toLowerCase()}`}>{slot.type}</span>

      <div>
        <strong>
          {slot.courseCode} {slot.courseName && `· ${slot.courseName}`}
        </strong>
        <span>
          {label ?? slot.day} · {slot.startTime}–{slot.endTime}
          {slot.room ? ` · ${slot.room}` : ""}
        </span>
      </div>
    </div>
  );
}

function NormalStudentView({ data }) {
  const { stats } = data;
  const scheduled = Boolean(stats.scheduleStatus);

  return (
    <>
      <div className="dash-stats">
        <StatCard icon={CalendarCheck} label="Schedule" value={scheduled ? "Assigned" : "Waiting"} hint={scheduled ? `Lecture group ${stats.groupNumber ?? "—"}${stats.tutorialNumber ? ` · Tutorial ${stats.tutorialNumber}` : ""}` : "Your coordinator assigns it"} tone={scheduled ? "green" : "orange"} to="/" />
        <StatCard icon={BookOpen} label="Courses" value={stats.courses} hint={`${stats.creditHours} credit hours`} to="/courses" />
        <StatCard icon={Layers} label="Classes per week" value={stats.classesPerWeek} tone="purple" />
        <StatCard icon={Clock} label="Days off" value={stats.daysOff.length} hint={stats.daysOff.length ? stats.daysOff.map((d) => d.slice(0, 3)).join(", ") : "—"} tone="green" />
      </div>

      <QuickActions
        actions={[
            { to: "/", label: "My schedule", hint: "The full week", icon: CalendarDays },
            { to: "/courses", label: "Registered courses", hint: "Slots and instructors", icon: BookOpen },
            { to: "/swap-groups", label: "Swap groups", hint: "Move to another group", icon: ArrowLeftRight },
            { to: "/notifications", label: "Notifications", hint: "Messages for you", icon: Bell },
          ]}
      />

      <div className="dash-grid">
        <Attention items={data.attention} />

        <Panel title={`Today · ${data.todayName}`}>
          {data.today.length ? (
            <div className="dash-classes">
              {data.today.map((slot) => (
                <ClassCard key={`${slot.courseCode}${slot.type}${slot.startTime}`} slot={slot} label="Today" />
              ))}
            </div>
          ) : (
            <p className="dash-empty">{scheduled ? "No classes today. Enjoy your day." : "Your schedule will appear here once it is assigned."}</p>
          )}
        </Panel>

        <Panel title="Next class">
          {data.nextClass ? <ClassCard slot={data.nextClass} /> : <p className="dash-empty">Nothing coming up.</p>}
        </Panel>


        <Notifications data={data} />
      </div>
    </>
  );
}

function AdvisingStudentView({ data }) {
  const { stats } = data;

  return (
    <>
      <div className="dash-stats">
        <StatCard icon={WalletCards} label="Wallet" value={`${stats.walletBalance} EGP`} hint="Available balance" tone="green" to="/wallet" />
        <StatCard icon={CalendarCheck} label="Schedule" value={stats.scheduleStatus} tone="purple" to="/" />
        <StatCard icon={SlidersHorizontal} label="Preferences" value={stats.preferencesSubmitted ? "Submitted" : "Not yet"} hint={stats.preferencesSubmitted ? `Updated ${formatDate(stats.preferencesUpdatedAt)}` : "Tell us what you prefer"} tone={stats.preferencesSubmitted ? "green" : "orange"} to="/preferences" />
        <StatCard icon={GraduationCap} label="GPA" value={stats.gpa ?? "—"} hint={stats.academicStanding ?? "Academic standing not set"} to="/my/academic-history" />
      </div>

      <QuickActions
        actions={[
            { to: "/", label: "My schedule", hint: "The full week", icon: CalendarDays },
            { to: "/preferences", label: "Preferences", hint: "Days, times and groups", icon: SlidersHorizontal },
            { to: "/wallet", label: "Wallet", hint: "Balance and top-ups", icon: WalletCards },
            { to: "/my/transcript", label: "Transcript", hint: "Your grades", icon: FileText },
            { to: "/my/extra-hours", label: "Extra hours", hint: "Approved requests and costs", icon: ClipboardList },
          ]}
      />

      <div className="dash-grid">
        <Attention items={data.attention} />

        <Panel title="My advisor">
          {stats.advisor ? (
            <ul className="dash-people">
              <li>
                <span className="dash-avatar">{stats.advisor.fullName.slice(0, 1)}</span>
                <div>
                  <strong>{stats.advisor.fullName}</strong>
                  <span>{stats.advisor.email}</span>
                </div>
              </li>
            </ul>
          ) : (
            <p className="dash-empty">No advisor has been assigned to you yet.</p>
          )}

          {stats.advisingDeadline && <p className="dash-note">Advising deadline: {formatDate(stats.advisingDeadline)}</p>}
        </Panel>


        <Notifications data={data} />
      </div>
    </>
  );
}

/* ------------------------------------------------------------ page */

function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      setData(await getMyDashboard());
    } catch (err) {
      setError(err.response?.data?.message || "The dashboard could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  let view = null;

  if (data) {
    if (data.role === "coordinator") view = <CoordinatorView data={data} />;
    else if (data.role === "administrator") view = <AdministratorView data={data} />;
    else if (data.role === "advisor") view = <AdvisorView data={data} />;
    else if (data.studentType === "advising") view = <AdvisingStudentView data={data} />;
    else view = <NormalStudentView data={data} />;
  }

  return (
    <div className="dashboard">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Dashboard</p>
          <h1>
            {greeting()}, {greetingName(user)}
          </h1>
        </div>

        <button type="button" className="button secondary" onClick={load} disabled={loading}>
          <RefreshCw size={16} className={loading ? "spin" : ""} /> Refresh
        </button>
      </div>

      {error && (
        <div className="error-card" role="alert">
          <CircleAlert size={20} />
          <div>
            <strong>Something went wrong</strong>
            <span>{error}</span>
          </div>
          <button type="button" className="button secondary" onClick={load}>
            Try again
          </button>
        </div>
      )}

      {!data && loading && (
        <div className="dash-skeleton" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} />
          ))}
        </div>
      )}

      {data && (
        <>
          <TermBanner term={data.term} />
          {view}
        </>
      )}
    </div>
  );
}

export default Dashboard;
