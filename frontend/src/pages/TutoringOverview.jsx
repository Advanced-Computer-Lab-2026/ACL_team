import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  BookOpen,
  CircleAlert,
  ClipboardList,
  Clock,
  HandHelping,
  Mail,
  RefreshCw,
  Star,
  TrendingUp,
  Trophy,
  UserPlus,
  UserX,
  X,
} from "lucide-react";

import Pager, { usePaged } from "../components/Pager.jsx";
import { errorText, formatDate } from "../components/GraduationPlanParts.jsx";
import { TutorStatus } from "../components/PeerTutoringParts.jsx";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { getTutorCandidates, getTutoringOverview, inviteTutor } from "../services/peerTutoringService.js";

/*
| Sprint 3 - Peer tutoring, flow step 8 (Coordinator)
| Demand vs supply per course, inviting strong students to tutor where tutors
| are missing, the top tutors, and how students who attended tutoring did.
*/

const STATE_TONE = { "No tutors": "rejected", Short: "pending", Covered: "approved", "No demand": "cancelled" };
const COURSE_FILTERS = ["Needs tutors", "All"];

// The same stat card as the dashboard
function StatCard({ icon: Icon, label, value, hint, tone = "blue", to }) {
  const body = (
    <>
      <span className={`dash-stat-icon tone-${tone}`}>
        <Icon size={20} />
      </span>
      <div className="dash-stat-text">
        <span className="dash-stat-label">{label}</span>
        <strong className="dash-stat-value">{value}</strong>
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

function Bar({ label, value, suffix = "", tone = "blue", max = 100 }) {
  const width = value === null ? 0 : Math.min(100, Math.round((value / max) * 100));
  return (
    <div className="dash-bar">
      <div className="dash-bar-top">
        <span>{label}</span>
        <strong>{value === null ? "—" : `${value}${suffix}`}</strong>
      </div>
      <div className="dash-bar-track" role="presentation">
        <div className={`dash-bar-fill tone-${tone}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

// Recruiting: strong students who could tutor the chosen course
function InvitePanel({ courseCode, onClose, onInvited }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await getTutorCandidates(courseCode));
    } catch (err) {
      setError(errorText(err, "Candidates could not be loaded."));
    }
  }, [courseCode]);

  useEffect(() => {
    setData(null);
    load();
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [load]);

  async function invite(candidate) {
    const confirmed = await confirm({
      title: `Invite ${candidate.fullName} to tutor ${courseCode}?`,
      message: `${candidate.fullName} got ${candidate.grade} in ${courseCode} and will be notified with a link to apply.`,
      confirmLabel: "Send invitation",
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const result = await inviteTutor(candidate.id, courseCode);
      toast.success(result.message, "Invited");
      onInvited?.();
    } catch (err) {
      toast.error(errorText(err, "The invitation could not be sent."), "Could not invite");
    } finally {
      await load();
      setBusy(false);
    }
  }

  return (
    <section className="gp-card" ref={ref}>
      <div className="pt-person-head">
        <h2>
          <UserPlus size={18} /> Invite students to tutor {courseCode}
          {data?.course.name ? ` · ${data.course.name}` : ""}
        </h2>
        <button type="button" className="button secondary" onClick={onClose}>
          <X size={15} /> Close
        </button>
      </div>
      <p className="gp-muted">
        Students with an A or B in the course and a GPA of 2.50 or better, who have not applied to tutor it. Best grade first.
      </p>

      {error && <p className="gp-empty">{error}</p>}
      {!data && !error && <p className="gp-empty">Loading...</p>}
      {data && data.candidates.length === 0 && <p className="gp-empty">No other students qualify to tutor {courseCode} right now.</p>}

      {data && data.candidates.length > 0 && (
        <div className="courses-table-wrap">
          <table className="courses-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Grade</th>
                <th>GPA</th>
                <th>Semester</th>
                <th aria-label="Action" />
              </tr>
            </thead>
            <tbody>
              {data.candidates.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.fullName}</strong>
                    <div className="gp-muted">
                      {c.studentId} · {c.email}
                    </div>
                  </td>
                  <td>{c.grade}</td>
                  <td>{c.gpa?.toFixed(2)}</td>
                  <td>
                    {c.major}
                    {c.currentSemester ? `, ${c.currentSemester}` : ""}
                  </td>
                  <td>
                    {c.invitedAt ? (
                      <span className="gp-muted">Invited {formatDate(c.invitedAt)}</span>
                    ) : (
                      <button type="button" className="button primary" disabled={busy} onClick={() => invite(c)}>
                        <Mail size={15} /> Invite
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ImpactGroup({ title, group, tone }) {
  return (
    <div className="pt-impact-group">
      <h3 className="pt-section-title">{title}</h3>
      <p className="pt-impact-count">
        {group.students} {group.students === 1 ? "student" : "students"}
      </p>
      <div className="dash-bars">
        <Bar label="Passed the retake" value={group.passRate} suffix="%" tone={tone} />
      </div>
      <p className="gp-muted">
        Average grade points on the retake: <strong>{group.averageGradePoints ?? "—"}</strong>
      </p>
    </div>
  );
}

function TutoringOverview() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState(COURSE_FILTERS[0]);
  const [inviteFor, setInviteFor] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await getTutoringOverview());
    } catch (err) {
      setError(errorText(err, "The tutoring overview could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const courses = useMemo(
    () => (data?.courses ?? []).filter((c) => filter === "All" || ["No tutors", "Short"].includes(c.state)),
    [data, filter]
  );
  const paged = usePaged(courses, 10, filter);

  const t = data?.totals;

  return (
    <div className="gp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Coordinator</p>
          <h1>Tutoring overview</h1>
          <p className="page-description">
            Tutor demand, top tutors and tutoring results.
          </p>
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

      {!data && !error && <p className="gp-empty">Loading...</p>}

      {data && (
        <>
          <div className="dash-stats">
            <StatCard
              icon={HandHelping}
              label="Approved tutors"
              value={t.tutors}
              hint={`${t.coursesWithoutTutors} ${t.coursesWithoutTutors === 1 ? "course" : "courses"} with demand but no tutor`}
              tone={t.coursesWithoutTutors ? "orange" : "green"}
            />
            <StatCard
              icon={ClipboardList}
              label="Pending applications"
              value={t.pendingApplications}
              hint="Waiting for your review"
              tone="purple"
              to="/tutoring/applications"
            />
            <StatCard icon={Clock} label="Hours tutored" value={t.hours} hint={`${t.completedSessions} completed sessions`} />
            <StatCard
              icon={Star}
              label="Average rating"
              value={t.rating ? `${t.rating} / 5` : "—"}
              hint={`${t.ratings} ${t.ratings === 1 ? "rating" : "ratings"}`}
              tone="green"
            />
            <StatCard
              icon={UserX}
              label="No-show rate"
              value={t.noShowRate === null ? "—" : `${t.noShowRate}%`}
              hint="Of sessions that were due"
              tone={t.noShowRate > 15 ? "red" : "blue"}
            />
            <StatCard icon={BookOpen} label="Advisor assignments" value={t.activeAssignments} hint={`${t.openRequests} requests waiting for tutors`} />
          </div>

          <section className="gp-card">
            <div className="pt-person-head">
              <h2>
                <TrendingUp size={18} /> Demand and supply by course
              </h2>
              <div className="acad-switch" role="tablist" aria-label="Filter courses">
                {COURSE_FILTERS.map((name) => (
                  <button
                    key={name}
                    type="button"
                    role="tab"
                    aria-selected={filter === name}
                    className={filter === name ? "active" : ""}
                    onClick={() => setFilter(name)}
                  >
                    {name}{" "}
                    <span>
                      {name === "All" ? data.courses.length : data.courses.filter((c) => ["No tutors", "Short"].includes(c.state)).length}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <p className="gp-muted">
              Students needing help failed the course and have not passed it since. A course is short of tutors with more than{" "}
              {data.rules.studentsPerTutor} such students per approved tutor.
            </p>

            {courses.length === 0 ? (
              <p className="gp-empty">Every course with demand has enough tutors.</p>
            ) : (
              <div className="courses-table-wrap">
                <table className="courses-table">
                  <thead>
                    <tr>
                      <th>Course</th>
                      <th>Needing help</th>
                      <th>Assigned by advisors</th>
                      <th>Tutors</th>
                      <th>Per tutor</th>
                      <th>Status</th>
                      <th aria-label="Action" />
                    </tr>
                  </thead>
                  <tbody>
                    {paged.rows.map((c) => (
                      <tr key={c.code}>
                        <td>
                          <strong>{c.code}</strong>
                          <div className="gp-muted">{c.name}</div>
                        </td>
                        <td>
                          {c.needing}
                          {c.repeating ? <div className="gp-muted">{c.repeating} repeating now</div> : null}
                        </td>
                        <td>{c.assignments}</td>
                        <td>
                          {c.tutors}
                          {c.pending ? <div className="gp-muted">+{c.pending} pending</div> : null}
                        </td>
                        <td>{c.perTutor ?? "—"}</td>
                        <td>
                          <TutorStatus status={STATE_TONE[c.state]} label={c.state} />
                        </td>
                        <td>
                          <button type="button" className="button secondary" onClick={() => setInviteFor(c.code)}>
                            <UserPlus size={15} /> Invite
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager paged={paged} noun="courses" />
          </section>

          {inviteFor && <InvitePanel key={inviteFor} courseCode={inviteFor} onClose={() => setInviteFor(null)} />}

          <section className="gp-card">
            <h2>
              <Trophy size={18} /> Top tutors
            </h2>
            {data.topTutors.length === 0 ? (
              <p className="gp-empty">No tutoring sessions have been completed yet.</p>
            ) : (
              <div className="courses-table-wrap">
                <table className="courses-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Tutor</th>
                      <th>Courses</th>
                      <th>Hours</th>
                      <th>Sessions</th>
                      <th>Learners</th>
                      <th>Rating</th>
                      <th>Missed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topTutors.map((tutor, index) => (
                      <tr key={tutor.id}>
                        <td>{index + 1}</td>
                        <td>
                          <strong>{tutor.fullName}</strong>
                          <div className="gp-muted">{tutor.studentId}</div>
                          {tutor.flagged && <TutorStatus status="rejected" label="Low ratings" />}
                        </td>
                        <td>{tutor.courses.join(", ")}</td>
                        <td>{tutor.hours}</td>
                        <td>{tutor.sessions}</td>
                        <td>{tutor.learners}</td>
                        <td>{tutor.rating ? `${tutor.rating} / 5 (${tutor.ratings})` : "—"}</td>
                        <td>{tutor.missed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="gp-card">
            <h2>
              <TrendingUp size={18} /> Impact on retakes
            </h2>
            <p className="gp-muted">
              Students who failed a course and later took it again. Those who completed a tutoring session in the course
              between the two attempts are compared with those who did not. Lower grade points are better.
            </p>
            {data.impact.attended.students === 0 ? (
              <p className="gp-empty">No student has retaken a course after tutoring yet.</p>
            ) : (
              <>
                <div className="pt-impact">
                  <ImpactGroup title="Attended tutoring" group={data.impact.attended} tone="green" />
                  <ImpactGroup title="Did not attend" group={data.impact.notAttended} tone="orange" />
                </div>
                <div className="courses-table-wrap">
                  <table className="courses-table">
                    <thead>
                      <tr>
                        <th>Course</th>
                        <th>With tutoring</th>
                        <th>Passed</th>
                        <th>Avg. grade points</th>
                        <th>Without tutoring</th>
                        <th>Passed</th>
                        <th>Avg. grade points</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.impact.courses.map((c) => (
                        <tr key={c.code}>
                          <td>
                            <strong>{c.code}</strong>
                          </td>
                          <td>{c.attended.students}</td>
                          <td>{c.attended.passRate ?? "—"}%</td>
                          <td>{c.attended.averageGradePoints ?? "—"}</td>
                          <td>{c.notAttended.students}</td>
                          <td>{c.notAttended.passRate === null ? "—" : `${c.notAttended.passRate}%`}</td>
                          <td>{c.notAttended.averageGradePoints ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default TutoringOverview;
