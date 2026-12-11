import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarCheck, CircleAlert, ClipboardList, Lightbulb, Search, Send, Star, Users, X } from "lucide-react";

import ExplainedButton from "./ExplainedButton.jsx";
import { errorText } from "./GraduationPlanParts.jsx";
import { AssignmentProgress, formatDay } from "./PeerTutoringParts.jsx";
import { useConfirm, useToast } from "./feedbackContext.js";
import { bookSession, getMyAssignments, getMySuggestions, getTutorAvailability, getTutors } from "../services/peerTutoringService.js";

/*
| Sprint 3 - Peer tutoring
| Flow step 3: suggested courses (failed or repeating) and browsing tutors.
| Flow step 4: tutoring the student's advisor assigned, with the progress.
| Flow step 5: the free times of a tutor and this student together, and booking one.
*/

const TOPIC_MAX = 300;

// Step 5: the shared free times for one tutor and course, and the request form
function BookingPanel({ tutor, courseCode, onClose, onBooked }) {
  const toast = useToast();
  const confirm = useConfirm();

  const [course, setCourse] = useState(courseCode || tutor.courses[0].code);
  const [availability, setAvailability] = useState(null);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState(null);
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    setAvailability(null);
    setChoice(null);
    try {
      setAvailability(await getTutorAvailability(tutor.id, course));
    } catch (err) {
      setError(errorText(err, "The tutor's free times could not be loaded."));
    }
  }, [tutor.id, course]);

  useEffect(() => {
    load();
  }, [load]);

  async function submit(event) {
    event.preventDefault();
    const confirmed = await confirm({
      title: "Send this tutoring request?",
      message: `${tutor.fullName} will be asked for a ${course} session on ${formatDay(choice.date)}, ${choice.start}-${choice.end}.`,
      confirmLabel: "Send request",
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const result = await bookSession({ tutorId: tutor.id, courseCode: course, date: choice.date, period: choice.period, topic });
      toast.success(result.message, "Request sent");
      onBooked();
    } catch (err) {
      toast.error(errorText(err, "The request could not be sent."), "Could not book");
      await load();
    } finally {
      setBusy(false);
    }
  }

  // The day whose periods are shown: the one clicked, else the first day with a free period
  const [day, setDay] = useState(null);
  const days = availability?.days ?? [];
  const shownDay = days.find((d) => d.date === day) ?? days.find((d) => d.periods.some((p) => p.free)) ?? days[0];

  return (
    <div className="gp-exit-form">
      <div className="pt-person-head">
        <h3 className="pt-section-title">
          <CalendarCheck size={16} /> Book {tutor.fullName}
        </h3>
        <button type="button" className="button secondary" onClick={onClose}>
          <X size={15} /> Close
        </button>
      </div>

      {tutor.courses.length > 1 && (
        <label className="gp-note pt-hours">
          Course
          <select value={course} onChange={(e) => setCourse(e.target.value)}>
            {tutor.courses.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
          </select>
        </label>
      )}

      <p className="gp-muted">
        Only times when neither of you has a class or another session are shown as free. Each session is one period (
        {availability?.sessionHours ?? 1.5} hours) and must be booked at least {availability?.minNoticeHours ?? 2} hours ahead.
      </p>

      {error && <p className="gp-empty">{error}</p>}
      {!availability && !error && <p className="gp-empty">Loading free times...</p>}

      {availability && (
        <div className="pt-slots">
          <div className="pt-days" role="tablist" aria-label="Choose a day">
            {availability.days.map((day) => {
              const free = day.periods.filter((p) => p.free).length;
              const [weekday, ...date] = formatDay(day.date).split(" ");
              const active = shownDay?.date === day.date;
              return (
                <button
                  key={day.date}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`pt-day${active ? " active" : ""}${free ? "" : " full"}${choice?.date === day.date ? " chosen" : ""}`}
                  onClick={() => setDay(day.date)}
                >
                  <span className="pt-day-name">{weekday}</span>
                  <span className="pt-day-date">{date.join(" ")}</span>
                  <span className="pt-day-free">{free ? `${free} free` : "Full"}</span>
                </button>
              );
            })}
          </div>

          {shownDay && (
            <div className="pt-day-slots" role="tabpanel" aria-label={formatDay(shownDay.date)}>
              {shownDay.periods.map((p) => {
                const selected = choice?.date === shownDay.date && choice?.period === p.period;
                const time = `${p.start}-${p.end}`;
                return p.free ? (
                  <button
                    key={p.period}
                    type="button"
                    className={`pt-slot${selected ? " selected" : ""}`}
                    aria-pressed={selected}
                    onClick={() => setChoice({ date: shownDay.date, ...p })}
                  >
                    <span className="pt-slot-time">{time}</span>
                    {selected ? "Selected" : "Free"}
                  </button>
                ) : (
                  <div key={p.period} className="pt-slot" title={p.reason}>
                    <span className="pt-slot-time">{time}</span>
                    {p.reason}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {availability && (
        <form className="gp-exit-form" onSubmit={submit}>
          <label className="gp-note">
            What would you like help with?
            <textarea
              value={topic}
              rows={2}
              maxLength={TOPIC_MAX}
              placeholder="For example: recursion and the midterm practice sheet"
              onChange={(e) => setTopic(e.target.value)}
            />
          </label>
          <div className="gp-actions">
            <span className="gp-muted">{choice ? `${formatDay(choice.date)}, ${choice.start}-${choice.end}` : "No time chosen yet"}</span>
            <ExplainedButton
              type="submit"
              className="button primary"
              busy={busy}
              disabledReason={!choice ? "Choose a free time first." : !topic.trim() ? "Write what you would like help with." : null}
              warningTitle="Not ready to send"
            >
              <Send size={15} /> {busy ? "Sending..." : "Send request"}
            </ExplainedButton>
          </div>
        </form>
      )}
    </div>
  );
}

// One tutor as a row of the tutors card; booking opens inside the row
function TutorRow({ tutor, courseFilter, booking, onBook, onClose, onBooked }) {
  const { stats } = tutor;
  const initials = tutor.fullName
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("");

  return (
    <li className={`pt-tutor${booking ? " open" : ""}`}>
      <div className="pt-tutor-row">
        <span className="pt-avatar" aria-hidden="true">
          {initials}
        </span>

        <div className="pt-tutor-main">
          <div className="pt-tutor-name">
            <strong>{tutor.fullName}</strong>
            <span className="gp-muted">
              {tutor.major}
              {tutor.currentSemester ? `, semester ${tutor.currentSemester}` : ""} · up to {tutor.sessionsPerWeek}{" "}
              {tutor.sessionsPerWeek === 1 ? "session" : "sessions"} a week
            </span>
          </div>
          {tutor.intro && <p className="pt-tutor-intro">{tutor.intro}</p>}
          <div className="pt-tutor-meta">
            {tutor.courses.map((c) => (
              <span key={c.code} className="pt-chip" title={c.name}>
                {c.code} <small>grade {c.grade}</small>
              </span>
            ))}
            <span className="pt-tutor-stat">
              <Users size={14} /> {stats.sessions} {stats.sessions === 1 ? "session" : "sessions"}
            </span>
            <span className="pt-tutor-stat">
              <Star size={14} /> {stats.rating ? `${stats.rating} / 5 (${stats.ratings})` : "No ratings yet"}
            </span>
          </div>
        </div>

        {!booking && (
          <button type="button" className="button primary pt-tutor-book" onClick={onBook}>
            <CalendarCheck size={15} /> Book
          </button>
        )}
      </div>

      {booking && <BookingPanel tutor={tutor} courseCode={courseFilter} onClose={onClose} onBooked={onBooked} />}
    </li>
  );
}

function TutoringFind({ onBooked }) {
  const [suggestions, setSuggestions] = useState([]);
  const [data, setData] = useState({ tutors: [], courses: [] });
  const [course, setCourse] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [bookingId, setBookingId] = useState(null);

  const [assignments, setAssignments] = useState([]);
  const listRef = useRef(null);

  // Shows the tutors of one course and scrolls down to them
  function showCourse(code) {
    setCourse(code);
    setSearch("");
    listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  useEffect(() => {
    getMySuggestions()
      .then(setSuggestions)
      .catch(() => setSuggestions([]));
    getMyAssignments()
      .then(setAssignments)
      .catch(() => setAssignments([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await getTutors({ course, q: search.trim() }));
    } catch (err) {
      setError(errorText(err, "Tutors could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [course, search]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  return (
    <>
      {assignments.length > 0 && (
        <section className="gp-card">
          <h2>
            <ClipboardList size={18} /> From your advisor
          </h2>
          <p className="gp-muted">Tutoring your advisor asked you to attend. Completed sessions in the course count automatically.</p>
          {assignments.map((a) => (
            <article key={a.id} className={`gp-exit status-${a.state === "Completed" ? "approved" : a.state === "Overdue" ? "rejected" : "pending"}`}>
              <AssignmentProgress assignment={a} />
              {a.active && (
                <div className="gp-actions">
                  <span />
                  <button type="button" className="button secondary" onClick={() => showCourse(a.course.code)}>
                    <Search size={15} /> Find a {a.course.code} tutor
                  </button>
                </div>
              )}
            </article>
          ))}
        </section>
      )}

      {suggestions.length > 0 && (
        <section className="gp-card">
          <h2>
            <Lightbulb size={18} /> Suggested for you
          </h2>
          <p className="gp-muted">Courses you failed or are repeating. A tutor who did well in them can help.</p>
          <ul className="pt-suggestions">
            {suggestions.map((s) => (
              <li key={s.code}>
                <div>
                  <strong>{s.code}</strong> {s.name && <span className="gp-muted">· {s.name}</span>}
                  <div className="gp-muted">{s.reason}</div>
                </div>
                {s.tutors > 0 ? (
                  <button type="button" className="button secondary" onClick={() => showCourse(s.code)}>
                    {s.tutors} {s.tutors === 1 ? "tutor" : "tutors"} available
                  </button>
                ) : (
                  <span className="gp-muted">No tutors yet</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Search, course filter and the tutors, all in one card */}
      <section className="gp-card pt-find-list" ref={listRef} aria-labelledby="pt-tutors-title">
        <div className="pt-finder-head">
          <h2 id="pt-tutors-title">
            <Users size={18} /> Tutors
          </h2>
          {!loading && !error && (
            <span className="gp-muted">
              {data.tutors.length} {data.tutors.length === 1 ? "tutor" : "tutors"}
              {course ? ` for ${course}` : ""}
            </span>
          )}
        </div>

        <div className="pt-finder-tools">
          <div className="search-field pt-search">
            <Search size={18} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by tutor name or course..."
              aria-label="Search tutors"
            />
          </div>
          <select value={course} onChange={(e) => setCourse(e.target.value)} aria-label="Course">
            <option value="">All courses</option>
            {data.courses.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} · {c.name}
              </option>
            ))}
          </select>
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

        {data.tutors.length > 0 && (
          <ul className="pt-tutor-list">
            {data.tutors.map((tutor) => (
              <TutorRow
                key={tutor.id}
                tutor={tutor}
                courseFilter={course}
                booking={bookingId === tutor.id}
                onBook={() => setBookingId(tutor.id)}
                onClose={() => setBookingId(null)}
                onBooked={() => {
                  setBookingId(null);
                  onBooked();
                }}
              />
            ))}
          </ul>
        )}

        {!loading && !error && data.tutors.length === 0 && (
          <p className="gp-empty">{course || search ? "No tutors match your search." : "There are no tutors yet."}</p>
        )}
      </section>
    </>
  );
}

export default TutoringFind;
