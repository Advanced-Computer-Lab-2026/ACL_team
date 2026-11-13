export function sumScheduleCourseCreditHours(courses = []) {
  const seen = new Set();
  let total = 0;

  for (const course of courses) {
    const courseId = String(course?._id ?? "");
    if (courseId && seen.has(courseId)) continue;
    if (courseId) seen.add(courseId);

    const hours = Number(course?.creditHours ?? 0);
    if (Number.isFinite(hours)) total += hours;
  }

  return total;
}