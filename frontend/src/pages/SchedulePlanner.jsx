import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Sparkles } from "lucide-react";

import { AgentThinking } from "../components/AgentOrb.jsx";
import { message } from "../components/accommodationBits.jsx";
import { getPlan } from "../services/accessibilityService.js";
import "../styles/campus-map.css";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Karim, the Schedule Planner. The server works out a few complete plans (moving tutorials and labs to other groups of
| the same course and lecture group that still have a seat) and measures each one. Karim picks the best for this
| student and explains why. It is advice: moving to another group still goes through the usual swap process.
*/
const FIGURES = [["problems", "problems", true], ["tight", "tight breaks", true], ["idleMinutes", "min waiting", true], ["campusDays", "days on campus", true]];
const when = (g) => (g ? `${g.day} ${g.startTime}–${g.endTime} · ${g.room}` : "");

export default function SchedulePlanner() {
  const { studentId } = useParams();
  const [state, setState] = useState("idle");
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");

  async function ask() {
    setState("thinking");
    setError("");
    try {
      const [p] = await Promise.all([getPlan(studentId), new Promise((r) => setTimeout(r, 2600))]);
      setPlan(p);
      setState("done");
    } catch (err) {
      setError(message(err, "Karim could not plan right now."));
      setState("idle");
    }
  }
  useEffect(() => { setPlan(null); setState("idle"); }, [studentId]);

  const order = plan?.plans.map((p, i) => ({ p, i })).sort((a, b) => (b.i === plan.best) - (a.i === plan.best)) ?? [];

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ACCESSIBILITY · SCHEDULE PLANNER</p>
          <h1>{studentId ? (plan?.student.name ?? "Student") : "My schedule planner"}</h1>
          <p className="page-description">Karim looks at the gaps between classes, the walking times and the days you spend on campus, and suggests which tutorial or lab groups would make your week easier. It works for every student; with an approved arrangement, step-free routes are used.</p>
        </div>
        <button type="button" className="button primary" onClick={ask} disabled={state === "thinking"}><Sparkles size={15} aria-hidden="true" /> {plan ? "Plan again" : "Ask Karim"}</button>
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}
      {state === "thinking" && <AgentThinking agent={{ name: "Karim", role: "Schedule Planner", color: "#7b4aa0" }} />}

      {state === "done" && plan && (
        <>
          <div className={`ag-panel result ${plan.plans.length ? "ok" : ""}`} style={{ "--agent": plan.agent.color }}>
            <span className="ag-orb ok" aria-hidden="true"><i className="b1" /><i className="b2" /><i className="b3" /></span>
            <div className="ag-result">
              <p className="ag-who"><b>{plan.agent.name}</b> · {plan.agent.role}</p>
              <p className="ag-title">{plan.plans.length ? "I found a better week" : "Your week is already well planned"}</p>
              <p className="ag-body">
                {plan.plans.length ? (plan.reason || "These plans reduce the problems in your schedule.") : "No other group with a free seat improves your schedule, so I would keep it as it is."}
                {plan.plans.length > 0 && !plan.usedAgent ? " (Karim was not available, so the plans are ordered by the numbers alone.)" : ""}
              </p>
              <p className="ag-body">Now: {plan.before.problems} problems · {plan.before.tight} tight breaks · {plan.before.idleMinutes} min waiting · {plan.before.campusDays} days on campus{plan.mode === "stepfree" ? " · step-free routes" : ""}.</p>
            </div>
          </div>
          <div className="pl-grid">
            {order.map(({ p, i }) => (
              <section key={p.key} className={`pl-card${i === plan.best ? " best" : ""}`}>
                {i === plan.best && <span className="pl-pick">Karim's pick</span>}
                <h3>{p.headline}</h3>
                <ul className="pl-nums">
                  {FIGURES.map(([k, label]) => (
                    <li key={k} className={p.after[k] < plan.before[k] ? "good" : p.after[k] > plan.before[k] ? "worse" : ""}><b>{p.after[k]}</b>{label}</li>
                  ))}
                </ul>
                <ul className="pl-changes">
                  {p.changes.map((c) => (
                    <li key={`${c.course}-${c.type}`}><b>{c.course} {c.type}: group {c.from?.groupNumber} → group {c.to.groupNumber}</b><small>{when(c.from)}</small><small>to {when(c.to)}{c.to.instructor ? ` · ${c.to.instructor}` : ""}</small></li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {plan.plans.length > 0 && <p className="dc-help">Karim only advises. To move to another group, use the usual swap process or ask your advisor.</p>}
        </>
      )}
      <p className="dc-help"><Link to={studentId ? `/accessibility/schedule/${studentId}` : "/accessibility/schedule"}>See the walking times of this schedule</Link></p>
    </div>
  );
}
