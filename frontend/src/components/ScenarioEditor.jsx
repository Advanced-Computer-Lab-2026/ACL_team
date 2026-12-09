const GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "F"];
const PRESETS = ["A", "B", "C"];

/**
 * Controlled editor for what-if scenarios. Used by advisors (selectable, to
 * recommend one scenario) and by students (personal exploration only).
 */
export default function ScenarioEditor({
  scenarios,
  onChange,
  courseOptions,
  gradePoints = {},
  selectedName,
  onSelect,
  maxScenarios = 5,
}) {
  const creditsByCode = new Map(courseOptions.map((course) => [course.code, course.creditHours]));
  const update = (index, patch) => {
    const next = scenarios.map((scenario, i) => (i === index ? { ...scenario, ...patch } : scenario));
    onChange(next, patch.name !== undefined && selectedName === scenarios[index].name ? patch.name : undefined);
  };
  const updateCourse = (index, courseIndex, patch) =>
    update(index, {
      courses: scenarios[index].courses.map((course, i) => (i === courseIndex ? { ...course, ...patch } : course)),
    });
  const addCourse = (index) => {
    const used = new Set(scenarios[index].courses.map((course) => course.code));
    const next = courseOptions.find((course) => !used.has(course.code));
    if (next) update(index, { courses: [...scenarios[index].courses, { code: next.code, targetGrade: "C" }] });
  };
  const addScenario = () => {
    if (scenarios.length >= maxScenarios) return;
    onChange([...scenarios, { name: `Scenario ${scenarios.length + 1}`, termLabel: "Next term", courses: [] }]);
  };
  const removeScenario = (index) => {
    const next = scenarios.filter((_, i) => i !== index);
    onChange(next, scenarios[index].name === selectedName ? next[0]?.name : undefined);
  };
  const duplicateScenario = (index) => {
    if (scenarios.length >= maxScenarios) return;
    const source = scenarios[index];
    onChange([...scenarios, { ...source, name: `${source.name} copy`.slice(0, 60), courses: source.courses.map((c) => ({ ...c })) }]);
  };

  return (
    <div className="ai-editor">
      <div className="ai-scenario-grid">
        {scenarios.map((scenario, index) => {
          const used = new Set(scenario.courses.map((course) => course.code));
          const credits = scenario.courses.reduce((sum, course) => sum + (creditsByCode.get(course.code) ?? 0), 0);
          return (
            <section className={`ai-scenario-card${selectedName === scenario.name ? " is-selected" : ""}`} key={index}>
              <header className="ai-scenario-heading">
                {onSelect ? (
                  <label className="ai-radio-label">
                    <input type="radio" name="selectedScenario" checked={selectedName === scenario.name} onChange={() => onSelect(scenario.name)} />
                    <span>Recommended</span>
                  </label>
                ) : <span className="ai-chip">Scenario {index + 1}</span>}
                <span className="ai-credit-pill">{credits} credits</span>
              </header>
              <label className="ai-field"><span>Name</span><input value={scenario.name} maxLength={60} required onChange={(e) => update(index, { name: e.target.value })} /></label>
              <label className="ai-field"><span>Semester / workload label</span><input value={scenario.termLabel} maxLength={80} required placeholder="e.g. Next Spring" onChange={(e) => update(index, { termLabel: e.target.value })} /></label>

              <div className="ai-scenario-courses">
                {scenario.courses.map((course, courseIndex) => (
                  <div className="ai-planned-course" key={course.code + courseIndex}>
                    <label className="ai-field">
                      <span>Course</span>
                      <select value={course.code} onChange={(e) => updateCourse(index, courseIndex, { code: e.target.value })}>
                        {courseOptions.map((option) => (
                          <option key={option.code} value={option.code} disabled={used.has(option.code) && option.code !== course.code}>
                            {option.code} · {option.name} ({option.creditHours} cr)
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="ai-field">
                      <span>Target grade</span>
                      <select value={course.targetGrade} onChange={(e) => updateCourse(index, courseIndex, { targetGrade: e.target.value })}>
                        {GRADES.map((grade) => <option key={grade} value={grade}>{grade}{gradePoints[grade] !== undefined ? ` · ${gradePoints[grade]}` : ""}</option>)}
                      </select>
                    </label>
                    <button type="button" className="button quiet" aria-label={`Remove ${course.code}`} onClick={() => update(index, { courses: scenario.courses.filter((_, i) => i !== courseIndex) })}>✕</button>
                  </div>
                ))}
                {!scenario.courses.length && <p className="ai-muted">No courses yet. Add courses to calculate this scenario.</p>}
              </div>

              <div className="ai-scenario-tools">
                <button type="button" className="button secondary" disabled={scenario.courses.length >= 15 || courseOptions.length <= used.size} onClick={() => addCourse(index)}>+ Add course</button>
                {scenario.courses.length > 0 && (
                  <span className="ai-presets" role="group" aria-label="Set every grade">
                    <small>All to</small>
                    {PRESETS.map((grade) => (
                      <button type="button" className="ai-preset" key={grade} onClick={() => update(index, { courses: scenario.courses.map((c) => ({ ...c, targetGrade: grade })) })}>{grade}</button>
                    ))}
                  </span>
                )}
              </div>
              <div className="ai-scenario-footer">
                <button type="button" className="button quiet" disabled={scenarios.length >= maxScenarios} onClick={() => duplicateScenario(index)}>Duplicate</button>
                {scenarios.length > 2 && <button type="button" className="button quiet" onClick={() => removeScenario(index)}>Remove scenario</button>}
              </div>
            </section>
          );
        })}
      </div>
      <button type="button" className="button secondary" disabled={scenarios.length >= maxScenarios} onClick={addScenario}>+ Add scenario</button>
    </div>
  );
}
