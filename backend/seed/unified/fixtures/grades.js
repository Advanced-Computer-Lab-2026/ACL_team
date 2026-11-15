/*
 * GUC scale used by AcademicRecord and by getStudentTranscriptByYear:
 * A+ is 0.7 and F is 5.0. Lower is better.
 * A session GPA is the credit-hour weighted average of rows that have a
 * numeric gradePoints value, rounded with Number(value.toFixed(2)).
 * Failed attempts stay in that average. In-progress and unattended rows
 * have no grade points, so they stay out of it.
 */

export const PASSING_GRADES = Object.freeze([
  ["A+", 0.7],
  ["A", 1.0],
  ["A-", 1.3],
  ["B+", 1.7],
  ["B", 2.0],
  ["B-", 2.3],
  ["C+", 2.7],
  ["C", 3.0],
  ["C-", 3.3],
  ["D+", 3.7],
  ["D", 4.0],
]);

export const FAIL_GRADE = Object.freeze({ grade: "F", gradePoints: 5.0 });

const PASSING_TENTHS = PASSING_GRADES.map(([grade, points]) => [grade, Math.round(points * 10)]);

export function transcriptGpa(records) {
  const graded = records.filter((record) => typeof record.gradePoints === "number");
  const hours = graded.reduce((sum, record) => sum + record.creditHours, 0);

  if (!hours) return null;

  const points = graded.reduce((sum, record) => sum + record.gradePoints * record.creditHours, 0);

  return Number((points / hours).toFixed(2));
}

function roundsTo(totalTenths, hours, target) {
  return Number((totalTenths / (10 * hours)).toFixed(2)) === target;
}

export function assignPassingGrades(passedCourses, failedHours, failedPoints, targetGpa) {
  const failedTenths = Math.round(failedPoints * 10);
  const passedHours = passedCourses.reduce((sum, course) => sum + course.creditHours, 0);
  const gradedHours = passedHours + failedHours;

  if (!gradedHours) return new Map();

  const layers = [new Map([[0, null]])];

  for (let courseIndex = 0; courseIndex < passedCourses.length; courseIndex += 1) {
    const hours = passedCourses[courseIndex].creditHours;
    const previous = layers[layers.length - 1];
    const next = new Map();

    for (const [previousTenths] of previous) {
      for (let gradeIndex = 0; gradeIndex < PASSING_TENTHS.length; gradeIndex += 1) {
        const total = previousTenths + PASSING_TENTHS[gradeIndex][1] * hours;

        if (!next.has(total)) {
          next.set(total, { gradeIndex, previousTenths });
        }
      }
    }

    layers.push(next);
  }

  const ideal = Math.round(targetGpa * 10 * gradedHours) - failedTenths;
  let chosen = null;

  for (const tenths of layers[layers.length - 1].keys()) {
    if (!roundsTo(tenths + failedTenths, gradedHours, targetGpa)) continue;

    const distance = Math.abs(tenths - ideal);

    if (!chosen || distance < chosen.distance || (distance === chosen.distance && tenths < chosen.tenths)) {
      chosen = { tenths, distance };
    }
  }

  if (!chosen) {
    throw new Error(`No passing-grade assignment produces GPA ${targetGpa.toFixed(2)}.`);
  }

  const assigned = new Map();
  let tenths = chosen.tenths;

  for (let courseIndex = passedCourses.length - 1; courseIndex >= 0; courseIndex -= 1) {
    const node = layers[courseIndex + 1].get(tenths);
    const [grade, gradeTenths] = PASSING_TENTHS[node.gradeIndex];

    assigned.set(passedCourses[courseIndex].code, {
      grade,
      gradePoints: gradeTenths / 10,
    });
    tenths = node.previousTenths;
  }

  return assigned;
}
