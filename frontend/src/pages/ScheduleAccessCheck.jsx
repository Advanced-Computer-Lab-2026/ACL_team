import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Accessibility, Footprints, Pause, Play, RotateCcw } from "lucide-react";

import CampusMap, { usePlayback } from "../components/CampusMap.jsx";
import { message } from "../components/accommodationBits.jsx";
import { getScheduleCheck } from "../services/accessibilityService.js";
import { getCampus } from "../services/campusService.js";
import "../styles/campus-map.css";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Walking times of a schedule (accessibility feature, step 3). Each break between two classes is compared with the
| time needed to walk from one room to the next. Anyone with an approved arrangement is checked step-free by default.
*/
const STATUS = { ok: ["Comfortable", "ok"], tight: ["Tight", "wait"], short: ["Too short", "bad"], blocked: ["No way there", "bad"] };
const MODES = [["walk", "Usual route", Footprints], ["stepfree", "Step-free route", Accessibility]];

export default function ScheduleAccessCheck() {
  const { studentId } = useParams();
  const [mode, setMode] = useState("");
  const [data, setData] = useState(null);
  const [campus, setCampus] = useState(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(null);

  useEffect(() => { getCampus().then(setCampus).catch(() => {}); }, []);
  useEffect(() => {
    let alive = true;
    getScheduleCheck(studentId, mode)
      .then((d) => { if (alive) { setData(d); setError(""); setPicked(null); if (!mode) setMode(d.mode); } })
      .catch((err) => alive && setError(message(err, "The schedule could not be checked.")));
    return () => { alive = false; };
  }, [studentId, mode]);

  const transitions = useMemo(() => data?.days.flatMap((d) => d.transitions.map((t) => ({ ...t, day: d.day }))) ?? [], [data]);
  const selected = picked ?? transitions.find((t) => ["short", "blocked"].includes(t.status)) ?? transitions.find((t) => t.status === "tight") ?? transitions[0];
  const route = selected && selected.points?.length ? { ok: true, points: selected.points, seconds: (mode === "stepfree" ? selected.stepfree : selected.walk).seconds } : null;
  const playback = usePlayback(route?.seconds, selected ? `${selected.from}-${selected.to}-${mode}` : "");

  if (error && !data) return <div className="cp-page"><p className="error-message" role="alert">{error}</p></div>;
  if (!data || !campus) return <div className="cp-page"><p className="cp-note">Loading...</p></div>;
  const s = data.summary;

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ACCESSIBILITY · WALKING TIMES</p>
          <h1>{studentId ? data.student.name : "My walking times"}</h1>
          <p className="page-description">
            Each break between two classes is compared with the time needed to walk to the next room{data.mode === "stepfree" ? ", avoiding steps and counting the wait for a lift" : ""}.
            {data.modeReason === "arrangement" ? " Checked step-free because of an approved arrangement." : ""}
          </p>
        </div>
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}

      <div className="ac-bar">
        <div className="dc-chips" role="tablist" aria-label="Route type">
          {MODES.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={data.mode === id} className={`dc-chip${data.mode === id ? " on" : ""}`} onClick={() => setMode(id)}><Icon size={14} aria-hidden="true" /> {label}</button>
          ))}
        </div>
        <ul className="ac-stats">
          <li>{s.classes}<small>classes</small></li>
          <li className="ok">{s.ok}<small>comfortable</small></li>
          <li className="wait">{s.tight}<small>tight</small></li>
          <li className="bad">{s.short}<small>too short</small></li>
          <li className={s.closedRooms ? "bad" : ""}>{s.closedRooms}<small>rooms with steps</small></li>
        </ul>
      </div>

      {data.days.length === 0 ? <p className="cp-note">There are no classes in this schedule yet.</p> : (
        <div className="cm-layout">
          <div className="ac-days">
            {data.days.map((d) => (
              <section key={d.day} className="dc-section ac-day">
                <h3>{d.day}</h3>
                <ol>
                  {d.slots.map((sl, i) => {
                    const t = d.transitions[i - 1];
                    return (
                      <li key={sl.id}>
                        {t && (
                          <button type="button" className={`ac-break ${STATUS[t.status][1]}${selected === transitions.find((x) => x.from === t.from && x.to === t.to) ? " on" : ""}`} onClick={() => setPicked(transitions.find((x) => x.from === t.from && x.to === t.to))}>
                            <b>{t.gapMinutes < 0 ? "Classes overlap" : STATUS[t.status][0]}</b>
                            <span>{t.gapMinutes < 0 ? `${-t.gapMinutes} min overlap` : `${t.gapMinutes} min break`} · {t.fromRoom === t.toRoom ? "same room" : `${(data.mode === "stepfree" ? t.stepfree : t.walk).ok ? `${(data.mode === "stepfree" ? t.stepfree : t.walk).minutes} min walk` : "no route"}`}</span>
                          </button>
                        )}
                        <div className="ac-class">
                          <time>{sl.startTime}–{sl.endTime}</time>
                          <span><b>{sl.courseCode}</b> {sl.type}{sl.instructor ? ` · ${sl.instructor}` : ""}</span>
                          <em className={sl.stepFree === false ? "bad" : ""}>{sl.room}{sl.stepFree === false ? " · steps" : ""}</em>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>

          <aside className="cm-side">
            <CampusMap campus={campus} route={route} mode={mode} progress={playback.progress} />
            {selected ? (
              <>
                <p className="dc-help"><b>{selected.day}:</b> {selected.fromRoom} → {selected.toRoom}</p>
                <div className="cm-player">
                  <button type="button" className="button secondary" onClick={() => (playback.progress >= 1 ? playback.replay() : playback.setPlaying(!playback.playing))} aria-label={playback.playing ? "Pause" : "Play"}>
                    {playback.playing ? <Pause size={16} /> : playback.progress >= 1 ? <RotateCcw size={16} /> : <Play size={16} />}
                  </button>
                  <input type="range" min="0" max="100" value={Math.round(playback.progress * 100)} onChange={(e) => { playback.setPlaying(false); playback.setProgress(e.target.value / 100); }} aria-label="Position along the route" />
                </div>
              </>
            ) : <p className="dc-help">Pick a break to see the walk.</p>}
          </aside>
        </div>
      )}
    </div>
  );
}
