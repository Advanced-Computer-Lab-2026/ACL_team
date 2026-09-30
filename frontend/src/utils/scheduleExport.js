// Requirement 49: print or download the student's own processed schedule.

const NORMAL_PROCESSED_STATUSES = [
  "Schedule Assigned",
  "Swap Request Open",
  "Swap Completed",
  "Swap Withdrawn",
  "Swap Expired",
];

export function canExportSchedule(data) {
  if (!data) {
    return false;
  }

  if (data.student.studentType === "normal") {
    return NORMAL_PROCESSED_STATUSES.includes(data.status);
  }

  return data.student.studentType === "advising" && data.status === "Processed";
}

const HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

function toFileSlug(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function scheduleFileName(data) {
  const parts = ["processed-schedule", data.student.studentId, data.term.label]
    .map(toFileSlug)
    .filter(Boolean);

  return `${parts.join("-")}.html`;
}

function renderDayRows(day, meetings, daysOff) {
  if (daysOff.includes(day)) {
    return `<tr class="day-off"><th scope="row">${escapeHtml(day)}</th><td colspan="4">Day off</td></tr>`;
  }

  if (meetings.length === 0) {
    return `<tr><th scope="row">${escapeHtml(day)}</th><td colspan="4">—</td></tr>`;
  }

  return meetings
    .map(
      (meeting, index) => `<tr>
        ${index === 0 ? `<th scope="row" rowspan="${meetings.length}">${escapeHtml(day)}</th>` : ""}
        <td class="time">${escapeHtml(meeting.startTime)}–${escapeHtml(meeting.endTime)}</td>
        <td><strong>${escapeHtml(meeting.courseCode)}</strong> ${escapeHtml(meeting.courseName)}</td>
        <td>${escapeHtml(meeting.type)} ${escapeHtml(meeting.groupNumber)}</td>
        <td>${escapeHtml(meeting.room)}</td>
      </tr>`
    )
    .join("");
}

export function buildScheduleHtml(data) {
  const { student, term, meetings, days, daysOff, unscheduledCourses = [] } = data;
  const title = `Processed schedule · ${student.fullName} · ${term.label}`;

  const summary = [
    ["Student", `${student.fullName} · ${student.studentId}`],
    ["Program", `${student.major ?? "—"} · Semester ${student.currentSemester ?? "—"}`],
    ["Term", term.label],
    data.groupNumber !== null && data.groupNumber !== undefined && ["Group", `Group ${data.groupNumber}`],
    ["Status", data.status],
    ["Days off", meetings.length === 0 ? "—" : daysOff.length > 0 ? daysOff.join(", ") : "None"],
  ]
    .filter(Boolean)
    .map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join("");

  const rows = days
    .map((day) => renderDayRows(day, meetings.filter((meeting) => meeting.day === day), daysOff))
    .join("");

  const unscheduled =
    unscheduledCourses.length > 0
      ? `<section><h2>Courses without assigned slots</h2><ul>${unscheduledCourses
          .map((course) => `<li><strong>${escapeHtml(course.code)}</strong> ${escapeHtml(course.name)}</li>`)
          .join("")}</ul></section>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px; font-family: -apple-system, "Segoe UI", Arial, sans-serif; color: #172131; background: #fff; }
  header p { margin: 0 0 4px; color: #2869c7; font-size: 12px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; }
  h1 { margin: 0 0 20px; font-size: 26px; }
  h2 { margin: 24px 0 10px; font-size: 17px; }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin: 0; }
  dl div { padding: 10px 12px; border: 1px solid #dce2e8; border-radius: 8px; }
  dt { color: #6b7585; font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
  dd { margin: 4px 0 0; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 8px 10px; border: 1px solid #dce2e8; text-align: left; vertical-align: top; }
  thead th { background: #eef2f5; font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; }
  tbody th { width: 110px; background: #f7f9fb; }
  td.time { white-space: nowrap; font-variant-numeric: tabular-nums; }
  tr.day-off td { color: #d67a18; font-weight: 600; }
  footer { margin-top: 24px; color: #6b7585; font-size: 11px; }
  @media print {
    body { padding: 0; }
    tr { break-inside: avoid; }
  }
</style>
</head>
<body>
<header>
  <p>${escapeHtml(term.label)}</p>
  <h1>Processed schedule</h1>
</header>
<dl>${summary}</dl>
<section>
  <h2>Weekly schedule</h2>
  <table>
    <thead><tr><th>Day</th><th>Time</th><th>Course</th><th>Component</th><th>Room</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</section>
${unscheduled}
<footer>${meetings.length} ${meetings.length === 1 ? "class" : "classes"} per week</footer>
</body>
</html>
`;
}

export function downloadScheduleHtml(data) {
  const blob = new Blob([buildScheduleHtml(data)], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = scheduleFileName(data);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
