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
  { id: "cumulative", label: "Improve my cumulative CGPA", hint: "See how your next courses could move your CGPA. Your advisor builds the plan and the predictions." },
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

  const planFor = (d, m) => (m === "cumulative" ? d?.planningNext : d?.planning);
  const defaultsFor = (d, m) => {
    const p = planFor(d, m);
    if (!p) return { target: null, chosen: [] };
    const codes = m === "cumulative" ? [] : p.courses.filter((c) => c.failedBefore).map((c) => c.code);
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
  const toggle = (code) => setChosen((now) => (now.includes(code) ? now.filter((c) => c !== code) : [...now, code]));
  const pickMode = (next) => {
    setMode(next);
    const d = defaultsFor(data, next);
    setTarget(d.target);
    setChosen(d.chosen);
  };

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const request = await submitAcademicImprovement({ mode, targetCgpa: Number(target), strugglingCourses: mode === "semester" ? chosen : [], concerns: concerns.trim() });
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
              planning.bounds.canImprove ? (
                <div className="sim-field">
                  <label htmlFor="target">Target CGPA <b>{Number(target).toFixed(2)}</b></label>
                  {/* Lower is better: the left end is the CGPA now, the right end the best this record supports */}
                  <input id="target" type="range" min={-planning.bounds.maxTarget} max={-planning.bounds.minTarget} step="0.01" value={-(target ?? planning.bounds.maxTarget)} onChange={(e) => setTarget(Number((-Number(e.target.value)).toFixed(2)))} />
                  <small>Lower is better. You can aim from {planning.bounds.maxTarget.toFixed(2)} (your CGPA now) down to {planning.bounds.minTarget.toFixed(2)} (the best your record supports).</small>
                </div>
              ) : (
                <p className="sim-note">Your CGPA now is <b>{planning.bounds.maxTarget.toFixed(2)}</b>. With these courses, your past results do not yet show grades that would lower it, so your target is to keep <b>{planning.bounds.maxTarget.toFixed(2)}</b>. Your advisor can look at how to do better.</p>
              )
            ) : <p className="ai-muted">Targets appear once your official CGPA and graded credits are on record.</p>}

            {mode === "semester" ? (
              <div className="sim-field">
                <span className="sim-label">Courses you need help with</span>
                <div className="sim-chips">
                  {planning?.courses.map((c) => (
                    <button key={c.code} type="button" className={chosen.includes(c.code) ? "on" : ""} aria-pressed={chosen.includes(c.code)} onClick={() => toggle(c.code)}>
                      {c.code}{c.failedBefore ? " · retake" : ""}
                    </button>
                  ))}
                  {planning && !planning.courses.length && <p className="ai-muted">You have no courses in progress and nothing to retake.</p>}
                </div>
              </div>
            ) : (
              <p className="sim-note">You do not need to pick courses. Your advisor chooses your next courses and builds the plan, and you will see the predicted CGPA on <b>My plan</b>.</p>
            )}

            <div className="sim-field">
              <label htmlFor="concerns" className="sim-label">What is getting in the way?</label>
              <textarea id="concerns" rows={3} value={concerns} minLength={10} maxLength={1500} required onChange={(e) => setConcerns(e.target.value)} placeholder="A sentence or two is enough." />
            </div>

            <div className="sim-actions">
              <button type="submit" className="button primary" disabled={busy || !data.advisor || !planning || (mode === "semester" && !chosen.length) || concerns.trim().length < 10}><Send size={15} aria-hidden="true" /> {busy ? "Sending..." : "Send to my advisor"}</button>
            </div>
          </form>

          {data.requests.length > 0 && (
            <section className="ai-panel sim-card">
              <h2>Your requests</h2>
              <ul className="sim-list">
                {data.requests.map((r) => (
                  <li key={r.id}><span>{r.mode === "cumulative" ? "Cumulative" : "This semester"} · target {r.targetCgpa.toFixed(2)}{r.mode === "cumulative" ? "" : ` · ${r.strugglingCourses.map((c) => c.code).join(", ")}`}</span><span className="ai-status">{r.status}</span></li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
