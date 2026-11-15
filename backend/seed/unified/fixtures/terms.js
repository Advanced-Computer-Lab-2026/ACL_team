/*
 * Synthetic evaluation calendar. These dates are not the official GUC
 * teaching calendar. They exist so the current application can demonstrate
 * scheduling, advising, and offering creation through the evaluation window.
 *
 * AcademicRecord stores a year and a season. It does not reference
 * AcademicTerm, so earlier transcript years do not need extra term documents.
 */

import { parseCairoDate } from "../../../utils/cairoTime.js";

export const DEFAULT_EVALUATION_END = "2027-01-31";
export const EVALUATION_START = "2026-11-15";
export const CALENDAR_NOTE =
  "Synthetic evaluation calendar. It is not the official GUC teaching calendar.";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function addCalendarDays(isoDate, days) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function start(isoDate) {
  return parseCairoDate(isoDate);
}

function end(isoDate) {
  return parseCairoDate(isoDate, { endOfDay: true });
}

function assertDateLogic(term) {
  const { termStart, termEnd, teachingStart, teachingEnd, advisingDeadline, swapDeadline } = term;

  if (termStart >= termEnd) throw new Error("Term start must be before term end");
  if (teachingStart >= teachingEnd) throw new Error("Teaching start must be before teaching end");
  if (teachingStart < termStart || teachingEnd > termEnd) {
    throw new Error("Teaching period must fall within the term period");
  }
  if (advisingDeadline < termStart || advisingDeadline > termEnd) {
    throw new Error("Advising deadline must fall within the term period");
  }
  if (swapDeadline > teachingStart) {
    throw new Error("Swap deadline must be before beginning of teaching period");
  }
}

export function buildTerms({ evaluationEnd = DEFAULT_EVALUATION_END } = {}) {
  if (typeof evaluationEnd !== "string" || !DATE_PATTERN.test(evaluationEnd.trim())) {
    throw new Error("UNIFIED_SEED_EVALUATION_END must be a YYYY-MM-DD date.");
  }

  const evaluationDate = evaluationEnd.trim();
  const parsed = parseCairoDate(evaluationDate);

  if (Number.isNaN(parsed.getTime())) {
    throw new Error("UNIFIED_SEED_EVALUATION_END is not a valid date.");
  }

  if (evaluationDate < EVALUATION_START || evaluationDate > "2027-02-24") {
    throw new Error(
      "UNIFIED_SEED_EVALUATION_END must fall between 2026-11-15 and 2027-02-24 so Winter teaching still fits inside the term."
    );
  }

  const teachingStartDate = addCalendarDays(evaluationDate, 1);
  const winter = {
    key: "2026/2027:Winter",
    academicYear: "2026/2027",
    season: "Winter",
    termStart: start("2026-09-20"),
    termEnd: end("2027-02-28"),
    teachingStart: start(teachingStartDate),
    teachingEnd: end("2027-02-25"),
    advisingDeadline: end("2027-02-28"),
    swapDeadline: end(evaluationDate),
    role: "current-odd-semester",
  };

  const terms = [
    {
      key: "2025/2026:Winter",
      academicYear: "2025/2026",
      season: "Winter",
      termStart: start("2025-09-14"),
      termEnd: end("2026-01-31"),
      teachingStart: start("2025-09-21"),
      teachingEnd: end("2026-01-16"),
      advisingDeadline: end("2025-10-01"),
      swapDeadline: end("2025-09-20"),
      role: "past-duplication-source",
    },
    winter,
    {
      key: "2026/2027:Spring",
      academicYear: "2026/2027",
      season: "Spring",
      termStart: start("2027-03-07"),
      termEnd: end("2027-06-17"),
      teachingStart: start("2027-03-14"),
      teachingEnd: end("2027-06-03"),
      advisingDeadline: end("2027-04-01"),
      swapDeadline: end("2027-03-13"),
      role: "future-even-semester",
    },
    {
      key: "2026/2027:Summer",
      academicYear: "2026/2027",
      season: "Summer",
      termStart: start("2027-07-04"),
      termEnd: end("2027-08-12"),
      teachingStart: start("2027-07-04"),
      teachingEnd: end("2027-08-12"),
      advisingDeadline: end("2027-07-11"),
      swapDeadline: end("2027-06-27"),
      role: "graduation-plan-summer",
    },
    {
      key: "2027/2028:Winter",
      academicYear: "2027/2028",
      season: "Winter",
      termStart: start("2027-09-19"),
      termEnd: end("2028-01-31"),
      teachingStart: start("2027-10-03"),
      teachingEnd: end("2028-01-14"),
      advisingDeadline: end("2027-10-15"),
      swapDeadline: end("2027-10-02"),
      role: "future-offering-creation",
    },
  ];

  for (const term of terms) {
    try {
      assertDateLogic(term);
    } catch (error) {
      throw new Error(`${term.season} ${term.academicYear} is not a valid term: ${error.message}`);
    }
  }

  const ordered = [...terms].sort((left, right) => left.termStart - right.termStart);

  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index - 1].termEnd >= ordered[index].termStart) {
      throw new Error(
        `${ordered[index - 1].season} ${ordered[index - 1].academicYear} overlaps ${ordered[index].season} ${ordered[index].academicYear}.`
      );
    }
  }

  const windowStart = start(EVALUATION_START);
  const windowEnd = end(evaluationDate);

  for (const instant of [windowStart, windowEnd]) {
    const open = terms.filter((term) => term.termStart <= instant && term.termEnd >= instant);

    if (open.length !== 1 || open[0].key !== winter.key) {
      throw new Error("The evaluation window must fall inside exactly one term, Winter 2026/2027.");
    }
  }

  const afterWindow = start(teachingStartDate);
  const future = terms.filter((term) => term.termStart > afterWindow);

  if (future.length < 3) {
    throw new Error("Spring, Summer, and the next Winter must still start after the evaluation window.");
  }

  return terms;
}
