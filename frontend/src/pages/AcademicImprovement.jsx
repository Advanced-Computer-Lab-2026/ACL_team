import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Send } from "lucide-react";

import AcademicImprovementSnapshot from "../components/AcademicImprovementSnapshot.jsx";
import { useToast } from "../components/feedbackContext.js";
import { getMyAcademicImprovement, submitAcademicImprovement } from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

function errorMessage(error, fallback) {
  return error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || fallback;
}

const TABS = [
  { id: "semester", label: "Improve this semester", hint: "The courses you are taking now, plus failed courses you still need to retake." },
  { id: "cumulative", label: "Improve my cumulative CGPA", hint: "The next courses to take, picked to help your CGPA most: failed courses first, then heavy credits where you usually do well." },
];

/*
| Student: ask your advisor for help. Two goals to choose from (this semester, or the cumulative CGPA through next courses).
| The target can only be set to something realistic for the student's own record.
*/
export default function AcademicImprovement() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [mode, setMode] = useState("semester");
  const [target, setTarget] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [concerns, setConcerns] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const planFor = (d, m) => (m === "cumulative" ? d?.planningNext : d?.planning);
  const defaultsFor = (d, m) => {
    const p = planFor(d, m);
    if (!p) return { target: null, chosen: [] };
    const codes = m === "cumulative" ? (p.next ?? []).filter((c) => c.recommended).map((c) => c.code) : p.courses.filter((c) => c.failedBefore).map((c) => c.code);
    return { target: p.suggestedTarget ?? p.bounds.maxTarget, chosen: codes };
  };

  useEffect(() => {
    let active = true;
    getMyAcademicImprovement()
      .then((result) => {
        if (!active) return;
        setData(result);
        const d = defaultsFor(result, "semester");
        setTarget(d.target);
        setChosen(d.chosen);
      })
      .catch((err) => active && setError(errorMessage(err, "Your academic information could not be loaded.")));
    return () => { active = false; };
  }, []);

  const planning = planFor(data, mode);
  const next = planning?.next ?? [];
  const shown = showAll ? next : next.filter((c) => c.recommended || chosen.includes(c.code));
  const load = next.filter((c) => chosen.includes(c.code)).reduce((sum, c) => sum + c.creditHours, 0);
  const toggle = (code) => setChosen((now) => (now.includes(code) ? now.filter((c) => c !== code) : [...now, code]));
  const pickMode = (next) => {
    setMode(next);
    setShowAll(false);
    const d = defaultsFor(data, next);
    setTarget(d.target);
    setChosen(d.chosen);
  };

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const request = await submitAcademicImprovement({ mode, targetCgpa: Number(target), strugglingCourses: chosen, concerns: concerns.trim() });
      setData((now) => ({ ...now, requests: [request, ...now.requests] }));
      setConcerns("");
      toast.success("Your request was sent to your advisor.");
    } catch (err) {
      setError(errorMessage(err, "Your request could not be sent."));
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) return <div className="ai-page"><p className="ai-muted">Loading...</p></div>;
  const tab = TABS.find((t) => t.id === mode);

  return (
    <div className="ai-page sim-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · ACADEMIC IMPROVEMENT</p>
          <h1>Improve my grades</h1>
          <p className="page-description">Choose a goal that fits your record and ask your advisor for a plan.</p>
        </div>
        <div className="ai-button-row">
          <Link className="button secondary" to="/academic-improvement/plan">My plan</Link>
          <Link className="button secondary" to="/academic-improvement/planner">My planner</Link>
        </div>
      </header>

      {error && <p className="error-message" role="alert">{error}</p>}
      {data && (
        <>
          <AcademicImprovementSnapshot snapshot={data.academicSnapshot} transcriptPath="/my/transcript" />

          <div className="sim-tabs" role="tablist" aria-label="What do you want to improve">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={mode === t.id} className={mode === t.id ? "on" : ""} onClick={() => pickMode(t.id)}>{t.label}</button>
            ))}
          </div>

          <form className="ai-panel sim-card" onSubmit={submit}>
            <p className="sim-sub">{tab.hint} Advisor: <b>{data.advisor?.fullName ?? "none yet"}</b></p>

            {planning ? (
              <div className="sim-field">
                <label htmlFor="target">Target CGPA <b>{Number(target).toFixed(2)}</b></label>
                <input id="target" type="range" min={planning.bounds.minTarget} max={planning.bounds.maxTarget} step="0.05" value={target ?? planning.bounds.maxTarget} onChange={(e) => setTarget(Number(e.target.value))} />
                <small>You can aim between {planning.bounds.minTarget.toFixed(2)} (the best your record supports) and {planning.bounds.maxTarget.toFixed(2)} (where you are now). Lower is better.</small>
              </div>
            ) : <p className="ai-muted">Targets appear once your official CGPA and graded credits are on record.</p>}

            <div className="sim-field">
              <span className="sim-label">{mode === "cumulative" ? "Next courses (tick the ones you want to plan)" : "Courses you need help with"}</span>
              {mode === "semester" ? (
                <div className="sim-chips">
                  {planning?.courses.map((c) => (
                    <button key={c.code} type="button" className={chosen.includes(c.code) ? "on" : ""} aria-pressed={chosen.includes(c.code)} onClick={() => toggle(c.code)}>
                      {c.code}{c.failedBefore ? " · retake" : ""}
                    </button>
                  ))}
                  {planning && !planning.courses.length && <p className="ai-muted">You have no courses in progress and nothing to retake.</p>}
                </div>
              ) : (
                <div className="sim-cum">
                  <p className="sim-sub">We suggest these because they can lift your CGPA the most. Untick any you do not plan to take.</p>
                  <div className="sim-load" aria-label={`Planned load ${load} of 18 credits`}>
                    <span>Planned load <b>{load}</b> of 18 credits</span>
                    <i><u style={{ width: `${Math.min(100, (load / 18) * 100)}%` }} className={load > 18 ? "over" : ""} /></i>
                  </div>
                  <div className="sim-cards">
                    {shown.map((c) => (
                      <button key={c.code} type="button" className={`sim-card-course${chosen.includes(c.code) ? " on" : ""}`} aria-pressed={chosen.includes(c.code)} onClick={() => toggle(c.code)}>
                        <span className="sim-card-top"><b>{c.code}</b><em>{c.creditHours} credits</em></span>
                        <span className="sim-card-name">{c.name}</span>
                        <small>{c.why}</small>
                        <span className="sim-card-tick" aria-hidden="true">{chosen.includes(c.code) ? "✓" : "+"}</span>
                      </button>
                    ))}
                  </div>
                  {planning && !planning.next?.length && <p className="ai-muted">No remaining courses to suggest.</p>}
                  {(planning?.next?.length ?? 0) > shown.length && <button type="button" className="sim-link" onClick={() => setShowAll(true)}>Show {planning.next.length - shown.length} more courses</button>}
                </div>
              )}
            </div>

            <div className="sim-field">
              <label htmlFor="concerns" className="sim-label">What is getting in the way?</label>
              <textarea id="concerns" rows={3} value={concerns} minLength={10} maxLength={1500} required onChange={(e) => setConcerns(e.target.value)} placeholder="A sentence or two is enough." />
            </div>

            <div className="sim-actions">
              <button type="submit" className="button primary" disabled={busy || !data.advisor || !planning || !chosen.length || concerns.trim().length < 10}><Send size={15} aria-hidden="true" /> {busy ? "Sending..." : "Send to my advisor"}</button>
            </div>
          </form>

          {data.requests.length > 0 && (
            <section className="ai-panel sim-card">
              <h2>Your requests</h2>
              <ul className="sim-list">
                {data.requests.map((r) => (
                  <li key={r.id}><span>{r.mode === "cumulative" ? "Cumulative" : "This semester"} · target {r.targetCgpa.toFixed(2)} · {r.strugglingCourses.map((c) => c.code).join(", ")}</span><span className="ai-status">{r.status}</span></li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
