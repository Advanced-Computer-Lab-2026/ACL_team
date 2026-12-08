import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Sparkles } from "lucide-react";

import { AgentThinking } from "../components/AgentOrb.jsx";
import CampusMap, { usePlayback } from "../components/CampusMap.jsx";
import { message } from "../components/accommodationBits.jsx";
import { useToast } from "../components/feedbackContext.js";
import { applyPlacement, clearPlacement, getPlacement, getStudentRoute, suggestPlacement } from "../services/examService.js";
import { getCampus } from "../services/campusService.js";
import "../styles/campus-map.css";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Placing students in exam halls (accessibility feature, step 4). Mazen proposes a hall for every student who has chosen
| a gate; the Coordinator can change any line, watch the walk on the map, and apply. The server re-checks every line.
*/
export default function ExamPlacement() {
  const { id } = useParams();
  const toast = useToast();
  const [view, setView] = useState(null);
  const [campus, setCampus] = useState(null);
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState(null);
  const [thinking, setThinking] = useState(false);
  const [edits, setEdits] = useState({});
  const [selected, setSelected] = useState(null);
  const [route, setRoute] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => getPlacement(id).then((v) => { setView(v); setError(""); }).catch((err) => setError(message(err, "The exam could not be loaded."))), [id]);
  useEffect(() => { load(); getCampus().then(setCampus).catch(() => {}); }, [load]);

  const proposed = useMemo(() => new Map((proposal?.assignments ?? []).map((a) => [a.student, a])), [proposal]);
  const hallFor = (s) => edits[s.student] ?? proposed.get(s.student)?.hall ?? s.hall ?? "";

  useEffect(() => {
    if (!selected) { setRoute(null); return; }
    const s = view?.seats.find((x) => x.student === selected);
    const hall = s && hallFor(s);
    if (!s?.gate || !hall) { setRoute(null); return; }
    if (hall === s.hall) {
      getStudentRoute(id, selected).then((r) => setRoute({ ...r.route, stepFree: r.stepFree })).catch(() => setRoute(null));
    } else if (campus) {
      import("../services/campusService.js").then(({ getRoutes }) => getRoutes(`gate:${s.gate}`, `room:${hall}`).then((r) => setRoute({ ...(s.stepFree ? r.stepfree : r.walk), stepFree: s.stepFree })).catch(() => setRoute(null)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, edits, proposal, view]);
  const playback = usePlayback(route?.seconds, `${selected}-${route?.entrance}-${route?.meters}`);

  if (error && !view) return <div className="cp-page"><p className="error-message" role="alert">{error}</p></div>;
  if (!view || !campus) return <div className="cp-page"><p className="cp-note">Loading...</p></div>;
  const { exam, summary } = view;
  const free = (h) => h.capacity - h.used - view.seats.filter((s) => hallFor(s) === h.code && s.hall !== h.code).length;
  const pending = view.seats.filter((s) => s.gate && hallFor(s) && hallFor(s) !== s.hall);

  async function ask() {
    setThinking(true);
    setProposal(null);
    setEdits({});
    try {
      const [p] = await Promise.all([suggestPlacement(id), new Promise((r) => setTimeout(r, 2400))]);
      setProposal(p);
      if (!p.assignments.length && !p.unplaced.length) toast.info("Nobody is waiting for a hall. Students must choose a gate first.");
    } catch (err) {
      setError(message(err, "The suggestion could not be made."));
    } finally {
      setThinking(false);
    }
  }

  async function apply() {
    setBusy(true);
    try {
      setView(await applyPlacement(id, pending.map((s) => ({ student: s.student, hall: hallFor(s), reason: edits[s.student] ? "Chosen by the Coordinator" : proposed.get(s.student)?.reason }))));
      toast.success(`${pending.length} placed. The students were told.`);
      setProposal(null);
      setEdits({});
      setError("");
    } catch (err) {
      setError(message(err, "The placement could not be applied."));
    } finally {
      setBusy(false);
    }
  }

  async function take(student) {
    try { setView(await clearPlacement(id, student)); } catch (err) { setError(message(err, "The hall could not be cleared.")); }
  }

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">COORDINATOR · EXAM PLACEMENT</p>
          <h1>{exam.course} {exam.kind.toLowerCase()} exam</h1>
          <p className="page-description">{new Date(exam.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · {exam.startTime}–{exam.endTime}</p>
        </div>
        <button type="button" className="button primary" onClick={ask} disabled={thinking || summary.withGate === summary.placed}><Sparkles size={15} aria-hidden="true" /> Ask Mazen to place</button>
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}

      <ul className="ac-stats ep-stats">
        <li>{summary.seats}<small>with arrangement</small></li>
        <li className={summary.withGate === summary.seats ? "ok" : "wait"}>{summary.withGate}<small>chose a gate</small></li>
        <li className={summary.placed === summary.seats ? "ok" : "wait"}>{summary.placed}<small>placed</small></li>
                <li>{view.halls.reduce((n, h) => n + h.capacity - h.used, 0)}<small>free seats</small></li>
      </ul>

      {thinking && <AgentThinking agent={{ name: "Mazen", role: "Exam Hall Placer", color: "#b07a14" }} steps={["Reading the gates students chose", "Finding the nearest halls", "Checking free seats", "Placing the groups"]} />}
      {proposal && !thinking && (
        <div className="ag-panel result ok" style={{ "--agent": proposal.agent.color }}>
          <span className="ag-orb ok" aria-hidden="true"><i className="b1" /><i className="b2" /><i className="b3" /></span>
          <div className="ag-result">
            <p className="ag-who"><b>{proposal.agent.name}</b> · {proposal.agent.role}</p>
            <p className="ag-title">{proposal.assignments.length ? `Proposed ${proposal.assignments.length} placements` : "Nothing to place"}</p>
            <ul className="ag-checks">
              {proposal.groups.map((g) => (
                <li key={g.key} className="ag-check ok"><span><b>{g.key} · {g.size}</b><small>{g.halls.map((h) => `${h.hall} (${h.n})`).join(", ")}{g.reason ? ` — ${g.reason}` : ""}</small></span></li>
              ))}
            </ul>
            {!proposal.usedAgent && <p className="ag-body">Mazen was not available, so the nearest hall with a free seat was used.</p>}
            {proposal.unplaced.length > 0 && <p className="ag-body">No free seat for: {proposal.unplaced.map((u) => u.name).join(", ")}.</p>}
          </div>
        </div>
      )}

      <section className="dc-section ep-list">
        <h3>Students with an approved arrangement</h3>
        <p className="dc-help">Only students whose medical arrangement is already approved are placed here{summary.others > 0 ? ` (${summary.others} other ${summary.others === 1 ? "student sits" : "students sit"} the exam without one)` : ""}. Click a student to choose a hall and see the walk.</p>
        {view.seats.length === 0 && <p className="cp-note">No student taking this exam has an approved arrangement.</p>}
        <ul className="ep-rows">
          {view.seats.map((s) => {
            const hall = hallFor(s);
            const open = selected === s.student;
            const prop = proposed.get(s.student);
            return (
              <li key={s.student} className={`ep-row${open ? " open" : ""}`}>
                <button type="button" className="ep-head" aria-expanded={open} onClick={() => setSelected(open ? null : s.student)}>
                  <b>{s.name}</b>
                  <span className="ep-chip">{s.gate ? `Gate ${s.gate}` : "No gate yet"}</span>
                  <span className={`ep-chip ${hall ? (hall === s.hall ? "ok" : "new") : ""}`}>{hall ? (hall === s.hall ? `Placed · ${hall}` : `Proposed · ${hall}`) : "No hall"}</span>
                  <span className="ep-caret" aria-hidden="true">{open ? "▴" : "▾"}</span>
                </button>
                {open && (
                  <div className="ep-body">
                    <div className="ep-controls">
                      <label>Hall
                        <select value={hall} disabled={!s.gate} onChange={(e) => setEdits((x) => ({ ...x, [s.student]: e.target.value }))} aria-label={`Hall for ${s.name}`}>
                          <option value="">{s.gate ? "Choose…" : "Waiting for the student to choose a gate"}</option>
                          {view.halls.filter((h) => !s.stepFree || h.stepFree).map((h) => <option key={h.code} value={h.code} disabled={free(h) <= 0 && h.code !== hall}>{h.code} · {h.kind === "Exam hall" ? "Exam hall" : "Lecture hall"} · {Math.max(0, free(h))} free</option>)}
                        </select>
                      </label>
                      {s.hall && <button type="button" className="ep-link" onClick={() => take(s.student)}>Undo placement</button>}
                    </div>
                    {prop && hall === prop.hall && hall !== s.hall && <p className="ep-hint">{prop.minutes} min walk · {prop.reason}</p>}
                    {s.hall && s.reason && hall === s.hall && <p className="ep-hint">{s.reason}</p>}
                    <CampusMap campus={campus} route={route?.ok ? route : null} mode={route?.stepFree ? "stepfree" : "walk"} progress={route?.ok ? playback.progress : 0} from={s.gate ? `gate:${s.gate}` : ""} />
                    <p className="dc-help">{route?.ok ? `${route.minutes} min from gate ${s.gate}${route.stepFree ? " (step-free)" : ""}` : s.gate ? "Pick a hall to see the walk." : "This student has not chosen a gate yet."}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="dc-card-actions">
          <button type="button" className="button primary" disabled={!pending.length || busy} onClick={apply}>{busy ? "Applying..." : pending.length ? `Apply ${pending.length} placements` : "Nothing to apply"}</button>
        </div>
      </section>
    </div>
  );
}
