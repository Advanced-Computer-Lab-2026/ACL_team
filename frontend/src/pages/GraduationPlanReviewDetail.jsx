import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, CircleAlert, X } from "lucide-react";

import {
  PlanDecision,
  PlanHistory,
  PlanStatus,
  PlanTerms,
  PlanValidation,
  errorText,
  formatDate,
} from "../components/GraduationPlanParts.jsx";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { decideGraduationPlan, getGraduationPlan } from "../services/graduationPlanService.js";
import "../styles/graduation-plans.css";

/*
| Member 7 - Coordinator: one submitted graduation plan
|   Req 113  accept or reject it with a response note. Acceptance confirms the
|            student can finish within one year; rejection returns it to its
|            Advisor as a private draft.
*/

const NOTE_MAX = 1000;

function GraduationPlanReviewDetail() {
  const { planId } = useParams();
  const toast = useToast();
  const confirm = useConfirm();

  const [plan, setPlan] = useState(null);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      setPlan(await getGraduationPlan(planId));
    } catch (err) {
      setError(errorText(err, "The plan could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [planId]);

  useEffect(() => {
    load();
  }, [load]);

  async function decide(decision) {
    if (!note.trim()) {
      toast.error("Please write a response note for the advisor first.", "Note required");
      return;
    }

    const accepting = decision === "accept";
    const confirmed = await confirm({
      title: accepting ? "Accept this graduation plan?" : "Reject this graduation plan?",
      message: accepting
        ? "You confirm the student can complete the remaining graduation requirements within one year. The student will be able to see the plan."
        : "The plan goes back to its advisor as a private draft so it can be corrected and resubmitted.",
      confirmLabel: accepting ? "Accept plan" : "Reject plan",
      tone: accepting ? undefined : "danger",
    });

    if (!confirmed) return;

    setBusy(true);

    try {
      const result = await decideGraduationPlan(planId, decision, note);
      toast.success(result.message, accepting ? "Plan accepted" : "Plan rejected");
      setNote("");

      if (accepting) await load();
      else setPlan(null);
    } catch (err) {
      toast.error(errorText(err, "The decision could not be saved."), "Could not save");
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gp-page">
      <Link to="/graduation-plans/review" className="gp-back">
        <ArrowLeft size={16} /> Back to submitted plans
      </Link>

      {error && (
        <div className="error-card" role="alert">
          <CircleAlert size={20} />
          <div>
            <strong>Something went wrong</strong>
            <span>{error}</span>
          </div>
        </div>
      )}

      {loading && !plan && <p className="gp-empty">Loading the plan...</p>}

      {!loading && !plan && !error && (
        <p className="gp-empty">The plan was returned to its advisor as a draft and is no longer visible here.</p>
      )}

      {plan && (
        <>
          <div className="page-heading">
            <div>
              <p className="eyebrow">Graduation plan</p>
              <h1>{plan.student?.fullName}</h1>
              <p className="page-description">
                {plan.student?.studentId} · {plan.student?.major} · Advisor {plan.advisor?.fullName} (
                {plan.advisor?.email}) · Submitted {formatDate(plan.submittedAt)}
              </p>
            </div>
            <PlanStatus status={plan.status} />
          </div>

          {plan.status === "Accepted" && <PlanDecision plan={plan} />}

          <section className="gp-card">
            <h2>Plan</h2>
            <PlanValidation validation={plan.validation} />
            <PlanTerms terms={plan.terms} />
          </section>

          {plan.status === "Submitted" && (
            <section className="gp-card">
              <h2>Your decision</h2>
              <label className="gp-note">
                Response note for the advisor
                <textarea
                  value={note}
                  rows={4}
                  maxLength={NOTE_MAX}
                  placeholder="Explain your decision"
                  onChange={(e) => setNote(e.target.value)}
                />
                <small className="gp-muted">
                  {note.length}/{NOTE_MAX}
                </small>
              </label>

              <div className="gp-actions">
                <span />
                <button type="button" className="button secondary danger" disabled={busy} onClick={() => decide("reject")}>
                  <X size={15} /> Reject
                </button>
                <button type="button" className="button primary" disabled={busy} onClick={() => decide("accept")}>
                  <Check size={15} /> Accept
                </button>
              </div>
            </section>
          )}

          <PlanHistory history={plan.history} />
        </>
      )}
    </div>
  );
}

export default GraduationPlanReviewDetail;
