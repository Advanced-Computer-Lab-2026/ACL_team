import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  addBachelorProject,
  addDraftCourse,
  createStudentDraft,
  getDraftTerms,
  getStudentDraft,
  removeBachelorProject,
  removeDraftCourse,
  saveDraft,
  selectMandatoryCourses,
} from "../services/draftScheduleService";
import MandatoryCourses from "../components/MandatoryCourses";
import EligibleCourses from "../components/EligibleCourses";
import { useToast } from "../components/feedbackContext.js";
import DraftHoursSummary from "../components/DraftHoursSummary";
import SaveDraftPanel from "../components/SaveDraftPanel";
import ValidationIssues from "../components/ValidationIssues";
import BachelorProject from "../components/BachelorProject";
import StudentPreferences from "./StudentPreferences";

function errorMessage(err, fallback) {
  return err?.response?.data?.error?.message || fallback;
}

function formatDateTime(value) {
  return value ? new Date(value).toLocaleString() : "—";
}

function statusClass(status) {
  return String(status || "").toLowerCase().replace(/\s+/g, "-");
}

/*
 * Building an advising student's schedule (Advisor / Coordinator).
 * Requirement 60: add the bachelor project (Winter or Spring) for eligible students.
 * Requirement 62: create an open draft while the student's preferences are shown.
 * Requirement 63: select the mandatory courses first.
 * Requirement 70: view the other courses the student is eligible for.
 * Requirement 71: add an eligible non-mandatory course.
 * Requirement 72: remove a non-mandatory course.
 * Requirement 73: selected, allowed, extra and remaining credit hours.
 * Requirement 74: save an incomplete draft and continue editing later.
 * Requirement 79: view every validation issue before processing.
 * Route: /students/:studentId/draft
 */
function DraftSchedule() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const location = useLocation();
  const backTarget = location.state?.backTo || `/students/${studentId}/advising`;

  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [removingId, setRemovingId] = useState("");
  const [tab, setTab] = useState("mandatory");

  /*
   * "Show me" on a validation issue: open the tab that holds its cause, scroll to it and flash it.
   * Course problems point at the course; slot problems (groups, clashes, seats) point at the courses
   * in "In this draft", since the groups themselves are chosen in step 2.
   */
  function showCause(issue) {
    const codes = issue.courses || [];
    const tabFor = {
      MANDATORY_NOT_SELECTED: "mandatory",
      MISSING_MANDATORY: "mandatory",
      NO_COURSES: "eligible",
      BACHELOR_COURSE_LIMIT: "bachelor",
    }[issue.type];
    if (tabFor) setTab(tabFor);

    // After the tab is shown
    window.requestAnimationFrame(() => {
      const byCode = (scope) =>
        codes.map((code) => document.querySelector(`${scope} [data-course-code="${window.CSS.escape(code)}"]`));

      let targets;
      if (issue.type === "MISSING_MANDATORY") targets = byCode(".cc-main");
      else if (tabFor) targets = [document.querySelector(".cc-main")];
      else if (issue.type === "CREDIT_HOURS") targets = [document.querySelector(".cc-hours")];
      else targets = byCode(".cc-tags");

      targets = targets.filter(Boolean);
      if (!targets.length) return;

      targets[0].scrollIntoView({ behavior: "smooth", block: "center" });
      for (const el of targets) {
        el.classList.remove("jump-flash");
        void el.offsetWidth; // restart the animation when the same link is pressed twice
        el.classList.add("jump-flash");
        window.setTimeout(() => el.classList.remove("jump-flash"), 2400);
      }
    });
  }

  // Terms still open for advising; the earliest one is selected first
  useEffect(() => {
    getDraftTerms()
      .then(({ terms: open }) => {
        setTerms(open);
        setTermId(open[0]?._id || "");
        if (!open.length) setLoading(false);
      })
      .catch((err) => {
        setError(errorMessage(err, "Failed to load academic terms."));
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!termId) return;
    let cancelled = false;

    setLoading(true);
    setError("");
    getStudentDraft(studentId, termId)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (!cancelled) {
          setData(null);
          setError(errorMessage(err, "Failed to load the draft schedule."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [studentId, termId]);

  async function handleCreate() {
    try {
      setCreating(true);
      setError("");
      setData(await createStudentDraft(studentId, termId));
    } catch (err) {
      setError(errorMessage(err, "Failed to create the draft schedule."));
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveMandatory(courseIds) {
    try {
      setError("");
      setData(await selectMandatoryCourses(studentId, termId, courseIds));
      toast.success("The mandatory selection was saved.");
    } catch (err) {
      const message = errorMessage(err, "Failed to save the mandatory courses.");
      setError(message);
      toast.error(message);
    }
  }

  // The add / remove buttons are far below the page's error line, so every outcome is also a toast
  async function handleAddCourse(courseId) {
    const code = data?.eligible?.courses?.find((c) => c.courseId === courseId)?.code || "The course";
    try {
      setError("");
      setData(await addDraftCourse(studentId, termId, courseId));
      toast.success(`${code} was added to the draft.`);
    } catch (err) {
      const message = errorMessage(err, "Failed to add the course.");
      setError(message);
      toast.error(message);
    }
  }

  async function handleAddBachelor(season) {
    try {
      setError("");
      setData(await addBachelorProject(studentId, termId, season));
      toast.success(`The bachelor project was added for ${season}.`);
    } catch (err) {
      const message = errorMessage(err, "Failed to add the bachelor project.");
      setError(message);
      toast.error(message);
    }
  }

  async function handleRemoveBachelor() {
    try {
      setError("");
      setData(await removeBachelorProject(studentId, termId));
      toast.success("The bachelor project was removed.");
    } catch (err) {
      const message = errorMessage(err, "Failed to remove the bachelor project.");
      setError(message);
      toast.error(message);
    }
  }

  async function handleSaveDraft(notes) {
    try {
      setError("");
      setData(await saveDraft(studentId, termId, notes));
    } catch (err) {
      setError(errorMessage(err, "Failed to save the draft."));
    }
  }

  async function handleRemoveCourse(courseId) {
    const code = draft?.courses?.find((c) => c._id === courseId)?.code || "The course";
    try {
      setRemovingId(courseId);
      setError("");
      setData(await removeDraftCourse(studentId, termId, courseId));
      toast.success(`${code} was removed from the draft.`);
    } catch (err) {
      const message = errorMessage(err, "Failed to remove the course.");
      setError(message);
      toast.error(message);
    } finally {
      setRemovingId("");
    }
  }

  const student = data?.student;
  const draft = data?.draft;

  return (
    <div className="page-container build-schedule">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADVISING · STEP 1 OF 2</p>
          <h1>Choose courses</h1>
          {student && (
            <p className="page-description">
              {student.fullName} ({student.studentId}) · {student.major} · Semester{" "}
              {student.currentSemester ?? "—"}
            </p>
          )}
        </div>
      </div>


      <section className="acad-card">
        <div className="transcript-controls build-schedule-term">
          <label htmlFor="draft-term">Academic term</label>
          <select
            id="draft-term"
            value={termId}
            onChange={(e) => setTermId(e.target.value)}
            disabled={!terms.length}
          >
            {terms.map((term) => (
              <option key={term._id} value={term._id}>
                {term.season} {term.academicYear} (advising until{" "}
                {new Date(term.advisingDeadline).toLocaleDateString()})
              </option>
            ))}
          </select>
        </div>

        {!loading && !terms.length && !error && (
          <p className="acad-empty">No academic term is open for advising right now.</p>
        )}
        {error && <p className="error-message">{error}</p>}
        {loading && termId && <p className="acad-empty">Loading draft...</p>}

        {!loading && data && !draft && (
          <div className="build-schedule-empty">
            <h2>No schedule yet</h2>
            <p>
              Create an open draft for {data.term.season} {data.term.academicYear}. The student's
              preferences below are optional and never block the draft.
            </p>
            <button className="button primary" onClick={handleCreate} disabled={creating}>
              {creating ? "Creating..." : "Create draft schedule"}
            </button>
          </div>
        )}

        {!loading && draft && (
          <div className="build-schedule-draft cc">
            <header className="cc-head">
              <h2>
                Schedule for {data.term.season} {data.term.academicYear}{" "}
                <span className={`status-badge ${statusClass(draft.status)}`}>{draft.status}</span>
              </h2>
              <p className="cc-created">
                Created by {draft.createdBy?.fullName || "—"} on {formatDateTime(draft.createdAt)} · Last saved{" "}
                {formatDateTime(draft.updatedAt)}
                {draft.updatedBy?.fullName ? ` by ${draft.updatedBy.fullName}` : ""}
              </p>
            </header>

            {!draft.editable && (
              <p className="error-message" role="alert">
                This schedule is '{draft.status}', so it can't be edited. Only Draft or Reopened schedules can be changed.
              </p>
            )}

            <div className="cc-hours">
              <DraftHoursSummary hours={data.hours} />
            </div>

            <div className="cc-layout">
                {/* Choosing: the three kinds of course, one tab each */}
                <div className="cc-main cc-card">
                  <div className="cc-tabs" role="tablist" aria-label="Kinds of course">
                    <button type="button" role="tab" aria-selected={tab === "mandatory"} className={tab === "mandatory" ? "active" : ""} onClick={() => setTab("mandatory")}>
                      Mandatory <span>{data.mandatory.candidates.length}</span>
                    </button>
                    <button type="button" role="tab" aria-selected={tab === "eligible"} className={tab === "eligible" ? "active" : ""} onClick={() => setTab("eligible")}>
                      Other courses <span>{data.eligible.courses.length}</span>
                    </button>
                    <button type="button" role="tab" aria-selected={tab === "bachelor"} className={tab === "bachelor" ? "active" : ""} onClick={() => setTab("bachelor")}>
                      Bachelor project
                    </button>
                  </div>

                  {/* All three stay mounted, so a half-made selection is not lost when you change tab */}
                  <div hidden={tab !== "mandatory"}>
                    <MandatoryCourses
                      key={`${draft._id}-${draft.updatedAt}`}
                      mandatory={data.mandatory}
                      allowance={data.allowance}
                      editable={draft.editable}
                      selectedAt={draft.mandatorySelectedAt}
                      termLabel={`${data.term.season} ${data.term.academicYear}`}
                      onSave={handleSaveMandatory}
                      onUnavailable={(message) => toast.error(message)}
                    />
                  </div>

                  <div hidden={tab !== "eligible"}>
                    <EligibleCourses
                      eligible={data.eligible}
                      editable={draft.editable}
                      mandatorySelected={Boolean(draft.mandatorySelectedAt)}
                      onAdd={handleAddCourse}
                    />
                  </div>

                  <div hidden={tab !== "bachelor"}>
                    <BachelorProject
                      draft={draft}
                      eligibility={data.bachelorEligibility}
                      onAdd={handleAddBachelor}
                      onRemove={handleRemoveBachelor}
                    />
                  </div>
                </div>


                {/* The hours, what is chosen, the checks and the notes: one column on the right */}
                <aside className="cc-side">

                {/* "In this draft" and Validation: two blocks of exactly the same height */}
                <div className="cc-pair">
                <section className="cc-draftbar" aria-label="Courses in this draft">
                  <strong>
                    In this draft <span className="cc-count">{draft.courses.length}</span>
                  </strong>

                  {draft.courses.length === 0 ? (
                    <span className="cc-none">No courses selected yet.</span>
                  ) : (
                    <ul className="cc-tags">
                      {draft.courses.map((course) => (
                        <li key={course._id} data-course-code={course.code} className={course.mandatory ? "mandatory" : ""} title={`${course.name} · ${course.creditHours} h · ${course.mandatory ? "Mandatory" : "Other"}`}>
                          <span>{course.code}</span>
                          <small>{course.creditHours} h</small>
                          {draft.editable && !course.mandatory && (
                            <button
                              type="button"
                              aria-label={`Remove ${course.code}`}
                              onClick={() => handleRemoveCourse(course._id)}
                              disabled={removingId === course._id}
                            >
                              ×
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <ValidationIssues validation={data.validation} onShow={showCause} />
                </div>

                {/* Saving and the next step */}
                <div className="cc-actions">
                  <SaveDraftPanel key={`${draft._id}-${draft.savedAt}`} draft={draft} onSave={handleSaveDraft}>
                    {/* Step 2 (Requirements 75-78, 80-82): slots, then Ready for Student Review */}
                    <button className="button primary" onClick={() => navigate(`/advising-schedules/${student.studentId}?termId=${termId}`)}>
                      Next: assign slots and review →
                    </button>
                  </SaveDraftPanel>
                </div>
                </aside>
            </div>
          </div>
        )}
      </section>

      {termId && (
        <details className="acad-card cc-prefs">
          <summary>
            <span>
              <h2>Scheduling preferences</h2>
              <small>What the student asked for. These never block the draft.</small>
            </span>
          </summary>
          <StudentPreferences studentId={studentId} termId={termId} embedded />
        </details>
      )}
    </div>
  );
}

export default DraftSchedule;
