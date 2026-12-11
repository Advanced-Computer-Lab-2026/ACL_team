import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, CircleAlert, RefreshCw, Search, X } from "lucide-react";

import Pager, { usePaged } from "../components/Pager.jsx";
import { errorText } from "../components/GraduationPlanParts.jsx";
import { TutorCourseList, TutorStatus } from "../components/PeerTutoringParts.jsx";
import TutoringAttention from "../components/TutoringAttention.jsx";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { decideTutorCourse, getTutorApplications, setTutorHours } from "../services/peerTutoringService.js";

/*
| Sprint 3 - Peer tutoring, flow step 2
| The Coordinator approves or rejects each course a student applied to tutor,
| seeing the grade the system checked, and sets the tutor's weekly hours.
*/

const STATUS_FILTERS = ["All", "Pending", "Approved", "Rejected"];
const NOTE_MAX = 500;
const hourOptions = (max) => Array.from({ length: max }, (_, i) => i + 1);

// Approve or reject one pending course. The first approval also sets the weekly limit.
function CourseDecision({ application, course, busy, onDecide }) {
  const [note, setNote] = useState("");
  const [maxHours, setMaxHours] = useState(application.maxHours ?? application.requestedHours);
  const firstApproval = !application.maxHours;

  return (
    <div className="pt-inline-form">
      <label className="gp-note">
        Note {firstApproval ? "" : "(required to reject)"}
        <input
          value={note}
          maxLength={NOTE_MAX}
          placeholder="Required when rejecting"
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {firstApproval && (
        <label className="gp-note pt-hours">
          Weekly limit
          <select value={maxHours} onChange={(e) => setMaxHours(Number(e.target.value))}>
            {hourOptions(application.requestedHours).map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? "hour" : "hours"}
              </option>
            ))}
          </select>
        </label>
      )}
      <button type="button" className="button reject" disabled={busy} onClick={() => onDecide(application, course, "reject", note, maxHours)}>
        <X size={15} /> Reject
      </button>
      <button type="button" className="button approve" disabled={busy} onClick={() => onDecide(application, course, "approve", note, maxHours)}>
        <Check size={15} /> Approve
      </button>
    </div>
  );
}

// The status shown on the closed row: what still needs a decision comes first
function summaryStatus(courses) {
  const pending = courses.filter((c) => c.status === "Pending").length;
  if (pending) return { status: "Pending", label: `${pending} pending` };
  if (courses.some((c) => c.status === "Approved")) return { status: "Approved", label: "Approved" };
  return { status: "Rejected", label: "Rejected" };
}

// One application: a row with the student's name and ID that opens to the details and the decisions
function ApplicationCard({ application, open, onToggle, busy, onDecide, onHours }) {
  const { student } = application;
  const summary = summaryStatus(application.courses);
  const bodyId = `tutor-app-${application.id}`;

  return (
    <article className={`gp-card pt-app${open ? " open" : ""}`}>
      <button type="button" className="pt-app-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => onToggle(application.id)}>
        <span className="pt-app-name">
          <strong>{student.fullName}</strong>
          <span className="gp-muted">{student.studentId}</span>
        </span>
        <TutorStatus status={summary.status} label={summary.label} />
        <ChevronDown size={18} className="pt-app-chevron" aria-hidden="true" />
      </button>

      {open && (
      <div className="pt-app-body" id={bodyId}>
      <div className="pt-person-head">
        <span className="gp-muted">{student.email}</span>
        {application.maxHours && (
          <label className="gp-note pt-hours">
            Weekly limit
            <select value={application.maxHours} disabled={busy} onChange={(e) => onHours(application, Number(e.target.value))}>
              {hourOptions(application.requestedHours).map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "hour" : "hours"}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <dl className="gp-facts">
        <div>
          <dt>Major</dt>
          <dd>
            {student.major ?? "—"}
            {student.currentSemester ? `, semester ${student.currentSemester}` : ""}
          </dd>
        </div>
        <div>
          <dt>GPA</dt>
          <dd>{typeof student.gpa === "number" ? student.gpa.toFixed(2) : "—"}</dd>
        </div>
        <div>
          <dt>Hours offered</dt>
          <dd>{application.requestedHours} a week</dd>
        </div>
      </dl>

      {application.intro && (
        <p>
          <small className="gp-muted">Introduction</small>
          <br />
          {application.intro}
        </p>
      )}

      <TutorCourseList
        courses={application.courses}
        renderActions={(course) =>
          course.status === "Pending" && <CourseDecision application={application} course={course} busy={busy} onDecide={onDecide} />
        }
      />
      </div>
      )}
    </article>
  );
}

function TutorApplications() {
  const toast = useToast();
  const confirm = useConfirm();

  const [applications, setApplications] = useState([]);
  const [statusFilter, setStatusFilter] = useState("Pending");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [refreshKey, setRefreshKey] = useState(0);
  // Which applications are opened; kept across reloads so a decision does not close the row
  const [openIds, setOpenIds] = useState(() => new Set());
  const toggle = useCallback((id) => {
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setRefreshKey((k) => k + 1);
    try {
      setApplications(await getTutorApplications());
    } catch (err) {
      setError(errorText(err, "Tutor applications could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // A student counts under a status when any of their courses has it
  const counts = useMemo(() => {
    const result = { All: applications.length };
    for (const status of STATUS_FILTERS.slice(1)) {
      result[status] = applications.filter((a) => a.courses.some((c) => c.status === status)).length;
    }
    return result;
  }, [applications]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter((a) => {
      if (statusFilter !== "All" && !a.courses.some((c) => c.status === statusFilter)) return false;
      if (!q) return true;
      return [a.student.fullName, a.student.studentId, a.student.email, ...a.courses.map((c) => c.code)].some((v) =>
        String(v ?? "").toLowerCase().includes(q)
      );
    });
  }, [applications, statusFilter, search]);

  const paged = usePaged(shown, 8, shown);

  async function decide(application, course, decision, note, maxHours) {
    const approving = decision === "approve";
    if (!approving && !note.trim()) {
      toast.error("Please write the reason for rejecting first.", "Note required");
      return;
    }

    const confirmed = await confirm({
      title: approving ? `Approve ${application.student.fullName} for ${course.code}?` : `Reject ${course.code}?`,
      message: approving
        ? `They will appear as a tutor for ${course.code}${application.maxHours ? "" : `, up to ${maxHours} hours a week`}.`
        : `${application.student.fullName} will be told why and may apply again later.`,
      confirmLabel: approving ? "Approve" : "Reject",
      tone: approving ? "approve" : "danger",
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const result = await decideTutorCourse(application.id, course.code, { decision, note, maxHours });
      toast.success(result.message, approving ? "Approved" : "Rejected");
    } catch (err) {
      toast.error(errorText(err, "The decision could not be saved."), "Could not save");
    } finally {
      await load();
      setBusy(false);
    }
  }

  async function changeHours(application, maxHours) {
    setBusy(true);
    try {
      const result = await setTutorHours(application.id, maxHours);
      toast.success(result.message, "Limit updated");
    } catch (err) {
      toast.error(errorText(err, "The limit could not be changed."), "Could not save");
    } finally {
      await load();
      setBusy(false);
    }
  }

  return (
    <div className="gp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Coordinator</p>
          <h1>Tutor applications</h1>
          <p className="page-description">
            Students who applied to tutor courses they did well in. Approve each course, set how many hours a week
            they may tutor, and follow up on low ratings and missed sessions.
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

      <TutoringAttention refreshKey={refreshKey} />

      <section className="gp-card">
        <div className="search-field">
          <Search size={18} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student ID, name, e-mail or course code..."
            aria-label="Search tutor applications"
          />
        </div>

        <div className="acad-switch" role="tablist" aria-label="Filter by status">
          {STATUS_FILTERS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={statusFilter === name}
              className={statusFilter === name ? "active" : ""}
              onClick={() => setStatusFilter(name)}
            >
              {name} <span>{counts[name] ?? 0}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="pt-app-list">
        {paged.rows.map((application) => (
          <ApplicationCard
            key={application.id}
            application={application}
            open={openIds.has(application.id)}
            onToggle={toggle}
            busy={busy}
            onDecide={decide}
            onHours={changeHours}
          />
        ))}
      </div>

      <Pager paged={paged} noun="applications" />

      {!loading && shown.length === 0 && (
        <p className="gp-empty">
          {applications.length === 0 ? "No students have applied to tutor yet." : "No applications match your search or filter."}
        </p>
      )}
    </div>
  );
}

export default TutorApplications;
