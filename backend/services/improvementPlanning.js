import { ACADEMIC_SIMULATION_POLICY as POLICY } from "../config/academicSimulation.js";

/*
| Sprint 3 - Academic simulator: realistic, evidence-based starting points for an advisor.
|
| For every course ahead (the courses the student takes now and the failed ones to retake) it works out:
|   - what the student usually gets in related courses (same subject), or their CGPA when there is no history
|   - three starting grades: Safe, Steady, Stretch
|   - the BEST grade worth planning ("ceiling"): a few steps above what the student usually gets, never an A+ for a student
|     who has been getting D+. The server refuses anything better, so a scenario can never be unrealistic.
| Courses are ranked by how much they can lift the CGPA: credit weight x the room to improve, with failed courses first
| because they must be passed. Everything is an estimate for the advisor to adjust. Official grades are never changed.
| The CGPA maths follows the team's policy: every graded attempt counts (see config/academicSimulation.js).
*/

// Grades worth planning for. An F is never a target.
export const SCALE = Object.entries(POLICY.gradePoints)
  .filter(([grade]) => grade !== "F")
  .map(([grade, points]) => ({ grade, points }));
const LAST = SCALE.length - 1;
export const CEILING_STEPS = 2;
const round2 = (n) => Math.round(n * 100) / 100;
const clamp = (i) => Math.max(0, Math.min(LAST, i));
const stepOf = (points) => SCALE.reduce((best, g, i) => (Math.abs(g.points - points) < Math.abs(SCALE[best].points - points) ? i : best), 0);
const prefix = (code) => String(code).split(/\s+/)[0];

// The newest graded attempt of each course is what the student "usually" shows
function latestGraded(attempts) {
  const latest = new Map();
  for (const a of attempts) if (typeof a.gradePoints === "number" && a.creditHours > 0 && a.status !== "inProgress") latest.set(a.code, a);
  return latest;
}

export function planningContext({ snapshot, baseline, indicators = [], mode = "semester", pick = null }) {
  const latest = latestGraded(snapshot.attempts);
  const passed = new Set(snapshot.attempts.filter((a) => a.status === "passed").map((a) => a.code));
  const names = new Map(snapshot.courseOptions.map((c) => [c.code, c]));
  const current = new Set(snapshot.currentCourses.map((c) => c.code));
  const retakes = snapshot.failedCourses.filter((c) => !passed.has(c.code));
  const ahead = [...snapshot.currentCourses.map((c) => c.code), ...retakes.map((c) => c.code)].filter((code, i, all) => all.indexOf(code) === i);
  const difficulty = new Map(indicators.map((i) => [i.code, i]));
  // Cumulative mode: the next courses to choose from are the retakes plus what is still required
  const remaining = (snapshot.remainingCourses ?? []).filter((c) => c.creditHours > 0 && !passed.has(c.code) && !current.has(c.code));
  const candidates = [...retakes.map((c) => c.code), ...remaining.map((c) => c.code)].filter((code, i, all) => all.indexOf(code) === i);
  return { baseline, latest, names, current, retakes: new Set(retakes.map((c) => c.code)), ahead, difficulty, mode, pick: pick?.length ? pick : null, candidates };
}

// One short sentence: why this course is in the plan
const reasonFor = ({ code, failedBefore, project, creditHours, usual }) =>
  failedBefore ? "Failed before, must be passed"
  : project ? `Project course, ${creditHours} credits`
  : usual.fallback ? `${creditHours} credits`
  : `${creditHours} credits, usually ${usual.grade} in ${prefix(code)} courses`;

/*
| Which next courses to take, by how much they can help the CGPA:
|   - failed courses first (they must be passed)
|   - then the courses with the most credit weight in which this student usually does better than their CGPA
|   - filled up to a normal credit load, never more
*/
export function recommendNext(ctx, maxLoad = POLICY.heavyCreditLoad) {
  const cgpa = ctx.baseline.cgpa;
  const rows = ctx.candidates
    .map((code) => {
      const meta = ctx.names.get(code);
      const b = boundsFor(code, ctx);
      const creditHours = meta?.creditHours ?? 0;
      const failedBefore = ctx.retakes.has(code);
      const project = /project/i.test(meta?.name ?? "");
      const lift = round2(creditHours * (cgpa - SCALE[b.steady].points));
      const why = reasonFor({ code, failedBefore, project, creditHours, usual: b.usual });
      return { code, name: meta?.name ?? code, creditHours, failedBefore, project, lift, why, usual: b.usual.grade };
    })
    .filter((r) => r.creditHours > 0)
    .sort((a, b) => Number(b.failedBefore) - Number(a.failedBefore) || b.lift - a.lift || b.creditHours - a.creditHours);
  let load = 0;
  return rows.map((r) => {
    const fits = (r.failedBefore || r.lift >= 0) && load + r.creditHours <= maxLoad;
    if (fits) load += r.creditHours;
    return { ...r, recommended: fits };
  });
}

function difficultyOf(ctx, code) {
  const d = ctx.difficulty.get(code);
  if (!d?.sufficientSample || d.failureRate === null) return null;
  const level = d.failureRate >= POLICY.highFailureRate ? 3 : d.failureRate < 0.08 ? 1 : 2;
  return { level, label: ["Gentle", "Moderate", "Demanding"][level - 1], sampleSize: d.sampleSize, failureRate: Math.round(d.failureRate * 100), period: d.period ? (d.period.from === d.period.to ? d.period.from : `${d.period.from} to ${d.period.to}`) : null };
}

// What this student realistically gets in a course, from their related results
export function boundsFor(code, ctx) {
  const related = [...ctx.latest.values()].filter((a) => a.code !== code && prefix(a.code) === prefix(code));
  const credits = related.reduce((s, a) => s + a.creditHours, 0);
  const average = credits ? related.reduce((s, a) => s + a.gradePoints * a.creditHours, 0) / credits : ctx.baseline.cgpa;
  const difficulty = difficultyOf(ctx, code);
  const steady = clamp(stepOf(average) + (difficulty?.level === 3 ? 1 : 0));
  return {
    steady,
    safe: Math.min(LAST, steady + 1),
    stretch: clamp(steady - 1),
    ceiling: clamp(steady - CEILING_STEPS),
    usual: { grade: SCALE[stepOf(average)].grade, from: related.slice(-3).map((a) => `${a.code} ${a.grade}`), fallback: !related.length },
    difficulty,
  };
}

// Why a grade is refused, or null when it is realistic. F and anything above the ceiling are refused.
export function unrealistic(code, grade, ctx) {
  if (grade === "F") return `Plan a passing grade for ${code}.`;
  const b = boundsFor(code, ctx);
  const i = SCALE.findIndex((g) => g.grade === grade);
  if (i >= 0 && i < b.ceiling) return `${grade} is not realistic for ${code} from this student's record. The best worth planning is ${SCALE[b.ceiling].grade}.`;
  return null;
}

const projected = (baseline, lines) => {
  const points = baseline.points + lines.reduce((s, l) => s + l.points * l.credits, 0);
  const credits = baseline.credits + lines.reduce((s, l) => s + l.credits, 0);
  return points / credits;
};

export function suggestions(ctx, targetCgpa = null) {
  const { baseline } = ctx;
  const codes = ctx.mode === "cumulative" ? (ctx.pick ?? recommendNext(ctx).filter((r) => r.recommended).map((r) => r.code)) : ctx.ahead;
  const rows = codes
    .map((code) => {
      const meta = ctx.names.get(code);
      const b = boundsFor(code, ctx);
      return { code, name: meta?.name ?? code, creditHours: meta?.creditHours ?? 0, retake: ctx.retakes.has(code) && !ctx.current.has(code), failedBefore: ctx.retakes.has(code), project: /project/i.test(meta?.name ?? ""), ...b };
    })
    .filter((c) => c.creditHours > 0)
    .sort((a, b) => Number(b.failedBefore) - Number(a.failedBefore) || b.creditHours - a.creditHours);

  const line = (c, key) => ({ points: SCALE[c[key]].points, credits: c.creditHours });
  const all = (key) => rows.map((c) => line(c, key));
  const termLabel = ctx.mode === "cumulative" ? "Next courses" : "This term";
  const scenario = (name, key) => ({ name, termLabel, courses: rows.map((c) => ({ code: c.code, targetGrade: SCALE[c[key]].grade })) });

  // The plan built for the student's target: start from the usual grades, then lift the courses that move the CGPA most
  // (failed courses and heavy credits first) until the target is met or every course is at its best realistic grade
  const picked = rows.map((c) => c.steady);
  const at = () => projected(baseline, rows.map((c, i) => ({ points: SCALE[picked[i]].points, credits: c.creditHours })));
  while (targetCgpa !== null && rows.length && at() > targetCgpa + 1e-9) {
    let best = -1;
    let bestGain = 0;
    rows.forEach((c, i) => {
      if (picked[i] <= c.ceiling) return;
      const gain = c.creditHours * (SCALE[picked[i]].points - SCALE[picked[i] - 1].points) * (c.failedBefore ? 1.5 : 1);
      if (gain > bestGain) { bestGain = gain; best = i; }
    });
    if (best < 0) break;
    picked[best] -= 1;
  }
  const targetPlan = { name: "Target plan", termLabel, courses: rows.map((c, i) => ({ code: c.code, targetGrade: SCALE[picked[i]].grade })) };

  // How much each course can lift the CGPA when it goes from Steady to its best realistic grade
  const steadyCgpa = rows.length ? projected(baseline, all("steady")) : baseline.cgpa;
  const leverAll = rows
    .map((c) => {
      const lines = rows.map((r) => line(r, r.code === c.code ? "ceiling" : "steady"));
      const gain = round2(steadyCgpa - projected(baseline, lines));
      const why = c.failedBefore ? "Failed before: must be passed" : c.project ? "Project course" : c.creditHours >= 6 ? "Heaviest credit weight" : "Credit weight";
      return { code: c.code, name: c.name, creditHours: c.creditHours, gain, why, best: SCALE[c.ceiling].grade, failedBefore: c.failedBefore };
    })
    ;
  const levers = leverAll
    .filter((l) => l.gain > 0)
    .sort((a, b) => Number(b.failedBefore) - Number(a.failedBefore) || b.gain - a.gain)
    .slice(0, 3);

  // GUC scale: lower is better. A target is never worse than the CGPA now (maxTarget), and never better than the
  // best this record supports (minTarget, rounded towards the reachable side). When even the best realistic grades
  // would not lower the CGPA, the only honest target is to keep the current one.
  const current = round2(baseline.cgpa);
  const bestReach = rows.length ? projected(baseline, all("ceiling")) : baseline.cgpa;
  const canImprove = bestReach < current - 1e-9;
  const reachable = Math.ceil(bestReach * 100 - 1e-9) / 100;
  const bounds = { realisticBest: round2(bestReach), minTarget: canImprove ? Math.min(reachable, current) : current, maxTarget: current, canImprove };
  const within = (value) => Math.min(bounds.maxTarget, Math.max(bounds.minTarget, value));
  const stretch = rows.length ? round2(projected(baseline, all("stretch"))) : null;
  const suggestedTarget = targetCgpa ?? (stretch === null ? null : within(stretch));

  return {
    courses: rows.map((c) => ({
      code: c.code, name: c.name, creditHours: c.creditHours, why: reasonFor(c), lift: leverAll.find((l) => l.code === c.code)?.gain ?? 0, retake: c.retake, failedBefore: c.failedBefore, project: c.project, usual: c.usual, difficulty: c.difficulty,
      steady: SCALE[c.steady].grade, safe: SCALE[c.safe].grade, stretch: SCALE[c.stretch].grade, ceiling: SCALE[c.ceiling].grade,
      options: SCALE.slice(c.ceiling).map((g) => g.grade),
    })),
    scenarios: rows.length ? [targetPlan, scenario("Easier plan", "safe")] : [],
    next: ctx.mode === "cumulative" ? recommendNext(ctx) : null,
    levers,
    bounds,
    suggestedTarget,
  };
}
