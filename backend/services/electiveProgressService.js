import AcademicRecord from "../models/AcademicRecord.js";
import Course from "../models/Course.js";

/*
| Member 7 - Elective progress (used by Requirements 54 and 103)
|
| The MET and DMET Curriculum sheet has "Elective I" and "Elective II" slots in
| semester 9 and again in semester 10, so every CS and DMET student must pass
| four electives. Electives are ordinary catalogue courses with courseType
| "elective" (Req 18), so any of them may fill a slot.
|
|   completed       electives the student passed
|   current         electives the student is taking now
|   remainingCount  slots still to fill = 4 - completed - current
|   options         electives the student may still choose (not passed, not
|                   being taken). A failed elective stays a choice, but it is
|                   not a "failed course" for the exit-exam rule: any other
|                   elective can fill the same slot.
*/

export const ELECTIVES_REQUIRED = 4;

const SESSION_ORDER = ["Winter", "Spring", "Summer", "First Makeup", "Second Makeup"];
const attemptOrder = (record) =>
  (parseInt(String(record.academicYear).split("/")[0], 10) || 0) * 10 + SESSION_ORDER.indexOf(record.season);

// Same major rule as the academic history: the course's curriculum entries, else its major field
function offeredToMajor(course, major) {
  if (course.curriculum?.length) return course.curriculum.some((entry) => entry.major === major);
  return course.major === major || course.major === "both";
}

function semesterFor(course, major) {
  const entry = (course.curriculum ?? []).find((c) => c.major === major);
  return entry ? entry.semester : course.recommendedSemester ?? null;
}

export async function getElectiveProgress(student) {
  const electives = (
    await Course.find({ courseType: "elective", active: { $ne: false } })
      .select("code name creditHours prerequisites offeringSeason major curriculum recommendedSemester")
      .sort({ code: 1 })
      .lean()
  ).filter((course) => offeredToMajor(course, student.major));

  const records = await AcademicRecord.find({
    student: student._id,
    course: { $in: electives.map((course) => course._id) },
  })
    .select("course academicYear season status grade creditHours")
    .lean();
  records.sort((a, b) => attemptOrder(a) - attemptOrder(b));

  const attemptsByCourse = new Map();
  for (const record of records) {
    const key = String(record.course);
    if (!attemptsByCourse.has(key)) attemptsByCourse.set(key, []);
    attemptsByCourse.get(key).push(record);
  }

  const completed = [];
  const current = [];
  const options = [];

  for (const course of electives) {
    const attempts = attemptsByCourse.get(String(course._id)) ?? [];
    const passed = attempts.filter((a) => a.status === "passed").pop();
    const inProgress = attempts.find((a) => a.status === "inProgress");
    const base = { code: course.code, name: course.name, creditHours: course.creditHours };

    if (passed) {
      completed.push({ ...base, grade: passed.grade || "-", season: passed.season, year: passed.academicYear });
    } else if (inProgress) {
      current.push({ ...base, season: inProgress.season, year: inProgress.academicYear });
    } else {
      options.push({
        ...base,
        courseId: String(course._id),
        prerequisites: course.prerequisites ?? [],
        offeringSeason: course.offeringSeason ?? [],
        recommendedSemester: semesterFor(course, student.major),
        failedBefore: attempts.some((a) => a.status === "failed"),
      });
    }
  }

  return {
    required: ELECTIVES_REQUIRED,
    completed,
    current,
    remainingCount: Math.max(0, ELECTIVES_REQUIRED - completed.length - current.length),
    options,
  };
}
