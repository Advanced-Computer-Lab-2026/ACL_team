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

const electiveCodesOf = (context) => new Set((context?.electives?.options ?? []).map((c) => c.code));

/*
| Saved assignments split into remaining-course choices ({ code: termId }) and
| elective rows ([{ courseCode, termId }]). The elective rows are padded with
| empty slots up to the number of electives the student still needs (Req 103).
*/
function splitAssignments(assignments = [], context) {
  const electiveCodes = electiveCodesOf(context);
  const choices = {};
  const electiveRows = [];

  for (const a of assignments) {
    if (electiveCodes.has(a.courseCode)) electiveRows.push({ courseCode: a.courseCode, termId: a.termId });
    else choices[a.courseCode] = a.termId;
  }

  while (electiveRows.length < (context?.electives?.remainingCount ?? 0)) {
    electiveRows.push({ courseCode: "", termId: "" });
  }

  return { choices, electiveRows };
}

function toPayload(choices, electiveRows) {
  return [
    ...Object.entries(choices)
      .filter(([, termId]) => termId)
      .map(([courseCode, termId]) => ({ courseCode, termId })),
    ...electiveRows.filter((row) => row.courseCode && row.termId).map(({ courseCode, termId }) => ({ courseCode, termId })),
  ];
}

const payloadKey = (rows) =>
  rows
    .map((row) => `${row.courseCode}@${row.termId}`)
    .sort()
    .join("|");

function GraduationPlanEditor() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();

  const [data, setData] = useState(null);
  const [choices, setChoices] = useState({});
  const [electiveRows, setElectiveRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const context = await getPlanEditorContext(studentId);
      const split = splitAssignments(context.plan?.assignments, context);
      setData(context);
      setChoices(split.choices);
      setElectiveRows(split.electiveRows);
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

  const dirty = useMemo(
    () => payloadKey(toPayload(choices, electiveRows)) !== payloadKey(plan?.assignments ?? []),
    [choices, electiveRows, plan]
  );

  const electiveOptions = useMemo(() => data?.electives?.options ?? [], [data]);
  const electiveByCode = useMemo(() => new Map(electiveOptions.map((c) => [c.code, c])), [electiveOptions]);

  // Credit hours per term as the Advisor edits (before saving), electives included
  const hoursByTerm = useMemo(() => {
    const result = {};
    for (const course of data?.remaining ?? []) {
      const termId = choices[course.code];
      if (termId) result[termId] = (result[termId] ?? 0) + (course.creditHours ?? 0);
    }
    for (const row of electiveRows) {
      const course = electiveByCode.get(row.courseCode);
      if (course && row.termId) result[row.termId] = (result[row.termId] ?? 0) + (course.creditHours ?? 0);
    }
    return result;
  }, [data, choices, electiveRows, electiveByCode]);

  const assignmentsPayload = () => toPayload(choices, electiveRows);

  const updateElective = (index, change) =>
    setElectiveRows((rows) => rows.map((row, i) => (i === index ? { ...row, ...change } : row)));

  async function save({ quiet = false } = {}) {
    setBusy(true);

    try {
      const result = plan
        ? await updateGraduationPlan(plan.id, assignmentsPayload())
        : await createGraduationPlan(studentId, assignmentsPayload());

      const split = splitAssignments(result.plan.assignments, data);
      setData((current) => ({ ...current, plan: result.plan, canCreate: false }));
      setChoices(split.choices);
      setElectiveRows(split.electiveRows);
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
              Choose a term for every course and fill every remaining elective slot. A course must be offered in that
              season, and its prerequisites must be placed in an earlier term.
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

            {/* Req 103: the student's remaining elective slots, each filled with an elective they can still take */}
            {data.electives && (
              <div className="gp-electives">
                <div className="gp-electives-head">
                  <h3>Electives</h3>
                  <span className="gp-muted">
                    {data.electives.completedCount} of {data.electives.required} completed
                    {data.electives.currentCount > 0 ? ` · ${data.electives.currentCount} in progress` : ""} ·{" "}
                    {data.electives.remainingCount} to place
                  </span>
                </div>

                {electiveRows.length === 0 ? (
                  <p className="gp-muted">No electives are left to place for this student.</p>
                ) : (
                  <div className="gp-table">
                    <table>
                      <thead>
                        <tr>
                          <th>Slot</th>
                          <th>Elective</th>
                          <th>Hours</th>
                          <th>Offered</th>
                          <th>Term</th>
                        </tr>
                      </thead>
                      <tbody>
                        {electiveRows.map((row, index) => {
                          const course = electiveByCode.get(row.courseCode);
                          const chosenElsewhere = new Set(
                            electiveRows.filter((_, i) => i !== index).map((other) => other.courseCode)
                          );

                          return (
                            <tr key={`elective-${index}`}>
                              <td>
                                <strong>Elective {index + 1}</strong>
                              </td>
                              <td>
                                <select
                                  value={row.courseCode}
                                  disabled={!editable || busy}
                                  aria-label={`Course for elective ${index + 1}`}
                                  onChange={(e) => updateElective(index, { courseCode: e.target.value })}
                                >
                                  <option value="">Choose an elective</option>
                                  {electiveOptions
                                    .filter((option) => !chosenElsewhere.has(option.code))
                                    .map((option) => (
                                      <option key={option.code} value={option.code}>
                                        {option.code} · {option.name}
                                        {option.failedBefore ? " (failed before)" : ""}
                                      </option>
                                    ))}
                                </select>
                                {course?.prerequisites.length > 0 && (
                                  <div className="gp-muted">Needs {course.prerequisites.join(", ")}</div>
                                )}
                              </td>
                              <td>{course?.creditHours ?? "—"}</td>
                              <td>
                                {course ? (course.offeringSeason.length ? course.offeringSeason.join(", ") : "Any") : "—"}
                              </td>
                              <td>
                                <select
                                  value={row.termId}
                                  disabled={!editable || busy}
                                  aria-label={`Term for elective ${index + 1}`}
                                  onChange={(e) => updateElective(index, { termId: e.target.value })}
                                >
                                  <option value="">Not placed yet</option>
                                  {data.planTerms.map((term) => (
                                    <option key={term.id} value={term.id}>
                                      {term.label}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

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
