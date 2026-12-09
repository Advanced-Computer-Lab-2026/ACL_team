import useScenarioPreview from "../hooks/useScenarioPreview.js";

const fmt = (n) => Number(n).toFixed(2);

/*
| The advisor's plan in one table: every course with the grade to aim for and one short reason it is there.
| The result strip above it shows where the CGPA ends up and whether it meets the student's target.
| Grades offered are limited to what is realistic for this student, and projections come from the server.
*/
export default function PlanTable({ planning, baseline, target, scenarios, selectedName, onChange, simulate }) {
  const preview = useScenarioPreview(simulate, scenarios, Boolean(baseline));
  const at = Math.max(0, scenarios.findIndex((s) => s.name === selectedName));
  const plan = scenarios[at];
  const result = (preview.result?.scenarios ?? []).find((r) => r.name === plan?.name);
  const courses = new Map(planning.courses.map((c) => [c.code, c]));
  if (!plan) return null;

  const credits = plan.courses.reduce((sum, line) => sum + (courses.get(line.code)?.creditHours ?? 0), 0);
  const gap = result ? result.projectedCgpa - target : null;
  const meets = gap !== null && gap <= 1e-9;
  const setGrade = (code, targetGrade) =>
    onChange(scenarios.map((s, i) => (i === at ? { ...s, courses: s.courses.map((line) => (line.code === code ? { ...line, targetGrade } : line)) } : s)));

  return (
    <div className="plt">
      <div className={`plt-result${meets ? " ok" : ""}`}>
        <div><small>CGPA now</small><b>{fmt(baseline.cgpa)}</b></div>
        <span className="plt-arrow" aria-hidden="true">→</span>
        <div><small>After this plan ({credits} credits)</small><b>{result ? fmt(result.projectedCgpa) : "…"}</b></div>
        <p>
          {result ? (meets
            ? <>Meets the student's target of {fmt(target)}.</>
            : <>{fmt(gap)} above the target of {fmt(target)}. Raise a grade, or suggest a different target below.</>) : "Calculating..."}
          {result && <small> Likely range {fmt(result.bestCgpa)} to {fmt(result.worstCgpa)}. An estimate, not a promise.</small>}
        </p>
      </div>
      {preview.error && <p className="ai-warning" role="alert">{preview.error}</p>}

      <ul className="plt-rows">
        {plan.courses.map((line) => {
          const c = courses.get(line.code);
          if (!c) return null;
          return (
            <li key={line.code}>
              <div className="plt-course">
                <strong>{c.code} <span>{c.name}</span></strong>
                <small>{c.why}</small>
              </div>
              <div className="plt-grades" role="group" aria-label={`Grade to aim for in ${c.code}`}>
                {c.options.map((grade) => (
                  <button key={grade} type="button" className={line.targetGrade === grade ? "on" : ""} aria-pressed={line.targetGrade === grade} onClick={() => setGrade(line.code, grade)}>{grade}</button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {result?.workloadFlags?.length > 0 && <p className="plt-flag">⚠ {result.workloadFlags[0]}</p>}
    </div>
  );
}
