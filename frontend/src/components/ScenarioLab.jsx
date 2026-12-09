import { useMemo, useState } from "react";

import useScenarioPreview from "../hooks/useScenarioPreview.js";

const fmt = (n) => Number(n).toFixed(2);

/*
| The simulator's one working area (advisor and student):
|   - three starting paths (Safe, Steady, Stretch) worked out from the student's own record, never unrealistic
|   - one tap per grade, only grades that are realistic for this student are offered
|   - the projected CGPA as a likely range, with the target and a "what do I need" sentence
| Projections come from the server so the policy lives in one place.
*/
export default function ScenarioLab({ planning, baseline, target = null, scenarios, onChange, simulate, selectedName, onSelect, gradePoints = {} }) {
  const [active, setActive] = useState(0);
  const preview = useScenarioPreview(simulate, scenarios, Boolean(baseline));
  const results = new Map((preview.result?.scenarios ?? []).map((r) => [r.name, r]));
  const courses = useMemo(() => new Map(planning.courses.map((c) => [c.code, c])), [planning]);
  const scenario = scenarios[Math.min(active, scenarios.length - 1)];
  const result = results.get(scenario?.name);
  if (!scenario) return null;

  const credits = scenario.courses.reduce((sum, line) => sum + (courses.get(line.code)?.creditHours ?? 0), 0);
  const need = target && credits ? (target * (baseline.credits + credits) - baseline.cgpa * baseline.credits) / credits : null;
  const needGrade = need === null ? null : Object.entries(gradePoints).filter(([g, p]) => g !== "F" && p <= need + 1e-9).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const values = [baseline.cgpa, ...(target ? [target] : []), ...[...results.values()].flatMap((r) => [r.bestCgpa, r.worstCgpa])];
  const lo = Math.max(0.7, Math.min(...values) - 0.15);
  const hi = Math.min(5, Math.max(...values) + 0.15);
  const pos = (v) => `${((v - lo) / Math.max(hi - lo, 0.01)) * 100}%`;
  const setGrade = (code, targetGrade) =>
    onChange(scenarios.map((s) => (s === scenario ? { ...s, courses: s.courses.map((line) => (line.code === code ? { ...line, targetGrade } : line)) } : s)));

  return (
    <div className="sl">
      <div className="sl-tiles" role="tablist" aria-label="Scenarios">
        {scenarios.map((s, i) => {
          const r = results.get(s.name);
          const meets = r && target ? r.projectedCgpa <= target : null;
          return (
            <div key={s.name} className={`sl-tile${i === active ? " on" : ""}`}>
              <button type="button" role="tab" aria-selected={i === active} onClick={() => setActive(i)}>
                <span className="sl-name">{s.name}</span>
                <strong>{r ? fmt(r.projectedCgpa) : "…"}</strong>
                <small>{r ? `likely ${fmt(r.bestCgpa)} to ${fmt(r.worstCgpa)}` : "calculating"}</small>
                {meets !== null && <em className={meets ? "ok" : ""}>{meets ? "Meets target" : `${fmt(r.projectedCgpa - target)} above target`}</em>}
              </button>
              {onSelect && (
                <label className="sl-rec"><input type="radio" name="recommended" checked={selectedName === s.name} onChange={() => onSelect(s.name)} /> Recommend this</label>
              )}
            </div>
          );
        })}
      </div>

      {preview.error && <p className="ai-warning" role="alert">{preview.error}</p>}

      <div className="sl-bar" aria-label="Projected CGPA range">
        <div className="sl-track">
          {result && <span className="sl-band" style={{ left: pos(result.bestCgpa), width: `calc(${pos(result.worstCgpa)} - ${pos(result.bestCgpa)})` }} />}
          <span className="sl-now" style={{ left: pos(baseline.cgpa) }}><b>Now {fmt(baseline.cgpa)}</b></span>
          {target && <span className="sl-goal" style={{ left: pos(target) }}><b>Target {fmt(target)}</b></span>}
          {result && <span className="sl-dot" style={{ left: pos(result.projectedCgpa) }} />}
        </div>
        <div className="sl-ends"><span>Better</span><span>Worse</span></div>
      </div>

      {need !== null && (
        <p className="sl-need">
          {planning.bounds && target < planning.bounds.minTarget - 1e-9
            ? `${fmt(target)} is beyond what this record realistically supports this term (about ${fmt(planning.bounds.minTarget)} at best).`
            : needGrade
              ? <>To reach {fmt(target)} the student needs an average of about <b>{needGrade}</b> across these {credits} credits.</>
              : "Already on track with any passing grades."}
          <span> Likely range {result ? `${fmt(result.bestCgpa)} to ${fmt(result.worstCgpa)}` : "…"}. Estimate, not a promise.</span>
        </p>
      )}

      <ul className="sl-rows">
        {scenario.courses.map((line) => {
          const c = courses.get(line.code);
          if (!c) return null;
          return (
            <li key={line.code} className="sl-row">
              <div className="sl-course">
                <strong>{c.code} <span>{c.creditHours} credits</span></strong>
                <small>{c.name}</small>
                <div className="sl-tags">
                  {c.failedBefore && <span className="sl-tag warn">Failed before</span>}
                  {c.project && <span className="sl-tag">Project</span>}
                  {c.difficulty && <span className="sl-tag" title={`${c.difficulty.sampleSize} past results, ${c.difficulty.period ?? ""}`}>{c.difficulty.label} · {c.difficulty.sampleSize} results</span>}
                  <span className="sl-tag soft">Usually {c.usual.grade}{c.usual.fallback ? " (CGPA)" : ""}</span>
                </div>
              </div>
              <div className="sl-chips" role="group" aria-label={`Target grade for ${c.code}`}>
                {c.options.map((grade) => (
                  <button key={grade} type="button" className={line.targetGrade === grade ? "on" : ""} aria-pressed={line.targetGrade === grade} onClick={() => setGrade(line.code, grade)}>{grade}</button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {result?.workloadFlags?.length > 0 && <ul className="ai-flags">{result.workloadFlags.slice(0, 2).map((flag) => <li key={flag}>⚠ {flag}</li>)}</ul>}
    </div>
  );
}
