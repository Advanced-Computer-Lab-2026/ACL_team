import { Plus, X } from "lucide-react";

import useScenarioPreview from "../hooks/useScenarioPreview.js";

const fmt = (n) => Number(n).toFixed(2);

// The easier version a student can compare against: every grade one step lower than the advisor's
function easierOf(plan, courses) {
  return plan.map((line) => {
    const options = courses.get(line.code)?.options ?? [];
    const at = options.indexOf(line.targetGrade);
    return { code: line.code, targetGrade: at < 0 ? line.targetGrade : options[Math.min(at + 1, options.length - 1)] };
  });
}

export function buildScenarios(plan, planning, termLabel) {
  const courses = new Map(planning.courses.map((c) => [c.code, c]));
  return [
    { name: "Plan A", termLabel, courses: plan },
    { name: "Easier plan", termLabel, courses: easierOf(plan, courses) },
  ];
}

/*
| The advisor builds the plan: pick courses from the pool and choose a grade for each.
| Every course shows its weight: its credit hours, whether it is a project, and how far it can move the student's CGPA
| (the bar). Heavier courses lift the CGPA faster. The result strip updates live from the server's calculation.
*/
export default function PlanBuilder({ planning, baseline, target, plan, onPlan, simulate, termLabel }) {
  const courses = new Map(planning.courses.map((c) => [c.code, c]));
  const scenarios = buildScenarios(plan, planning, termLabel);
  const preview = useScenarioPreview(simulate, scenarios, plan.length > 0);
  const result = plan.length ? (preview.result?.scenarios ?? []).find((r) => r.name === "Plan A") : null;
  const inPlan = new Set(plan.map((l) => l.code));
  const pool = planning.courses
    .filter((c) => !inPlan.has(c.code))
    .sort((a, b) => b.lift - a.lift || Number(b.project) - Number(a.project) || b.creditHours - a.creditHours);
  const top = Math.max(...planning.courses.map((c) => c.lift), 0.01);
  const credits = plan.reduce((sum, l) => sum + (courses.get(l.code)?.creditHours ?? 0), 0);
  const gap = result ? result.projectedCgpa - target : null;
  const meets = gap !== null && gap <= 1e-9;

  const add = (c) => onPlan([...plan, { code: c.code, targetGrade: c.steady }]);
  const remove = (code) => onPlan(plan.filter((l) => l.code !== code));
  const setGrade = (code, targetGrade) => onPlan(plan.map((l) => (l.code === code ? { ...l, targetGrade } : l)));

  return (
    <div className="pb">
      <section className="pb-plan" aria-label="The plan">
        <header><h3>Plan A <small>the plan the student will follow</small></h3></header>

        <div className={`plt-result${meets ? " ok" : ""}`}>
          <div><small>CGPA now</small><b>{fmt(baseline.cgpa)}</b></div>
          <span className="plt-arrow" aria-hidden="true">→</span>
          <div><small>After the plan ({credits} credits)</small><b>{result ? fmt(result.projectedCgpa) : "—"}</b></div>
          <p>
            {!plan.length ? "Add courses and choose a grade for each to see the prediction."
              : !result ? "Calculating..."
              : meets ? <>Meets the target of {fmt(target)}.</>
              : <>{fmt(gap)} above the target of {fmt(target)}. Add a course or raise a grade.</>}
            {result && <small> Likely range {fmt(result.bestCgpa)} to {fmt(result.worstCgpa)}. An estimate, not a promise.</small>}
          </p>
        </div>
        {preview.error && <p className="ai-warning" role="alert">{preview.error}</p>}

        {plan.length > 0 ? (
          <ul className="pb-rows">
            {plan.map((line) => {
              const c = courses.get(line.code);
              if (!c) return null;
              return (
                <li key={line.code}>
                  <div className="pb-row-name">
                    <strong>{c.code} <span>{c.creditHours} cr{c.project ? " · project" : ""}</span></strong>
                    <small>{c.name}</small>
                  </div>
                  <div className="plt-grades" role="group" aria-label={`Grade to aim for in ${c.code}`}>
                    {c.options.map((grade) => (
                      <button key={grade} type="button" className={line.targetGrade === grade ? "on" : ""} aria-pressed={line.targetGrade === grade} onClick={() => setGrade(line.code, grade)}>{grade}</button>
                    ))}
                  </div>
                  <button type="button" className="pb-remove" aria-label={`Remove ${c.code} from the plan`} onClick={() => remove(line.code)}><X size={15} aria-hidden="true" /></button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="pb-empty">No courses yet. Pick courses below, then choose the grade the student should aim for in each.</p>
        )}
        {plan.length > 0 && <p className="pb-foot">An easier plan (one grade lower in each course) is added automatically so the student can compare.{result?.workloadFlags?.[0] ? ` ⚠ ${result.workloadFlags[0]}` : ""}</p>}
      </section>

      <section className="pb-pool" aria-label="Courses to add">
        <header>
          <h3>Add courses <small>{pool.length} left · a longer bar lowers the CGPA more</small></h3>
          {pool.length > 1 && <button type="button" className="sim-link" onClick={() => onPlan([...plan, ...pool.map((c) => ({ code: c.code, targetGrade: c.steady }))])}>Add all</button>}
        </header>
        <ul className="pb-tiles">
          {pool.map((c) => (
            <li key={c.code}>
              <button type="button" className="pb-tile" onClick={() => add(c)} aria-label={`Add ${c.code} to the plan`} title={`${c.name} · ${c.why} · can lower the CGPA by up to ${fmt(c.lift)}`}>
                <span className="pb-tile-top">
                  <strong>{c.code}</strong>
                  <em>{c.creditHours} cr</em>
                  {c.project && <em className="gold">Project</em>}
                  {c.failedBefore && <em className="red">Retake</em>}
                </span>
                <span className="pb-tile-name">{c.name}</span>
                <span className="pb-tile-lift">
                  <span className="pb-weight"><i style={{ width: `${Math.max(6, (c.lift / top) * 100)}%` }} /></span>
                  <small>up to −{fmt(c.lift)}</small>
                </span>
                <span className="pb-tile-plus" aria-hidden="true"><Plus size={14} /></span>
              </button>
            </li>
          ))}
          {!pool.length && <li className="pb-done">Every course is in the plan.</li>}
        </ul>
      </section>
    </div>
  );
}
