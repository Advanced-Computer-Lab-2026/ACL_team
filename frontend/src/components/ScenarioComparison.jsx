const fmt = (value) => Number(value).toFixed(2);

/**
 * Visual comparison of projected CGPA outcomes. On the GUC scale a LOWER value
 * is better, so the track runs from better (left) to worse (right).
 */
export default function ScenarioComparison({ baseline, target = null, scenarios = [], selectedName, loading = false, error = "" }) {
  if (!baseline) return <p className="ai-muted">A current official CGPA is required to project scenarios.</p>;
  const values = [baseline.cgpa, ...(target ? [target] : []), ...scenarios.map((s) => s.projectedCgpa)];
  const min = Math.max(0.7, Math.min(...values) - 0.25);
  const max = Math.min(5, Math.max(...values) + 0.25);
  const pos = (value) => `${((value - min) / Math.max(max - min, 0.01)) * 100}%`;

  return (
    <div className={`ai-compare${loading ? " is-loading" : ""}`} aria-live="polite">
      <div className="ai-compare-head">
        <h3>Projected CGPA comparison</h3>
        <span className="ai-compare-legend">
          <i className="dot base" /> Current {fmt(baseline.cgpa)}
          {target ? <><i className="dot goal" /> Target {fmt(target)}</> : null}
          <small>{loading ? "Recalculating…" : "Lower is better"}</small>
        </span>
      </div>
      {error && <p className="ai-warning" role="alert">{error}</p>}
      {!scenarios.length && !error && <p className="ai-muted">Add at least one course to each scenario to see projections.</p>}
      {scenarios.map((scenario) => {
        const delta = scenario.projectedCgpa - baseline.cgpa;
        const meets = target ? scenario.projectedCgpa <= target : null;
        const left = Math.min(baseline.cgpa, scenario.projectedCgpa);
        const width = Math.abs(delta);
        return (
          <article className={`ai-compare-row${scenario.name === selectedName ? " is-selected" : ""}`} key={scenario.name}>
            <header>
              <strong>{scenario.name}{scenario.name === selectedName ? " · Recommended" : ""}</strong>
              <span className={`ai-outcome ${delta < -0.004 ? "better" : delta > 0.004 ? "worse" : "same"}`}>
                {fmt(scenario.projectedCgpa)} ({delta <= 0 ? "" : "+"}{fmt(delta)})
              </span>
            </header>
            <div className="ai-track" role="img" aria-label={`${scenario.name}: projected CGPA ${fmt(scenario.projectedCgpa)} versus current ${fmt(baseline.cgpa)}`}>
              <span className={`ai-track-fill ${delta <= 0 ? "better" : "worse"}`} style={{ left: pos(left), width: `calc(${pos(left + width)} - ${pos(left)})` }} />
              <span className="ai-mark base" style={{ left: pos(baseline.cgpa) }} />
              {target ? <span className="ai-mark goal" style={{ left: pos(target) }} /> : null}
              <span className="ai-mark result" style={{ left: pos(scenario.projectedCgpa) }} />
            </div>
            <p className="ai-compare-meta">
              {scenario.termLabel} · <strong>{scenario.plannedCreditHours}</strong> credits · scenario GPA {fmt(scenario.plannedGpa)}
              {meets !== null && <span className={`ai-goal-badge ${meets ? "met" : "unmet"}`}>{meets ? "Meets target" : `${fmt(scenario.projectedCgpa - target)} above target`}</span>}
            </p>
            {scenario.workloadFlags?.length > 0 && (
              <ul className="ai-flags">{scenario.workloadFlags.map((flag) => <li key={flag}>⚠ {flag}</li>)}</ul>
            )}
          </article>
        );
      })}
      <p className="ai-assumption-note">Estimates under the confirmed all-graded-attempts policy, not guarantees. Credit hours and course history are shown separately — equal credits do not mean equal workload.</p>
    </div>
  );
}
