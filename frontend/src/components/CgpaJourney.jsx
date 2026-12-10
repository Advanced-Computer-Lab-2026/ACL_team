const W = 900;
const H = 380;
const PAD = { l: 64, r: 120, t: 40, b: 70 };
const fmt = (n) => Number(n).toFixed(2);

// The CGPA after each course is added, biggest credit weight first. Same arithmetic as the server: every graded attempt counts.
function path(content, scenario) {
  const courses = [...scenario.courses].sort((a, b) => b.creditHours - a.creditHours);
  let points = content.baselineCgpa * content.baselineGpaCredits;
  let credits = content.baselineGpaCredits;
  const steps = [{ label: "Now", cgpa: content.baselineCgpa }];
  for (const c of courses) {
    points += c.gradePoints * c.creditHours;
    credits += c.creditHours;
    steps.push({ label: c.code, grade: c.targetGrade, cgpa: points / credits });
  }
  return steps;
}

/*
| "CGPA journey": the student's prediction as one picture. Starting at today's CGPA, every course in the plan nudges the line
| toward (or away from) the target, biggest courses first. Higher on the chart is a better (lower) CGPA.
| The chosen plan is the solid line; the other plan is dashed, so the student sees what an easier route would give.
*/
export default function CgpaJourney({ content }) {
  const main = content.scenarios.find((s) => s.name === content.selectedScenarioName) ?? content.scenarios[0];
  const other = content.scenarios.find((s) => s !== main);
  const a = path(content, main);
  const b = other ? path(content, other) : null;
  const target = content.targetCgpa;
  const all = [...a.map((p) => p.cgpa), ...(b ?? []).map((p) => p.cgpa), target, main.bestCgpa ?? a.at(-1).cgpa, main.worstCgpa ?? a.at(-1).cgpa];
  const lo = Math.min(...all) - 0.04;
  const hi = Math.max(...all) + 0.04;
  const x = (i, n) => PAD.l + (i / Math.max(n - 1, 1)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + ((v - lo) / Math.max(hi - lo, 0.01)) * (H - PAD.t - PAD.b);
  const line = (steps) => steps.map((p, i) => `${i ? "L" : "M"} ${x(i, steps.length)} ${y(p.cgpa)}`).join(" ");
  const last = a.at(-1);
  const lastX = x(a.length - 1, a.length);
  const meets = last.cgpa <= target + 1e-9;
  const area = `${line(a)} L ${lastX} ${H - PAD.b} L ${x(0, a.length)} ${H - PAD.b} Z`;

  return (
    <figure className="cj">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Predicted CGPA goes from ${fmt(a[0].cgpa)} to ${fmt(last.cgpa)}; the target is ${fmt(target)}`}>
        <defs>
          <linearGradient id="cj-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7a2e3a" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#7a2e3a" stopOpacity="0" />
          </linearGradient>
        </defs>

        <line className="cj-target" x1={PAD.l} x2={W - PAD.r + 20} y1={y(target)} y2={y(target)} />
        <text className="cj-target-label" x={W - PAD.r + 26} y={y(target) + 4}>Target {fmt(target)}</text>

        <path className="cj-area" d={area} fill="url(#cj-fill)" />
        {b && <path className="cj-alt" d={line(b)} />}
        {b && <text className="cj-alt-label" x={x(b.length - 1, b.length) + 12} y={y(b.at(-1).cgpa) + 4}>{other.name} {fmt(b.at(-1).cgpa)}</text>}

        {main.bestCgpa != null && (
          <g className="cj-range">
            <line x1={lastX} x2={lastX} y1={y(main.bestCgpa)} y2={y(main.worstCgpa)} />
            <line x1={lastX - 7} x2={lastX + 7} y1={y(main.bestCgpa)} y2={y(main.bestCgpa)} />
            <line x1={lastX - 7} x2={lastX + 7} y1={y(main.worstCgpa)} y2={y(main.worstCgpa)} />
          </g>
        )}

        <path className="cj-line" d={line(a)} pathLength="1" />
        {a.map((p, i) => (
          <g key={`${p.label}${i}`} className="cj-stop" style={{ animationDelay: `${0.15 * i}s` }}>
            <circle cx={x(i, a.length)} cy={y(p.cgpa)} r={i === a.length - 1 ? 9 : 6} className={i === a.length - 1 ? (meets ? "end ok" : "end") : ""} />
            <text className="cj-val" x={x(i, a.length)} y={y(p.cgpa) - 14}>{fmt(p.cgpa)}</text>
            <text className="cj-code" x={x(i, a.length)} y={H - PAD.b + 22}>{p.label}</text>
            {p.grade && <text className="cj-grade" x={x(i, a.length)} y={H - PAD.b + 40}>aim for {p.grade}</text>}
          </g>
        ))}
        <text className="cj-axis" x={PAD.l - 10} y={PAD.t - 16}>Better ↑</text>
      </svg>
      <figcaption>
        <b className={meets ? "ok" : ""}>{meets ? "On track:" : "Close, but short:"}</b> the plan takes your CGPA from {fmt(a[0].cgpa)} to about <b>{fmt(last.cgpa)}</b>
        {main.bestCgpa != null && <>, likely between {fmt(main.bestCgpa)} and {fmt(main.worstCgpa)}</>}. Courses are added biggest first. An estimate, not a promise.
      </figcaption>
    </figure>
  );
}
