import AcademicRecord from "../models/AcademicRecord.js";
import AllocationRound from "../models/AllocationRound.js";
import ProjectTopic, { GRADES } from "../models/ProjectTopic.js";
import Supervisor from "../models/Supervisor.js";
import { calculateBachelorEligibility } from "./advisingService.js";

/*
| The matching logic of the bachelor-project feature.
|
|   1. recommendTopics   what a student should rank: topics whose related courses the student did well in
|   2. allocate          who gets which topic: preferences first, then GPA when students want the same seat
|
| Grades: the transcript uses the GUC scale (0.7 best, 5.0 worst). Topics state their minimum GPA on the usual
| 4.0 scale, so a student's GPA is converted before it is compared.
*/

export const gpa4 = (gucGpa) => Math.max(0, Math.min(4, ((5 - gucGpa) / 4.3) * 4));

// A+ is 100 and every step down is 6 points less, so D is 40
const gradeStrength = (grade) => (GRADES.includes(grade) ? 100 - GRADES.indexOf(grade) * 6 : 0);
const atLeast = (grade, wanted) => GRADES.indexOf(grade) !== -1 && GRADES.indexOf(grade) <= GRADES.indexOf(wanted);

/* ------------------------------------------------------------------------------- recommendations */

// How well one student fits one topic (0-100), and why. `bestGrade` maps a course code to the student's best passed grade.
export function scoreTopic(student, topic, bestGrade) {
  const gpa = gpa4(student.gpa ?? 5);
  const reasons = [];
  const blockers = [];

  if (!topic.programs.includes(student.major)) blockers.push(`Open to ${topic.programs.join(" and ")} students only`);
  if (gpa < (topic.minGpa ?? 0)) blockers.push(`Needs a GPA of ${topic.minGpa.toFixed(1)} or more`);

  const strengths = [];
  for (const { courseCode, minGrade } of topic.requiredCourses) {
    const grade = bestGrade.get(courseCode);
    if (!grade) {
      blockers.push(`${courseCode} has not been passed yet`);
      strengths.push(0);
    } else if (!atLeast(grade, minGrade)) {
      blockers.push(`${courseCode} needs at least ${minGrade}, you have ${grade}`);
      strengths.push(gradeStrength(grade));
    } else {
      reasons.push(`${grade} in ${courseCode}`);
      strengths.push(gradeStrength(grade));
    }
  }

  const gpaStrength = (gpa / 4) * 100;
  const courseStrength = strengths.length ? strengths.reduce((a, b) => a + b, 0) / strengths.length : gpaStrength;
  const fit = Math.round(0.75 * courseStrength + 0.25 * gpaStrength);

  return { fit, eligible: blockers.length === 0, reasons, blockers };
}

async function bestGrades(studentId) {
  const records = await AcademicRecord.find({ student: studentId, status: "passed" }).select("courseCode grade").lean();
  const best = new Map();
  for (const { courseCode, grade } of records) {
    if (!best.has(courseCode) || GRADES.indexOf(grade) < GRADES.indexOf(best.get(courseCode))) best.set(courseCode, grade);
  }
  return best;
}

// The topics open in the current round, best fit first. Topics the student cannot take come last with the reason why.
export async function recommendTopics(student) {
  const round = await AllocationRound.findOne({ status: { $in: ["Open", "Draft"] } }).sort({ createdAt: -1 }).lean();
  const eligibility = await calculateBachelorEligibility(student);
  const base = { round: round ? { id: String(round._id), name: round.name, status: round.status, closesAt: round.closesAt, maxChoices: round.maxChoices } : null, bachelorEligible: eligibility.eligible, bachelorReasons: eligibility.reasons };
  if (!round) return { ...base, topics: [] };

  const [topics, grades] = await Promise.all([ProjectTopic.find({ round: round._id, status: "Open" }).lean(), bestGrades(student._id)]);
  const supervisors = new Map((await Supervisor.find({ _id: { $in: topics.map((t) => t.supervisor) } }).lean()).map((s) => [String(s._id), s]));

  const scored = topics.map((topic) => {
    const supervisor = supervisors.get(String(topic.supervisor));
    return {
      id: String(topic._id),
      title: topic.title,
      description: topic.description,
      area: topic.tags[0] ?? "General",
      tags: topic.tags,
      difficulty: topic.difficulty,
      capacity: topic.capacity,
      supervisor: supervisor ? `${supervisor.title} ${supervisor.fullName}` : null,
      ...scoreTopic(student, topic, grades),
    };
  });

  scored.sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.fit - a.fit || a.title.localeCompare(b.title));
  return { ...base, topics: scored };
}

/* ----------------------------------------------------------------------------------- allocation */

// Hungarian method: the cheapest way to give every row one column. cost is rows x cols with rows <= cols.
function assign(cost) {
  const n = cost.length;
  const m = cost[0]?.length ?? 0;
  const u = Array(n + 1).fill(0);
  const v = Array(m + 1).fill(0);
  const p = Array(m + 1).fill(0);
  const way = Array(m + 1).fill(0);

  for (let i = 1; i <= n; i += 1) {
    p[0] = i;
    let j0 = 0;
    const minv = Array(m + 1).fill(Infinity);
    const used = Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j += 1) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j += 1) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }

  const columnOfRow = Array(n).fill(-1);
  for (let j = 1; j <= m; j += 1) if (p[j]) columnOfRow[p[j] - 1] = j - 1;
  return columnOfRow;
}

/*
| students: [{ id, gpa (GUC scale), submittedAt, choices: [topicId, ...] in order }]
| topics:   [{ id, capacity, eligible?: (studentId) => boolean }]
|
| A choice is worth points: the first of N choices N points, the last 1. A student's points are multiplied by a
| weight between 1 and 1.5 that grows with their GPA. The engine then picks the placement with the highest total.
| So preferences decide first (most total points wins), and the GPA decides whenever students want the same seat.
| Equal totals are settled by earlier submission, then by id, so the same input always gives the same answer.
*/
export function allocate({ students, topics, maxChoices }) {
  const ordered = [...students].sort((a, b) => a.gpa - b.gpa || new Date(a.submittedAt) - new Date(b.submittedAt) || String(a.id).localeCompare(String(b.id)));

  const seats = [];
  for (const topic of topics) for (let i = 0; i < topic.capacity; i += 1) seats.push(topic);

  const BIG = 1e6;
  const weightOf = (student) => 1 + 0.5 * (gpa4(student.gpa) / 4);
  const profit = ordered.map((student) =>
    seats.map((seat) => {
      const rank = student.choices.indexOf(seat.id);
      if (rank === -1 || seat.eligible?.(student.id) === false) return 0;
      // a tiny extra for the better-ranked student keeps equal totals deterministic
      return (maxChoices - rank) * weightOf(student) * 1000;
    }),
  );

  // One spare "no project" seat per student, so everybody is always placed somewhere in the matrix
  const columns = seats.length + ordered.length;
  const cost = profit.map((row, i) => [...row.map((x) => BIG - x - (ordered.length - i) * 0.001 * (x > 0 ? 1 : 0)), ...Array(ordered.length).fill(BIG)]);
  for (const row of cost) while (row.length < columns) row.push(BIG);

  const chosen = assign(cost);
  return ordered.map((student, i) => {
    const column = chosen[i];
    const seat = column >= 0 && column < seats.length && profit[i][column] > 0 ? seats[column] : null;
    const rank = seat ? student.choices.indexOf(seat.id) + 1 : null;
    return { studentId: student.id, topicId: seat?.id ?? null, choiceNumber: rank };
  });
}
