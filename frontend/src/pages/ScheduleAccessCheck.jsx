import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Accessibility, Footprints, Pause, Play, RotateCcw, Shuffle, Sparkles } from "lucide-react";

import CampusMap, { usePlayback } from "../components/CampusMap.jsx";
import { message } from "../components/accommodationBits.jsx";
import { useToast } from "../components/feedbackContext.js";
import { cancelCross, getCross, getScheduleCheck, startCross } from "../services/accessibilityService.js";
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
  const [cross, setCross] = useState(null);
  const [choice, setChoice] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const loadCross = () => getCross(studentId).then(setCross).catch(() => setCross(null));

  useEffect(() => { getCampus().then(setCampus).catch(() => {}); loadCross(); }, [studentId]);
  useEffect(() => {
    let alive = true;
    getScheduleCheck(studentId, mode)
      .then((d) => { if (alive) { setData(d); setError(""); setPicked(null); if (!mode) setMode(d.mode); } })
      .catch((err) => alive && setError(message(err, "The schedule could not be checked.")));
    return () => { alive = false; };
  }, [studentId, mode]);

  async function confirm() {
    setBusy(true);
    try {
      await startCross(choice.slot, choice.alt);
      toast.success("Done. You will attend that group for as long as your arrangement lasts.");
      setChoice(null);
      await loadCross();
      setData(await getScheduleCheck(studentId, mode));
    } catch (err) {
      setError(message(err, "That could not be arranged."));
      loadCross();
    } finally {
      setBusy(false);
    }
  }
  async function undo(id) {
    try {
      await cancelCross(id);
      toast.success("You attend your registered group again.");
      await loadCross();
      setData(await getScheduleCheck(studentId, mode));
    } catch (err) {
      setError(message(err, "That could not be undone."));
    }
  }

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

      {!studentId && <p className="dc-help"><Sparkles size={13} aria-hidden="true" /> Want a better timetable? <Link to="/accessibility/planner">Ask Karim, the Schedule Planner</Link>.</p>}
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
                          <span><b>{sl.courseCode}</b> {sl.type}{sl.instructor ? ` · ${sl.instructor}` : ""}{sl.crossId && <small className="ac-temp">Group {sl.groupNumber} instead of group {sl.replacesGroup}</small>}</span>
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

      {cross?.eligible && (
        <section className="dc-section ac-cross">
          <h3><Shuffle size={16} aria-hidden="true" /> Same instructor, another group</h3>
          <p className="dc-help">While your arrangement lasts (until {new Date(cross.until).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}), a class that is hard to reach can be attended in another group of the same course taught by the same instructor. Your registered group does not change.</p>
          {cross.active.length > 0 && (
            <ul className="ac-cross-list">
              {cross.active.map((a) => (
                <li key={a.id} className="ac-cross-card on">
                  <b>{a.course} {a.type}: group {a.group}{a.replaces ? ` instead of group ${a.replaces}` : ""}</b>
                  <span>{a.day} {a.startTime}–{a.endTime} · {a.room} · {a.instructor}</span>
                  <small>Until {new Date(a.until).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</small>
                  <button type="button" className="ep-link" onClick={() => undo(a.id)}>Go back to my own group</button>
                </li>
              ))}
            </ul>
          )}
          {cross.items.length === 0 && cross.active.length === 0 && <p className="cp-note">None of your classes needs this right now.</p>}
          {!studentId && cross.items.map((it) => (
            <div key={it.slot.id} className="ac-cross-item">
              <p><b>{it.slot.courseCode} {it.slot.type}, group {it.slot.groupNumber}</b> ({it.slot.day} {it.slot.startTime}, {it.slot.room}): {it.reasons[0]}.</p>
              {it.options.length === 0 ? <p className="cp-note">No other group with the same instructor fits.</p> : (
                <ul className="ac-cross-list">
                  {it.options.map((o) => {
                    const on = choice?.alt === o.slot.id;
                    return (
                      <li key={o.slot.id}>
                        <button type="button" className={`ac-cross-card${on ? " on" : ""}`} onClick={() => setChoice({ slot: it.slot.id, alt: o.slot.id, text: `${it.slot.courseCode} ${it.slot.type} group ${o.slot.groupNumber}, ${o.slot.day} ${o.slot.startTime} in ${o.slot.room}` })}>
                          <b>Group {o.slot.groupNumber}</b>
                          <span>{o.slot.day} {o.slot.startTime}–{o.slot.endTime}</span>
                          <small>{o.slot.room} · {o.remaining} seat{o.remaining === 1 ? "" : "s"} free · {o.problemsAfter === 0 ? "fixes the problem" : "fewer problems"}</small>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {choice && it.options.some((o) => o.slot.id === choice.alt) && (
                <div className="dc-card-actions">
                  <span className="dc-help">Attend {choice.text} until your arrangement ends?</span>
                  <button type="button" className="button primary" disabled={busy} onClick={confirm}>{busy ? "Saving..." : "Yes, attend this group"}</button>
                  <button type="button" className="button secondary" onClick={() => setChoice(null)}>Cancel</button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
