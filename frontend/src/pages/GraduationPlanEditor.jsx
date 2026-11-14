import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CircleAlert, Lock, Save, Send, Trash2 } from "lucide-react";

import {
  PlanDecision,
  PlanHistory,
  PlanStatus,
  PlanTerms,
  PlanValidation,
  errorText,
} from "../components/GraduationPlanParts.jsx";
import { ExitExamPanel } from "../components/ExitExamParts.jsx";
import ExplainedButton from "../components/ExplainedButton.jsx";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import {
  createGraduationPlan,
  deleteGraduationPlan,
  getPlanEditorContext,
  submitGraduationPlan,
  updateGraduationPlan,
} from "../services/graduationPlanService.js";
import "../styles/graduation-plans.css";

/*
| Member 7 - Graduation plan editor (Advisor)
|   Req 103  place every remaining course in one of the next Winter / Spring / Summer terms
|   Req 104  update my draft          Req 105  delete my draft
|   Req 106  save an unfinished plan as a private draft
|   Req 107  submit the finished plan (read-only afterwards)
*/

const toChoices = (assignments = []) => Object.fromEntries(assignments.map((a) => [a.courseCode, a.termId]));

function GraduationPlanEditor() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();

  const [data, setData] = useState(null);
  const [choices, setChoices] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const context = await getPlanEditorContext(studentId);
      setData(context);
      setChoices(toChoices(context.plan?.assignments));
    } catch (err) {
      setError(errorText(err, "The plan could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    load();
  }, [load]);

  const plan = data?.plan ?? null;
  const editable = data && (plan ? plan.status === "Draft" : data.canCreate);

  const savedChoices = useMemo(() => toChoices(plan?.assignments), [plan]);
  const dirty = useMemo(() => {
    const keys = new Set([...Object.keys(savedChoices), ...Object.keys(choices)]);
    return [...keys].some((key) => (savedChoices[key] || "") !== (choices[key] || ""));
  }, [savedChoices, choices]);

  // Credit hours per term as the Advisor edits (before saving)
  const hoursByTerm = useMemo(() => {
    const result = {};
    for (const course of data?.remaining ?? []) {
      const termId = choices[course.code];
      if (termId) result[termId] = (result[termId] ?? 0) + (course.creditHours ?? 0);
    }
    return result;
  }, [data, choices]);

  const assignmentsPayload = () =>
    Object.entries(choices)
      .filter(([, termId]) => termId)
      .map(([courseCode, termId]) => ({ courseCode, termId }));

  async function save({ quiet = false } = {}) {
    setBusy(true);

    try {
      const result = plan
        ? await updateGraduationPlan(plan.id, assignmentsPayload())
        : await createGraduationPlan(studentId, assignmentsPayload());

      setData((current) => ({ ...current, plan: result.plan, canCreate: false }));
      setChoices(toChoices(result.plan.assignments));
      if (!quiet) toast.success(result.message, "Draft saved");
      return result.plan;
    } catch (err) {
      toast.error(errorText(err, "The plan could not be saved."), "Could not save");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    const confirmed = await confirm({
      title: "Submit this graduation plan?",
      message: "The coordinator will review it. You won't be able to change or delete it while it waits for a decision.",
      confirmLabel: "Submit plan",
    });

    if (!confirmed) return;

    const saved = dirty || !plan ? await save({ quiet: true }) : plan;
    if (!saved) return;

    setBusy(true);

    try {
      const result = await submitGraduationPlan(saved.id);
      setData((current) => ({ ...current, plan: result.plan }));
      toast.success(result.message, "Plan submitted");
    } catch (err) {
      toast.error(errorText(err, "The plan could not be submitted."), "Could not submit");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const confirmed = await confirm({
      title: "Delete this draft plan?",
      message: "The draft and all its course placements will be removed. You can create a new plan afterwards.",
      confirmLabel: "Delete draft",
      tone: "danger",
    });

    if (!confirmed) return;

    setBusy(true);

    try {
      const result = await deleteGraduationPlan(plan.id);
      toast.success(result.message, "Draft deleted");
      await load();
    } catch (err) {
      toast.error(errorText(err, "The draft could not be deleted."), "Could not delete");
    } finally {
      setBusy(false);
    }
  }

  const student = data?.student;

  return (
    <div className="gp-page">
      <Link to="/graduation-plans" className="gp-back">
        <ArrowLeft size={16} /> Back to graduation plans
      </Link>

      <div className="page-heading">
        <div>
          <p className="eyebrow">Graduation plan</p>
          <h1>{student ? student.fullName : "Graduation plan"}</h1>
          {student && (
            <p className="page-description">
              {student.studentId} · {student.major} · Semester {student.currentSemester ?? "—"} ·{" "}
              {student.academicStanding ?? "—"}
            </p>
          )}
        </div>

        {plan && <PlanStatus status={plan.status} />}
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

      {loading && !data && <p className="gp-empty">Loading the plan...</p>}

      {data && !plan && !data.canCreate && (
        <div className="gp-banner" role="status">
          <Lock size={20} />
          <p>
            {data.otherPlan
              ? `This student already has a plan (${data.otherPlan.status}) by ${data.otherPlan.advisor?.fullName ?? "another advisor"}.`
              : "Only the student's assigned advisor can create a graduation plan."}
          </p>
        </div>
      )}

      {data && plan && plan.status !== "Draft" && (
        <div className="gp-banner" role="status">
          <Lock size={20} />
          <p>
            {plan.status === "Submitted"
              ? "This plan is waiting for the coordinator's decision, so it is read-only."
              : "The coordinator accepted this plan. The student can now see it."}
          </p>
        </div>
      )}

      {plan?.decision && <PlanDecision plan={plan} />}

      {data && data.planTerms.length === 0 && (
        <div className="gp-banner" role="status">
          <Lock size={20} />
          <p>
            There are no upcoming Winter, Spring or Summer terms in the system yet. An administrator must create them
            on the Academic Terms page before a plan can be made.
          </p>
        </div>
      )}

      {data && (editable || plan) && data.planTerms.length > 0 && (
        <>
          <section className="gp-card">
            <h2>Remaining courses</h2>
            <p className="gp-muted">
              Choose a term for every course. A course must be offered in that season, and its prerequisites must be
              placed in an earlier term.
            </p>

            <div className="gp-table">
              <table>
                <thead>
                  <tr>
                    <th>Course</th>
                    <th>Hours</th>
                    <th>Prerequisites</th>
                    <th>Offered</th>
                    <th>Term</th>
                  </tr>
                </thead>
                <tbody>
                  {data.remaining.map((course) => (
                    <tr key={course.code}>
                      <td>
                        <strong>{course.code}</strong> {course.failed && <span className="gp-flag">Failed</span>}
                        <div className="gp-muted">{course.name}</div>
                      </td>
                      <td>{course.creditHours}</td>
                      <td>{course.prerequisites.length ? course.prerequisites.join(", ") : "—"}</td>
                      <td>{course.offeringSeason.length ? course.offeringSeason.join(", ") : "Any"}</td>
                      <td>
                        {data.exitExamCourseCode === course.code && !choices[course.code] ? (
                          <span className="gp-flag ok">Approved exit exam</span>
                        ) : (
                          <select
                            value={choices[course.code] ?? ""}
                            disabled={!editable || busy}
                            aria-label={`Term for ${course.code}`}
                            onChange={(e) => setChoices((current) => ({ ...current, [course.code]: e.target.value }))}
                          >
                            <option value="">Not placed yet</option>
                            {data.planTerms.map((term) => (
                              <option key={term.id} value={term.id}>
                                {term.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                    </tr>
                  ))}

                  {data.remaining.length === 0 && (
                    <tr>
                      <td colSpan={5} className="gp-empty">
                        This student has no remaining courses.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Req 103: hours placed in each term against the student's limit for that term */}
            <div className="gp-term-hours">
              {data.planTerms.map((term) => {
                const hours = hoursByTerm[term.id] ?? 0;
                const over = term.creditLimit != null && hours > term.creditLimit;

                return (
                  <div key={term.id} className={over ? "over" : ""}>
                    <span>{term.label}</span>
                    <strong>
                      {hours} / {term.creditLimit ?? "—"} h
                    </strong>
                    {term.approvedExtraHours > 0 && (
                      <small>incl. {term.approvedExtraHours} approved extra h</small>
                    )}
                    {over && <small>Over the limit</small>}
                  </div>
                );
              })}
            </div>
          </section>

          {plan && (
            <section className="gp-card">
              <h2>Saved plan</h2>
              {dirty && <p className="gp-muted">You have unsaved changes. The check below is for the saved version.</p>}
              <PlanValidation validation={plan.validation} />
              <PlanTerms terms={plan.terms} />
            </section>
          )}

          {editable && (
            <div className="gp-actions">
              {plan && (
                <button type="button" className="button secondary danger" disabled={busy} onClick={remove}>
                  <Trash2 size={15} /> Delete draft
                </button>
              )}
              <span />
              <ExplainedButton
                className="button secondary"
                busy={busy}
                disabledReason={plan && !dirty ? "Nothing has changed since you last saved this draft." : null}
                warningTitle="Nothing to save"
                onClick={() => save()}
              >
                <Save size={15} /> Save draft
              </ExplainedButton>
              <button type="button" className="button primary" disabled={busy} onClick={submit}>
                <Send size={15} /> Submit to coordinator
              </button>
            </div>
          )}
        </>
      )}

      {/* Reqs 108, 109: exit exam for the student's single remaining failed course */}
      {data && data.isAssignedAdvisor && <ExitExamPanel studentId={studentId} onChanged={load} />}

      {plan && <PlanHistory history={plan.history} />}

      {data && !editable && !plan && (
        <button type="button" className="button secondary" onClick={() => navigate("/graduation-plans")}>
          Back
        </button>
      )}
    </div>
  );
}

export default GraduationPlanEditor;
