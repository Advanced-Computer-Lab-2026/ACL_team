import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Award, CircleAlert, Clock, GraduationCap, MessageSquare, RefreshCw, Send } from "lucide-react";

import ExplainedButton from "../components/ExplainedButton.jsx";
import { errorText, formatDate } from "../components/GraduationPlanParts.jsx";
import { Stars, TutorCourseList, formatDay } from "../components/PeerTutoringParts.jsx";
import TutoringFind from "../components/TutoringFind.jsx";
import TutoringSessions from "../components/TutoringSessions.jsx";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { applyToTutor, getMyTutorContext } from "../services/peerTutoringService.js";

/*
| Sprint 3 - Peer tutoring (student)
| Tabs: finding and booking a tutor (flow steps 3 and 5), this student's sessions
| as a learner or tutor (step 5), and becoming a tutor (step 1).
*/

const TABS = [
  { id: "find", label: "Find a tutor" },
  { id: "sessions", label: "My sessions" },
  { id: "tutor", label: "Become a tutor" },
];
const INTRO_MAX = 600;
// The document type key in the official documents catalogue (backend/seed/documents/catalogue.js)
const TUTORING_CERTIFICATE = "peer-tutoring-certificate";

// Flow step 7: the hours logged from completed sessions and the latest ratings
function TutorRecord({ record }) {
  return (
    <section className="gp-card">
      <h2>
        <Clock size={18} /> Your tutoring record
      </h2>
      <dl className="gp-facts">
        <div>
          <dt>Completed sessions</dt>
          <dd>{record.sessions}</dd>
        </div>
        <div>
          <dt>Hours tutored</dt>
          <dd>{record.hours}</dd>
        </div>
        <div>
          <dt>Average rating</dt>
          <dd>{record.rating ? `${record.rating} / 5 (${record.ratings} ${record.ratings === 1 ? "rating" : "ratings"})` : "No ratings yet"}</dd>
        </div>
        <div>
          <dt>Missed sessions</dt>
          <dd>{record.noShows}</dd>
        </div>
      </dl>

      {record.recent.length > 0 && (
        <>
          <h3 className="pt-section-title">Latest sessions</h3>
          <ul className="pt-suggestions">
            {record.recent.map((s) => (
              <li key={s.id}>
                <div>
                  <strong>{s.courseCode}</strong> <span className="gp-muted">· {formatDay(s.date)} with {s.learner}</span>
                  {s.comment && <div className="gp-muted">"{s.comment}"</div>}
                </div>
                {s.rating ? <Stars value={s.rating} size={16} /> : <span className="gp-muted">Not rated yet</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      {/* Feature 4 (official documents): a certificate of the hours and courses above */}
      {record.sessions > 0 && (
        <div className="gp-actions">
          <span className="gp-muted">Need proof of your tutoring? The coordinator reviews the certificate before it is issued.</span>
          <Link className="button secondary" to={`/documents/${TUTORING_CERTIFICATE}/request`}>
            <Award size={15} /> Request a tutoring certificate
          </Link>
        </div>
      )}
    </section>
  );
}

// Flow step 1: the courses this student may tutor, the application form and its status
function BecomeTutor() {
  const toast = useToast();
  const confirm = useConfirm();

  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState([]);
  const [intro, setIntro] = useState("");
  const [hours, setHours] = useState(3);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const result = await getMyTutorContext();
      setData(result);
      if (result.profile) {
        setIntro((current) => current || result.profile.intro);
        setHours(result.profile.requestedHours);
      }
    } catch (err) {
      setError(errorText(err, "Your tutoring information could not be loaded."));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Courses already pending or approved can't be chosen again; rejected ones can
  const taken = useMemo(() => {
    const map = new Map();
    for (const course of data?.profile?.courses ?? []) {
      if (course.status !== "Rejected") map.set(course.code, course.status);
    }
    return map;
  }, [data]);

  function toggle(code) {
    setSelected((current) => (current.includes(code) ? current.filter((c) => c !== code) : [...current, code]));
  }

  async function submit(event) {
    event.preventDefault();
    const confirmed = await confirm({
      title: "Send your tutor application?",
      message: `The coordinator will review ${selected.join(", ")} and set your weekly hours.`,
      confirmLabel: "Send application",
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const result = await applyToTutor({ courseCodes: selected, intro, weeklyHours: Number(hours) });
      toast.success(result.message, "Application sent");
      setSelected([]);
      await load();
    } catch (err) {
      toast.error(errorText(err, "Your application could not be sent."), "Could not send");
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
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
    );
  }

  if (!data) return <p className="gp-empty">Loading...</p>;

  const { eligibility, rules, profile, record } = data;
  const open = eligibility.eligibleCourses.filter((c) => !taken.has(c.code));
  const disabledReason = !selected.length
    ? "Choose at least one course to tutor."
    : !intro.trim()
      ? "Write a short introduction for learners first."
      : null;

  return (
    <>
      {profile && (
        <section className="gp-card">
          <div className="pt-person-head">
            <h2>
              <GraduationCap size={18} /> Your application
            </h2>
            <span className="gp-muted">
              {profile.maxHours
                ? `Weekly limit set by the coordinator: ${profile.maxHours} hours`
                : `You offered ${profile.requestedHours} hours a week`}
            </span>
          </div>
          <TutorCourseList courses={profile.courses} />
        </section>
      )}

      {profile?.followUp && (
        <section className="gp-card">
          <h2>
            <MessageSquare size={18} /> Message from the coordinator
          </h2>
          <div className="gp-decision">
            <small>Sent on {formatDate(profile.followUp.sentAt)} about your recent ratings</small>
            <p>{profile.followUp.note}</p>
          </div>
        </section>
      )}

      {record && <TutorRecord record={record} />}

      <section className="gp-card">
        <h2>
          <Send size={18} /> {profile ? "Apply for more courses" : "Apply to tutor"}
        </h2>
        <p className="gp-muted">
          You can tutor courses you passed with a grade of {rules.grades.at(-1)} or better, if your GPA is{" "}
          {rules.maxGpa.toFixed(2)} or better. The coordinator approves each course.
        </p>

        {!eligibility.allowed ? (
          <div className="gp-check problems">
            <CircleAlert size={18} />
            <ul>
              {eligibility.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        ) : (
          <form className="gp-exit-form" onSubmit={submit}>
            {open.length === 0 ? (
              <p className="gp-muted">You have already applied for every course you can tutor.</p>
            ) : (
              <div className="pt-choices" role="group" aria-label="Courses you can tutor">
                {open.map((course) => {
                  const checked = selected.includes(course.code);
                  return (
                    <label key={course.code} className={`pt-choice${checked ? " checked" : ""}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggle(course.code)} />
                      <span>
                        <strong>{course.code}</strong>
                        <small className="gp-muted">
                          {course.name} · your grade {course.grade}
                        </small>
                        {course.invited && <small className="pt-invited">Invited by the coordinator</small>}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            {open.length > 0 && (
              <>
                <label className="gp-note">
                  Introduction for learners
                  <textarea
                    value={intro}
                    rows={3}
                    maxLength={INTRO_MAX}
                    placeholder="For example: I enjoy explaining recursion and can help with exam preparation."
                    onChange={(e) => setIntro(e.target.value)}
                  />
                </label>
                <label className="gp-note pt-hours">
                  Hours per week
                  <select value={hours} onChange={(e) => setHours(e.target.value)}>
                    {Array.from({ length: rules.hours.max - rules.hours.min + 1 }, (_, i) => rules.hours.min + i).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="gp-actions">
                  <span />
                  <ExplainedButton
                    type="submit"
                    className="button primary"
                    busy={busy}
                    disabledReason={disabledReason}
                    warningTitle="Not ready to send"
                  >
                    <Send size={15} /> {busy ? "Sending..." : "Send application"}
                  </ExplainedButton>
                </div>
              </>
            )}
          </form>
        )}
      </section>
    </>
  );
}

function PeerTutoring() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === searchParams.get("tab")) ? searchParams.get("tab") : TABS[0].id;
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className="gp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Student</p>
          <h1>Peer tutoring</h1>
          <p className="page-description">
            Get help from students who did well in a course, or help others in courses you did well in.
          </p>
        </div>

        <button type="button" className="button secondary" onClick={() => setRefreshKey((k) => k + 1)}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>

      {TABS.length > 1 && (
        <div className="acad-switch" role="tablist" aria-label="Peer tutoring">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={tab === t.id ? "active" : ""}
              onClick={() => setSearchParams({ tab: t.id })}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {tab === "find" && <TutoringFind key={refreshKey} onBooked={() => setSearchParams({ tab: "sessions" })} />}
      {tab === "sessions" && <TutoringSessions refreshKey={refreshKey} />}
      {tab === "tutor" && <BecomeTutor key={refreshKey} />}
    </div>
  );
}

export default PeerTutoring;
