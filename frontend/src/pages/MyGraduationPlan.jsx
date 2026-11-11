import { useCallback, useEffect, useState } from "react";
import { CircleAlert, GraduationCap, RefreshCw } from "lucide-react";

import { MyExitExamRequests } from "../components/ExitExamParts.jsx";
import { PlanDecision, PlanTerms, errorText, formatDate } from "../components/GraduationPlanParts.jsx";
import { getMyAcceptedPlan } from "../services/graduationPlanService.js";
import "../styles/graduation-plans.css";

/*
| Member 7 - Requirement 114
| An advising student sees their graduation plan only after the Coordinator accepts it.
*/

function MyGraduationPlan() {
  const [plan, setPlan] = useState(null);
  const [notYet, setNotYet] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotYet(false);

    try {
      setPlan(await getMyAcceptedPlan());
    } catch (err) {
      if (err?.response?.data?.code === "NO_ACCEPTED_PLAN") {
        setPlan(null);
        setNotYet(true);
      } else {
        setError(errorText(err, "Your graduation plan could not be loaded."));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="gp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Advising student</p>
          <h1>My graduation plan</h1>
          <p className="page-description">The terms in which you will take each of your remaining courses.</p>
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

      {loading && !plan && <p className="gp-empty">Loading your plan...</p>}

      {notYet && (
        <div className="gp-banner" role="status">
          <GraduationCap size={20} />
          <p>You don't have an accepted graduation plan yet. It will appear here once the coordinator accepts it.</p>
        </div>
      )}

      {plan && (
        <>
          <section className="gp-card">
            <dl className="gp-facts">
              <div>
                <dt>Advisor</dt>
                <dd>{plan.advisor?.fullName}</dd>
              </div>
              <div>
                <dt>Accepted on</dt>
                <dd>{formatDate(plan.decidedAt)}</dd>
              </div>
              <div>
                <dt>Courses</dt>
                <dd>{plan.courseCount}</dd>
              </div>
            </dl>
            <PlanDecision plan={plan} />
          </section>

          <section className="gp-card">
            <h2>Plan</h2>
            <PlanTerms terms={plan.terms} />
          </section>
        </>
      )}

      {/* Req 115: status and Coordinator response of exit-exam requests made for me */}
      <MyExitExamRequests />
    </div>
  );
}

export default MyGraduationPlan;
