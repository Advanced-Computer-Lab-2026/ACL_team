export const slotsOverlap = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;

export function sharedStudentsReason(a, b) {
  const aLecture = a.type === "Lecture";
  const bLecture = b.type === "Lecture";

  if (aLecture && bLecture) {
    return Number(a.groupNumber) === Number(b.groupNumber) ? `the same lecture group ${a.groupNumber}` : null;
  }

  if (aLecture !== bLecture) {
    const lecture = aLecture ? a : b;
    const other = aLecture ? b : a;

    return other.lectureGroup != null && Number(other.lectureGroup) === Number(lecture.groupNumber)
      ? `lecture group ${lecture.groupNumber}`
      : null;
  }

  return Number(a.groupNumber) === Number(b.groupNumber) ? `the same section number ${a.groupNumber}` : null;
}
