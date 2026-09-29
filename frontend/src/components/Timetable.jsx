const WEEK_DAYS = [
  "Saturday",
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
];

const SLOT_TYPES = ["Lecture", "Tutorial", "Lab"];
const DEFAULT_RANGE = { startHour: 8, endHour: 16 };

function toMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function formatHour(hour) {
  return `${String(hour).padStart(2, "0")}:00`;
}

function hourRange(meetings) {
  if (meetings.length === 0) {
    return DEFAULT_RANGE;
  }

  const starts = meetings.map((meeting) => toMinutes(meeting.startTime));
  const ends = meetings.map((meeting) => toMinutes(meeting.endTime));

  return {
    startHour: Math.floor(Math.min(...starts) / 60),
    endHour: Math.ceil(Math.max(...ends) / 60),
  };
}

// Places overlapping meetings of one day side by side
function layoutDay(meetings) {
  const items = meetings
    .map((meeting) => ({
      meeting,
      start: toMinutes(meeting.startTime),
      end: toMinutes(meeting.endTime),
    }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  let cluster = [];
  let laneEnds = [];
  let clusterEnd = -Infinity;

  const closeCluster = () => {
    for (const item of cluster) {
      item.lanes = laneEnds.length;
    }
    cluster = [];
    laneEnds = [];
    clusterEnd = -Infinity;
  };

  for (const item of items) {
    if (item.start >= clusterEnd) {
      closeCluster();
    }

    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }

    item.lane = lane;
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.end);
  }

  closeCluster();
  return items;
}

/*
| Weekly calendar of lecture, tutorial and lab meetings. It only renders what
| it is given, so any screen that has a list of meetings can reuse it.
| Each meeting: { id, courseCode, courseName, type, groupNumber, day,
| startTime, endTime, room }.
*/
function Timetable({ meetings = [], days = WEEK_DAYS, daysOff = [] }) {
  const { startHour, endHour } = hourRange(meetings);
  const hours = Math.max(endHour - startHour, 1);
  const rangeStart = startHour * 60;
  const rangeMinutes = hours * 60;
  const hourLabels = Array.from({ length: hours + 1 }, (_, i) => startHour + i);

  return (
    <div className="timetable-wrapper">
      <div
        className="timetable"
        style={{ "--timetable-days": days.length, "--timetable-hours": hours }}
      >
        <div className="timetable-corner" aria-hidden="true">
          TIME
        </div>

        {days.map((day) => (
          <div className="timetable-day-header" key={day}>
            <span>{day}</span>
            {daysOff.includes(day) && <em className="day-off-tag">Day off</em>}
          </div>
        ))}

        <div className="timetable-times" aria-hidden="true">
          {hourLabels.map((hour, index) => (
            <span key={hour} style={{ top: `${(index / hours) * 100}%` }}>
              {formatHour(hour)}
            </span>
          ))}
        </div>

        {days.map((day) => {
          const isDayOff = daysOff.includes(day);
          const items = layoutDay(meetings.filter((meeting) => meeting.day === day));

          return (
            <div
              key={day}
              className={`timetable-day ${isDayOff ? "is-day-off" : ""}`}
              role="list"
              aria-label={isDayOff ? `${day}, day off` : day}
            >
              {isDayOff && (
                <span className="day-off-label" aria-hidden="true">
                  Day off
                </span>
              )}

              {items.map(({ meeting, start, end, lane, lanes }) => {
                const label = `${meeting.type} ${meeting.groupNumber}`;

                return (
                  <article
                    key={meeting.id}
                    role="listitem"
                    className={`timetable-event ${meeting.type.toLowerCase()}`}
                    style={{
                      top: `${((start - rangeStart) / rangeMinutes) * 100}%`,
                      height: `${((end - start) / rangeMinutes) * 100}%`,
                      left: `${(lane / lanes) * 100}%`,
                      width: `${100 / lanes}%`,
                    }}
                    title={`${meeting.courseCode} ${meeting.courseName}\n${label}\n${meeting.startTime}–${meeting.endTime} · ${meeting.room}`}
                    aria-label={`${meeting.courseCode} ${meeting.courseName}, ${label}, ${day} ${meeting.startTime} to ${meeting.endTime}, room ${meeting.room}`}
                  >
                    <div className="timetable-event-top">
                      <strong>{meeting.courseCode}</strong>
                      <span className="timetable-event-type">{label}</span>
                    </div>
                    <span className="timetable-event-name">{meeting.courseName}</span>
                    <span className="timetable-event-meta">
                      {meeting.startTime}–{meeting.endTime} · {meeting.room}
                    </span>
                  </article>
                );
              })}
            </div>
          );
        })}
      </div>

      <div className="schedule-legend">
        {SLOT_TYPES.map((type) => (
          <span key={type}>
            <i className={`legend-${type.toLowerCase()}`}></i>
            {type}
          </span>
        ))}
      </div>
    </div>
  );
}

export default Timetable;
