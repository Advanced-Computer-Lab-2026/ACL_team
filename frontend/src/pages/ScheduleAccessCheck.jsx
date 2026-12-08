import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Accessibility, CheckCircle2, Footprints, Pause, Play, RotateCcw, Shuffle, TriangleAlert } from "lucide-react";

import CampusMap, { usePlayback } from "../components/CampusMap.jsx";
import { message } from "../components/accommodationBits.jsx";
import { useToast } from "../components/feedbackContext.js";
import { cancelCross, getCross, getScheduleCheck, startCross } from "../services/accessibilityService.js";
import { getCampus } from "../services/campusService.js";
import "../styles/campus-map.css";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Walking times of a schedule (accessibility feature). The page answers one question first: does the week work?
| Problems come first, each with the way to fix it; the rest of the week is one day at a time.
*/
const STATUS = { ok: ["Comfortable", "ok"], tight: ["Tight", "wait"], short: ["Too short", "bad"], blocked: ["No way there", "bad"] };
const MODES = [["walk", "Usual route", Footprints], ["stepfree", "Step-free", Accessibility]];
const short = (day) => day.slice(0, 3);
const dateText = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

// compact: the short version a student sees inside their approved arrangement (no week, no map, no route toggle)
export default function ScheduleAccessCheck({ compact = false }) {
  const { studentId } = useParams();
  const toast = useToast();
  const [mode, setMode] = useState("");
  const [data, setData] = useState(null);
  const [cross, setCross] = useState(null);
  const [campus, setCampus] = useState(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(null);
  const [day, setDay] = useState("");
  const [open, setOpen] = useState(null); // the problem whose fixes are shown
  const [choice, setChoice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [picks, setPicks] = useState({});

  const loadCross = () => getCross(studentId).then(setCross).catch(() => setCross(null));
  const reload = async () => { setData(await getScheduleCheck(studentId, mode)); await loadCross(); };

  useEffect(() => { getCampus().then(setCampus).catch(() => {}); loadCross(); }, [studentId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true;
    getScheduleCheck(studentId, mode)
      .then((d) => { if (alive) { setData(d); setError(""); setPicked(null); if (!mode) setMode(d.mode); } })
      .catch((err) => alive && setError(message(err, "The schedule could not be checked.")));
    return () => { alive = false; };
  }, [studentId, mode]);

  const transitions = useMemo(() => data?.days.flatMap((d) => d.transitions.map((t) => ({ ...t, day: d.day }))) ?? [], [data]);
  // every problem in plain words, tied to the break it is about
  const problems = useMemo(() => {
    if (!data) return [];
    return data.problemList.map((p, i) => {
      if (p.type === "room") return { key: `r${i}`, day: p.day, title: `${p.course} in ${p.room}`, why: "This room can only be reached by stairs, or its lift is out of order.", slotIds: [p.slotId], transition: null };
      const t = transitions.find((x) => x.from === p.fromId && x.to === p.toId);
      const overlap = t && t.gapMinutes < 0;
      return { key: `g${i}`, day: p.day, title: `${p.from} → ${p.to}`, why: overlap ? `The two classes overlap by ${-t.gapMinutes} min.` : p.status === "blocked" ? "There is no way to walk between these rooms." : `Only ${t?.gapMinutes ?? 0} min between them, and the walk takes ${(mode === "stepfree" ? t?.stepfree : t?.walk)?.minutes ?? "?"} min.`, slotIds: [p.fromId, p.toId], transition: t };
    });
  }, [data, transitions, mode]);

  const selected = picked ?? problems.find((p) => p.transition)?.transition ?? transitions.find((t) => t.status === "tight") ?? transitions[0];
  const shownDay = day || selected?.day || data?.days[0]?.day || "";
  const route = selected?.points?.length ? { ok: true, points: selected.points, seconds: (mode === "stepfree" ? selected.stepfree : selected.walk).seconds } : null;
  const playback = usePlayback(route?.seconds, selected ? `${selected.from}-${selected.to}-${mode}` : "");

  async function confirm() {
    setBusy(true);
    try {
      await startCross(choice.slot, choice.alt);
      toast.success("Done. You attend that group for as long as your arrangement lasts.");
      setChoice(null);
      setOpen(null);
      await reload();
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
      await reload();
    } catch (err) {
      setError(message(err, "That could not be undone."));
    }
  }

  // The short version for a normal student: each class that is hard to reach, with the other times to pick from
  if (compact) {
    if (!data) return null;
    const normal = Boolean(cross?.eligible);
    const pickOf = (it) => picks[it.slot.id] ?? it.options[0]?.slot.id;
    async function attend(it) {
      setBusy(true);
      try {
        await startCross(it.slot.id, pickOf(it));
        toast.success("Done. You attend that group for as long as your arrangement lasts.");
        await loadCross();
      } catch (err) {
        setError(message(err, "That could not be arranged."));
        loadCross();
      } finally {
        setBusy(false);
      }
    }
    return (
      <section className="dc-section ad-classes sc-compact">
        <div className="sc-head">
          <h3>Your classes</h3>
          {normal && <span className={`sc-chip ${cross.items.length ? "wait" : "ok"}`}>{cross.items.length ? `${cross.items.length} to fix` : cross.active.length ? "Group changed" : "All easy to reach"}</span>}
        </div>
        {error && <p className="error-message" role="alert">{error}</p>}
        {!normal && <p className="sc-allgood"><CheckCircle2 size={18} aria-hidden="true" /> Your advisor looks after your schedule and the walking between your classes.</p>}
        {normal && cross.active.map((a) => (
          <div key={a.id} className="sc-fixcard done">
            <Shuffle size={18} aria-hidden="true" />
            <span><b>{a.course} {a.type} moved to group {a.group}</b><small>{a.day} {a.startTime}–{a.endTime} · {a.room} · until {dateText(a.until)}</small></span>
            <button type="button" className="button secondary sc-back" onClick={() => undo(a.id)}>Go back</button>
          </div>
        ))}
        {normal && cross.items.length === 0 && cross.active.length === 0 && <p className="sc-allgood"><CheckCircle2 size={18} aria-hidden="true" /> You can get to every class in time.</p>}
        {normal && cross.items.map((it) => (
          <section key={it.slot.id} className="sc-fixcard">
            <div className="sc-fixcard-head">
              <TriangleAlert size={18} aria-hidden="true" />
              <span><b>{it.slot.courseCode} {it.slot.type} · {it.slot.day} {it.slot.startTime} · {it.slot.room}</b><small>{it.reasons[0]}.</small></span>
            </div>
            {it.options.length === 0 ? <p className="dc-help">No other group with {it.slot.instructor || "the same instructor"} fits. The Coordinator can help you.</p> : (
              <>
                <p className="dc-help">Attend another group with the same instructor ({it.slot.instructor}) instead:</p>
                <ul className="sc-opts">
                  {it.options.map((o, i) => (
                    <li key={o.slot.id}>
                      <button type="button" className={pickOf(it) === o.slot.id ? "on" : ""} onClick={() => setPicks((x) => ({ ...x, [it.slot.id]: o.slot.id }))}>
                        <b>{o.slot.day} {o.slot.startTime}</b>
                        <span>Group {o.slot.groupNumber} · {o.slot.room}</span>
                        {i === 0 && <em>Best fit</em>}
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" className="button primary sc-attend" disabled={busy} onClick={() => attend(it)}>{busy ? "Saving..." : "Attend this group"}</button>
              </>
            )}
          </section>
        ))}
        <WeekList data={data} />
      </section>
    );
  }

  if (error && !data) return <div className="cp-page"><p className="error-message" role="alert">{error}</p></div>;
  if (!data || (!campus && !compact)) return <div className="cp-page"><p className="cp-note">Loading...</p></div>;

  const s = data.summary;
  const attention = problems.length;
  const dayData = data.days.find((d) => d.day === shownDay);
  const dayHasProblem = (d) => problems.some((p) => p.day === d);
  const fixesFor = (p) => (cross?.items ?? []).filter((it) => p.slotIds.includes(it.slot.id));
  const canFix = Boolean(cross?.eligible) && !studentId;

  return (
    <div className={compact ? "sc-page sc-compact" : "cp-page sc-page"}>
      {!compact && <div className="page-heading">
        <div>
          <p className="eyebrow">ACCESSIBILITY · WALKING TIMES</p>
          <h1>{data.student.name}</h1>
          <p className="page-description">Can you get from each class to the next in the time you have?{data.modeReason === "arrangement" ? " Checked step-free because of an approved arrangement." : ""}</p>
        </div>
        <div className="sc-modes" role="tablist" aria-label="Route type">
          {MODES.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={data.mode === id} className={data.mode === id ? "on" : ""} onClick={() => setMode(id)}><Icon size={14} aria-hidden="true" /> {label}</button>
          ))}
        </div>
      </div>}
      {error && <p className="error-message" role="alert">{error}</p>}

      {data.days.length === 0 ? <p className="cp-note">There are no classes in this schedule yet.</p> : (
        <>
          <div className={`sc-verdict ${attention ? "bad" : "ok"}`}>
            {attention ? <TriangleAlert size={20} aria-hidden="true" /> : <CheckCircle2 size={20} aria-hidden="true" />}
            <div>
              <b>{attention ? `${attention} ${attention === 1 ? "class is" : "classes are"} hard to reach` : compact ? "All your classes are easy to reach" : "Your week works"}</b>
              <span>{s.classes} classes{s.ok ? ` · ${s.ok} comfortable breaks` : ""}{s.tight ? ` · ${s.tight} tight` : ""}</span>
            </div>
          </div>

          {cross?.active?.length > 0 && (
            <ul className="sc-temps">
              {cross.active.map((a) => (
                <li key={a.id}>
                  <Shuffle size={15} aria-hidden="true" />
                  <span><b>{a.course} {a.type}: group {a.group}</b> instead of group {a.replaces} · {a.day} {a.startTime} · {a.room} · until {dateText(a.until)}</span>
                  <button type="button" className="ep-link" onClick={() => undo(a.id)}>Go back</button>
                </li>
              ))}
            </ul>
          )}

          <div className={compact ? "" : "cm-layout"}>
            <div className="sc-main">
              {attention > 0 && (
                <section className="sc-block">
                  <h3>Needs attention</h3>
                  <ul className="sc-problems">
                    {problems.map((p) => {
                      const fixes = canFix ? fixesFor(p) : [];
                      const isOpen = open === p.key;
                      return (
                        <li key={p.key} className={`sc-problem${selected && p.transition && selected.from === p.transition.from && selected.to === p.transition.to ? " on" : ""}`}>
                          <button type="button" className="sc-problem-head" onClick={() => { if (p.transition) { setPicked(p.transition); setDay(p.day); } setOpen(isOpen ? null : p.key); }}>
                            <span><b>{p.day}: {p.title}</b><small>{p.why}</small></span>
                            {canFix && <em>{fixes.some((f) => f.options.length) ? "See fixes" : "No fix"}</em>}
                          </button>
                          {isOpen && canFix && (
                            <div className="sc-fixes">
                              {fixes.every((f) => f.options.length === 0) ? <p className="dc-help">No other group with the same instructor fits. Please talk to your advisor.</p> : (
                                <>
                                  <p className="dc-help">Attend another group of the same course with the same instructor until {dateText(cross.until)}. Your registered group does not change.</p>
                                  {fixes.map((f) => f.options.length > 0 && (
                                    <div key={f.slot.id}>
                                      <p className="sc-fix-for">Instead of {f.slot.courseCode} {f.slot.type} group {f.slot.groupNumber}</p>
                                      <ul className="ac-cross-list">
                                        {f.options.map((o) => {
                                          const on = choice?.alt === o.slot.id;
                                          return (
                                            <li key={o.slot.id}>
                                              <button type="button" className={`ac-cross-card${on ? " on" : ""}`} onClick={() => setChoice({ slot: f.slot.id, alt: o.slot.id, text: `${f.slot.courseCode} ${f.slot.type} group ${o.slot.groupNumber}, ${o.slot.day} ${o.slot.startTime} in ${o.slot.room}` })}>
                                                <b>Group {o.slot.groupNumber}</b>
                                                <span>{o.slot.day} {o.slot.startTime}–{o.slot.endTime}</span>
                                                <small>{o.slot.room} · {o.remaining} free seat{o.remaining === 1 ? "" : "s"}</small>
                                              </button>
                                            </li>
                                          );
                                        })}
                                      </ul>
                                    </div>
                                  ))}
                                  {choice && fixes.some((f) => f.options.some((o) => o.slot.id === choice.alt)) && (
                                    <div className="sc-confirm">
                                      <span>Attend {choice.text}?</span>
                                      <button type="button" className="button primary" disabled={busy} onClick={confirm}>{busy ? "Saving..." : "Yes, attend it"}</button>
                                      <button type="button" className="button secondary" onClick={() => setChoice(null)}>Cancel</button>
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {!compact && <section className="sc-block">
                <h3>Your week</h3>
                <div className="sc-days" role="tablist" aria-label="Day">
                  {data.days.map((d) => (
                    <button key={d.day} type="button" role="tab" aria-selected={shownDay === d.day} className={`${shownDay === d.day ? "on" : ""}${dayHasProblem(d.day) ? " warn" : ""}`} onClick={() => setDay(d.day)}>{short(d.day)}{dayHasProblem(d.day) && <i aria-label="has a problem" />}</button>
                  ))}
                </div>
                {dayData && (
                  <ol className="sc-timeline">
                    {dayData.slots.map((sl, i) => {
                      const t = dayData.transitions[i - 1];
                      const info = t && (mode === "stepfree" ? t.stepfree : t.walk);
                      return (
                        <li key={sl.id}>
                          {t && (
                            <button type="button" className={`sc-break ${t.closedEnd ? "bad" : STATUS[t.status][1]}${selected && selected.from === t.from && selected.to === t.to ? " on" : ""}`} onClick={() => setPicked(transitions.find((x) => x.from === t.from && x.to === t.to))}>
                              <b>{t.closedEnd ? "Room has steps" : t.gapMinutes < 0 ? "Overlap" : STATUS[t.status][0]}</b>
                              <span>{t.gapMinutes < 0 ? `${-t.gapMinutes} min` : `${t.gapMinutes} min break`}{t.closedEnd ? "" : ` · ${t.fromRoom === t.toRoom ? "same room" : info?.ok ? `${info.minutes} min walk` : "no route"}`}</span>
                            </button>
                          )}
                          <div className={`sc-class${sl.crossId ? " temp" : ""}`}>
                            <time>{sl.startTime}<br />{sl.endTime}</time>
                            <span><b>{sl.courseCode} {sl.type}</b><small>{sl.instructor || `Group ${sl.groupNumber}`}{sl.crossId ? " · changed group" : ""}</small></span>
                            <em className={sl.stepFree === false && data.mode === "stepfree" ? "bad" : ""}>{sl.room}</em>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>}
            </div>

            {!compact && <aside className="cm-side">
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
            </aside>}
          </div>
        </>
      )}
    </div>
  );
}

// Read-only week for students: the classes of one day at a time, with the break and the walk between them
function WeekList({ data }) {
  const [day, setDay] = useState(data.days[0]?.day ?? "");
  const shown = data.days.find((d) => d.day === day) ?? data.days[0];
  if (!shown) return null;
  const hasProblem = (d) => data.problemList.some((p) => p.day === d);
  return (
    <div className="sc-week">
      <div className="sc-days" role="tablist" aria-label="Day">
        {data.days.map((d) => (
          <button key={d.day} type="button" role="tab" aria-selected={shown.day === d.day} className={`${shown.day === d.day ? "on" : ""}${hasProblem(d.day) ? " warn" : ""}`} onClick={() => setDay(d.day)}>{short(d.day)}{hasProblem(d.day) && <i aria-label="has a problem" />}</button>
        ))}
      </div>
      <ol className="sc-timeline">
        {shown.slots.map((sl, i) => {
          const t = shown.transitions[i - 1];
          const info = t && (data.mode === "stepfree" ? t.stepfree : t.walk);
          return (
            <li key={sl.id}>
              {t && (
                <div className={`sc-break static ${t.closedEnd ? "bad" : STATUS[t.status][1]}`}>
                  <i aria-hidden="true" />
                  <span>{t.closedEnd ? "Room has steps" : t.gapMinutes < 0 ? `Overlap of ${-t.gapMinutes} min` : `${t.gapMinutes} min break`}{t.closedEnd ? "" : ` · ${t.fromRoom === t.toRoom ? "same room" : info?.ok ? `${info.minutes} min walk` : "no route"}`}{!t.closedEnd && t.status !== "ok" && t.gapMinutes >= 0 ? <b> · {STATUS[t.status][0]}</b> : null}</span>
                </div>
              )}
              <div className={`sc-class${sl.crossId ? " temp" : ""}`}>
                <time>{sl.startTime}<br />{sl.endTime}</time>
                <span><b>{sl.courseCode} {sl.type}</b><small>{sl.instructor || `Group ${sl.groupNumber}`}{sl.crossId ? " · changed group" : ""}</small></span>
                <em>{sl.room}</em>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
