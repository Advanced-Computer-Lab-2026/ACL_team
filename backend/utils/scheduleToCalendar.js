// backend/utils/scheduleToCalendar.js
// Turns the `meetings` your timetable page already uses into Google Calendar events.
// Pure functions only (no Google, no Express), so they are easy to test.

const DAY_INDEX = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};
const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

const tz = () => process.env.UNIVERSITY_TZ || "Africa/Cairo";

// First non-empty value among several possible field names
const pick = (obj, keys) => {
  for (const key of keys) {
    const value = obj?.[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
};

const pad = (n) => String(n).padStart(2, "0");

// "13:00", "13:00:00", a Date-like string, or minutes/hours as a number -> "13:00"
function toHHMM(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "number") {
    return value >= 24 ? `${pad(Math.floor(value / 60))}:${pad(value % 60)}` : `${pad(value)}:00`;
  }
  const match = String(value).match(/(\d{1,2}):(\d{2})/);
  return match ? `${pad(match[1])}:${match[2]}` : null;
}

function toDayIndex(value) {
  if (typeof value === "number") return value >= 0 && value <= 6 ? value : null; // assumes 0 = Sunday
  const key = String(value ?? "").trim().toLowerCase();
  return Object.hasOwn(DAY_INDEX, key) ? DAY_INDEX[key] : null;
}

const capitalise = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

// One timetable meeting -> a calendar slot, or null if it cannot be read
export function normalizeMeeting(meeting) {
  let startTime = toHHMM(pick(meeting, ["startTime", "start", "from", "startsAt"]));
  let endTime = toHHMM(pick(meeting, ["endTime", "end", "to", "endsAt"]));

  if (!startTime || !endTime) {
    const range = String(pick(meeting, ["time", "timeRange", "timeSlot", "period"]) ?? "").match(
      /(\d{1,2}:\d{2})\s*[–—-]\s*(\d{1,2}:\d{2})/
    );
    if (range) {
      startTime = toHHMM(range[1]);
      endTime = toHHMM(range[2]);
    }
  }

  const dayOfWeek = toDayIndex(pick(meeting, ["day", "dayOfWeek", "weekday", "dayName"]));
  if (dayOfWeek === null || !startTime || !endTime) return null;

  const course = meeting.course && typeof meeting.course === "object" ? meeting.course : {};
  const courseCode = pick(meeting, ["courseCode", "code"]) ?? course.code ?? "";
  const courseName = pick(meeting, ["courseName", "name", "title"]) ?? course.name ?? "";
  const typeText = pick(meeting, ["label", "typeLabel", "type", "slotType", "component"]) ?? "Class";

  return {
    courseCode: String(courseCode),
    courseName: String(courseName),
    type: capitalise(String(typeText)),
    dayOfWeek,
    startTime,
    endTime,
    room: pick(meeting, ["room", "location", "venue"]),
    instructor: pick(meeting, ["instructor", "instructorName", "staff", "lecturer", "teacher"]),
  };
}

export const normalizeMeetings = (meetings = []) =>
  meetings.map(normalizeMeeting).filter(Boolean);

// Teaching period of a term. Field names are tried in order; the end falls back to 16 weeks.
export function getTermDates(term) {
  const start = pick(term, ["teachingStart", "termStart", "startDate", "start"]);
  let end = pick(term, ["teachingEnd", "termEnd", "endDate", "end"]);
  let endAssumed = false;

  if (!end && start) {
    end = new Date(new Date(start).getTime() + 16 * 7 * 24 * 60 * 60 * 1000);
    endAssumed = true;
  }
  return { teachingStart: start, teachingEnd: end, endAssumed };
}

// YYYY-MM-DD of a date as seen in the university timezone (so Cairo midnight is not "yesterday" in UTC)
const localDate = (value) => new Date(value).toLocaleDateString("en-CA", { timeZone: tz() });

function firstOccurrence(start, dow) {
  const [y, m, d] = localDate(start).split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  while (date.getUTCDay() !== dow) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

// One slot -> one weekly recurring Google Calendar event
export function buildEvent(slot, term) {
  const date = firstOccurrence(term.teachingStart, slot.dayOfWeek);
  const until = localDate(term.teachingEnd).replace(/-/g, "") + "T235959Z";

  const description = [
    `Type: ${slot.type}`,
    slot.room && `Room: ${slot.room}`,
    slot.instructor && `Instructor: ${slot.instructor}`,
  ]
    .filter(Boolean)
    .join("\n");

  const title = [slot.courseCode, slot.courseName].filter(Boolean).join(" – ");

  return {
    summary: `${title || "Class"} (${slot.type})`,
    location: slot.room ? String(slot.room) : undefined,
    description,
    start: { dateTime: `${date}T${slot.startTime}:00`, timeZone: tz() },
    end: { dateTime: `${date}T${slot.endTime}:00`, timeZone: tz() },
    recurrence: [`RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[slot.dayOfWeek]};UNTIL=${until}`],
  };
}