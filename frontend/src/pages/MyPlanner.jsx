import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import PlannerMindMap from "../components/PlannerMindMap.jsx";
import { getMyAcademicImprovementPlans, getMyPlanner, saveMyPlanner } from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

const message = (error, fallback) => error?.response?.data?.error?.message || error?.message || fallback;

/*
| Student: "My planner", a private mind map of goals and targets. It has its own page, separate from the advisor's plan.
| The centre shows the CGPA target of the latest published plan, and ideas are offered from that plan's grades.
*/
export default function MyPlanner() {
  const [entries, setEntries] = useState(null);
  const [plan, setPlan] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getMyPlanner().then((r) => active && setEntries(r)).catch((err) => active && setError(message(err, "Your planner could not be loaded.")));
    getMyAcademicImprovementPlans().then((r) => active && setPlan(r[0] ?? null)).catch(() => {});
    return () => { active = false; };
  }, []);

  async function save(next) {
    const before = entries;
    setEntries(next);
    setSaving(true);
    try {
      setEntries(await saveMyPlanner(next));
    } catch (err) {
      setEntries(before);
      setError(message(err, "Your planner could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  const lines = plan?.content.scenarios.find((s) => s.name === plan.content.selectedScenarioName)?.courses ?? [];
  const ideas = [
    ...lines.slice(0, 2).map((l) => ({ goal: `Reach ${l.targetGrade} in ${l.code}`, target: l.targetGrade })),
    { goal: "Study a little every day", target: "1 hour" },
    { goal: "Meet my advisor", target: "monthly" },
    { goal: "Ask for tutoring when stuck", target: "" },
  ];

  return (
    <div className="ai-page sim-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · ACADEMIC IMPROVEMENT</p>
          <h1>My planner</h1>
          <p className="page-description">A private mind map of your goals and targets. Add a branch for anything you want to reach, and tap it when you do. Your advisor does not see it.</p>
        </div>
        <div className="ai-button-row">
          <Link className="button secondary" to="/academic-improvement/plan">My plan</Link>
          <Link className="button secondary" to="/academic-improvement">Improve my grades</Link>
        </div>
      </header>
      {error && <p className="error-message" role="alert">{error}</p>}
      {!entries && !error && <p className="ai-muted">Loading...</p>}
      {entries && (
        <section className="ai-panel sim-card">
          <PlannerMindMap title={plan ? "My CGPA goal" : "My goals"} value={plan ? plan.content.targetCgpa.toFixed(2) : "★"} entries={entries} onChange={save} busy={saving} ideas={ideas} />
        </section>
      )}
    </div>
  );
}
