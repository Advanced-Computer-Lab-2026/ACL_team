import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, Sparkles } from "lucide-react";

import { AgentThinking, Orb } from "../components/AgentOrb.jsx";
import { message } from "../components/accommodationBits.jsx";
import { useAuth } from "../context/useAuth.js";
import { getPlan } from "../services/accessibilityService.js";
import "../styles/campus-map.css";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Kairos, the Schedule Planner (staff only). The server works out a few complete plans by moving tutorials and labs to
| other groups of the same course that still have a seat, and measures each one. Kairos picks the best for the student
| and says why. It is advice: moving the student still goes through the usual swap process.
*/
const plannerName = (user) => (user?.role === "coordinator" ? "Mohsen" : user?.role === "advisor" ? `${String(user.fullName ?? "").replace(/^(Dr\.?|Prof\.?|Eng\.?)\s+/i, "").split(/\s+/)[0] || "Advisor"} 2` : "Planner");
const STEPS = ["Reading the timetable", "Measuring the breaks", "Trying other groups", "Choosing the best week"];
const at = (g) => (g ? `${g.day.slice(0, 3)} ${g.startTime}` : "");

// Only what got better, in plain words
function gains(before, after) {
  const out = [];
  if (after.problems < before.problems) out.push(`${before.problems - after.problems} fewer problem${before.problems - after.problems === 1 ? "" : "s"}`);
  if (after.tight < before.tight) out.push(`${before.tight - after.tight} fewer tight break${before.tight - after.tight === 1 ? "" : "s"}`);
  if (after.idleMinutes < before.idleMinutes) out.push(`${before.idleMinutes - after.idleMinutes} min less waiting`);
  if (after.campusDays < before.campusDays) out.push(`${before.campusDays - after.campusDays} day${before.campusDays - after.campusDays === 1 ? "" : "s"} less on campus`);
  return out;
}

function PlanCard({ plan, before, best }) {
  const better = gains(before, plan.after);
  return (
    <section className={`pl-card${best ? " best" : ""}`}>
      <div className="pl-card-head">
        <h3>{plan.headline}</h3>
        {best && <span className="pl-pick">Recommended</span>}
      </div>
      {better.length > 0 && <ul className="pl-gains">{better.map((g) => <li key={g}>{g}</li>)}</ul>}
      <ul className="pl-changes">
        {plan.changes.map((c) => (
          <li key={`${c.course}-${c.type}`}>
            <b>{c.course} {c.type}</b>
            <span>{at(c.from)} <small>{c.from?.room}</small><ArrowRight size={14} aria-hidden="true" />{at(c.to)} <small>{c.to.room}</small></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function SchedulePlanner() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const AGENT = { name: plannerName(user), role: "Schedule Planner", color: "#7b4aa0" };
  const [state, setState] = useState("idle");
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");

  async function ask() {
    setState("thinking");
    setError("");
    try {
      const [p] = await Promise.all([getPlan(studentId), new Promise((r) => setTimeout(r, 3200))]);
      setPlan(p);
      setState("done");
    } catch (err) {
      setError(message(err, "The planner could not plan right now."));
      setState("idle");
    }
  }
  useEffect(() => { setPlan(null); setState("idle"); }, [studentId]);

  const best = plan?.plans[plan.best] ?? null;
  const others = plan?.plans.filter((_, i) => i !== plan.best) ?? [];

  return (
    <div className="cp-page pl-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ACCESSIBILITY · SCHEDULE PLAN</p>
          <h1>{plan ? plan.student.name : "Schedule plan"}</h1>
          <p className="page-description">Suggests tutorial or lab groups that make this student's week easier.</p>
        </div>
        {state !== "idle" || plan ? (
          <button type="button" className="button secondary" onClick={ask} disabled={state === "thinking"}>Plan again</button>
        ) : null}
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}

      {state === "idle" && !plan && (
        <section className="pl-start" style={{ "--agent": AGENT.color }}>
          <Orb state="thinking" />
          <div>
            <p className="ag-who"><b>{AGENT.name}</b> · {AGENT.role}</p>
            <p className="pl-start-text">{AGENT.name} reads this student's timetable, measures every break and walk, and looks for better groups with a free seat.</p>
          </div>
          <button type="button" className="button primary" onClick={ask}><Sparkles size={15} aria-hidden="true" /> Plan this week</button>
        </section>
      )}

      {state === "thinking" && <AgentThinking agent={AGENT} steps={STEPS} />}

      {state === "done" && plan && (
        <>
          <section className="pl-verdict" style={{ "--agent": plan.agent.color }}>
            <Orb state={best ? "ok" : "ok"} />
            <div>
              <p className="ag-who"><b>{plan.agent.name}</b> · {plan.agent.role}</p>
              <p className="pl-verdict-title">{best ? "A better week is possible" : "This week is already well planned"}</p>
              <p className="pl-verdict-text">{best ? (plan.reason || "These changes reduce the waiting and the problems in the schedule.") : "No other group with a free seat improves this schedule, so it can stay as it is."}</p>
            </div>
          </section>
          {best && <PlanCard plan={best} before={plan.before} best />}
          {others.length > 0 && (
            <details className="pl-others">
              <summary>{others.length} other option{others.length === 1 ? "" : "s"}</summary>
              <div className="pl-others-grid">{others.map((p) => <PlanCard key={p.key} plan={p} before={plan.before} />)}</div>
            </details>
          )}
          {best && <p className="dc-help">This is advice only. Moving the student to another group goes through the usual swap process.</p>}
        </>
      )}
      <p className="dc-help"><Link to={`/accessibility/schedule/${studentId}`}>See this student's walking times</Link></p>
    </div>
  );
}
