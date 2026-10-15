const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];

const OFFICIAL_PERIODS = [
  ["08:15", "09:45"],
  ["10:00", "11:30"],
  ["11:45", "13:15"],
  ["13:45", "15:15"],
  ["15:45", "17:15"],
];

const PERIOD_NAMES = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth"];
const TYPE_LABEL = { Lecture: "Lecture", Tutorial: "Tut", Lab: "Lab" };
const TYPE_CODE = { Lecture: "L", Tutorial: "T", Lab: "P" };

/**
 * Read-only weekly timetable: one row per day, one column per period.
 * `slots` items: { id, courseCode, type, groupNumber, day, startTime, endTime,
 * room, maxCapacity?, assignedCount? }. Free periods read "Free" and a day
 * without any slot is shown as a day off.
 */
export default function WeeklyTimetable({ title, slots = [], codePrefix = "", showSeats = false }) {
  const periods = new Map(OFFICIAL_PERIODS.map(([a, b]) => [`${a}-${b}`, [a, b]]));
  for (const s of slots) periods.set(`${s.startTime}-${s.endTime}`, [s.startTime, s.endTime]);
  const columns = [...periods.values()].sort((x, y) => x[0].localeCompare(y[0]));

  const at = (day, start, end) =>
    slots.filter((s) => s.day === day && s.startTime === start && s.endTime === end);

  const code = (s) =>
    `${codePrefix} ${TYPE_CODE[s.type] || "?"}${String(s.groupNumber).padStart(3, "0")}`.trim();

  return (
    <div className="wt-wrap">
      <style>{`
        .wt-wrap { margin: 14px 0; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; background: var(--surface); }
        .wt-title { padding: 12px 16px; font-weight: 600; font-size: 14px; color: var(--muted); border-bottom: 1px solid var(--border); }
        .wt-scroll { overflow-x: auto; }
        .wt-table { width: 100%; border-collapse: collapse; min-width: 900px; }
        .wt-table th, .wt-table td { border: 1px solid var(--border); padding: 6px; font-size: 12px; text-align: center; vertical-align: middle; color: var(--text); }
        .wt-table thead th { font-weight: 400; color: var(--muted); }
        .wt-table tbody th { width: 90px; font-weight: 600; }
        .wt-muted { color: var(--muted); font-size: 11px; }
        .wt-off { background: var(--accent-soft); font-weight: 600; font-size: 14px !important; }
        .wt-free { border: 1px solid var(--border); border-radius: 4px; padding: 10px 4px; font-weight: 600; color: var(--muted); }
        .wt-entry { display: grid; grid-template-columns: 1fr 1fr 1fr; border: 1px solid var(--border); border-radius: 4px; margin-bottom: 4px; }
        .wt-entry span { padding: 6px 4px; border-right: 1px solid var(--border); font-size: 11px; }
        .wt-entry span:last-child { border-right: 0; }
        .wt-seats { grid-column: 1 / -1; border-top: 1px solid var(--border); border-right: 0 !important; color: var(--muted); }
      `}</style>

      {title && <div className="wt-title">{title}</div>}

      <div className="wt-scroll">
        <table className="wt-table">
          <thead>
            <tr>
              <th />
              {columns.map(([start, end], i) => (
                <th key={start + end}>
                  {PERIOD_NAMES[i] || `Period ${i + 1}`} Period
                  <br />
                  <span className="wt-muted">
                    {start}–{end}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((day) => {
              const dayOff = !slots.some((s) => s.day === day);

              return (
                <tr key={day}>
                  <th>{day}</th>
                  {dayOff ? (
                    <td colSpan={columns.length} className="wt-off">
                      Free
                    </td>
                  ) : (
                    columns.map(([start, end]) => {
                      const here = at(day, start, end);

                      return (
                        <td key={start + end}>
                          {here.length === 0 ? (
                            <div className="wt-free">Free</div>
                          ) : (
                            here.map((s) => (
                              <div key={s.id} className="wt-entry">
                                <span>{code(s)}</span>
                                <span>{s.room}</span>
                                <span>
                                  {s.courseCode}
                                  <br />
                                  {TYPE_LABEL[s.type] || s.type}
                                </span>
                                {showSeats && s.maxCapacity != null && (
                                  <span className="wt-seats">
                                    {Math.max(0, s.maxCapacity - (s.assignedCount || 0))} of {s.maxCapacity} seats free
                                  </span>
                                )}
                              </div>
                            ))
                          )}
                        </td>
                      );
                    })
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
