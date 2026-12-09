import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Send } from "lucide-react";

import ScenarioLab from "../components/ScenarioLab.jsx";
import AcademicImprovementSnapshot from "../components/AcademicImprovementSnapshot.jsx";
import { useToast } from "../components/feedbackContext.js";
import { getMyAcademicImprovement, simulateMyScenarios, submitAcademicImprovement } from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

function errorMessage(error, fallback) {
  return error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || fallback;
}

/*
| Student: ask your advisor for help. One short form, with an optional private "try grades yourself" area.
| The target can only be set to something realistic for the student's own record.
*/
export default function AcademicImprovement() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [target, setTarget] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [concerns, setConcerns] = useState("");
  const [lab, setLab] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getMyAcademicImprovement()
      .then((result) => {
        if (!active) return;
        setData(result);
        const p = result.planning;
        if (p) {
          setTarget(p.suggestedTarget ?? p.bounds.maxTarget);
          setChosen(p.courses.filter((c) => c.failedBefore).map((c) => c.code));
          setLab(p.scenarios);
        }
      })
      .catch((err) => active && setError(errorMessage(err, "Your academic information could not be loaded.")));
    return () => { active = false; };
  }, []);

  const planning = data?.planning;
  const others = useMemo(() => (data?.academicSnapshot.courseOptions ?? []).filter((c) => !planning?.courses.some((p) => p.code === c.code) && !chosen.includes(c.code)), [data, planning, chosen]);

  const toggle = (code) => setChosen((now) => (now.includes(code) ? now.filter((c) => c !== code) : [...now, code]));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const request = await submitAcademicImprovement({ targetCgpa: Number(target), strugglingCourses: chosen, concerns: concerns.trim() });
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

  return (
    <div className="ai-page sim-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · ACADEMIC IMPROVEMENT</p>
          <h1>Improve my grades</h1>
          <p className="page-description">Choose a goal that fits your record and ask your advisor for a plan.</p>
        </div>
        <Link className="button secondary" to="/academic-improvement/plan">My plan</Link>
      </header>

      {error && <p className="error-message" role="alert">{error}</p>}
      {data && (
        <>
          <ul className="sim-stats">
            <li><small>CGPA now</small><b>{data.baseline ? data.baseline.cgpa.toFixed(2) : "—"}</b><span>lower is better</span></li>
            <li><small>Best realistic this term</small><b>{planning ? planning.bounds.minTarget.toFixed(2) : "—"}</b><span>from your own record</span></li>
            <li><small>Advisor</small><b className="sim-name">{data.advisor?.fullName ?? "None yet"}</b><span>{data.advisor ? "will read your request" : "needed to send a request"}</span></li>
          </ul>

          <form className="ai-panel sim-card" onSubmit={submit}>
            <h2>Ask your advisor</h2>

            {planning ? (
              <div className="sim-field">
                <label htmlFor="target">Target CGPA <b>{Number(target).toFixed(2)}</b></label>
                <input id="target" type="range" min={planning.bounds.minTarget} max={planning.bounds.maxTarget} step="0.05" value={target ?? planning.bounds.maxTarget} onChange={(e) => setTarget(Number(e.target.value))} />
                <small>You can aim between {planning.bounds.minTarget.toFixed(2)} (the best your record supports this term) and {planning.bounds.maxTarget.toFixed(2)} (where you are).</small>
              </div>
            ) : <p className="ai-muted">Targets appear once your official CGPA and graded credits are on record.</p>}

            <div className="sim-field">
              <span className="sim-label">Courses you need help with</span>
              <div className="sim-chips">
                {planning?.courses.map((c) => (
                  <button key={c.code} type="button" className={chosen.includes(c.code) ? "on" : ""} aria-pressed={chosen.includes(c.code)} onClick={() => toggle(c.code)}>
                    {c.code}{c.failedBefore ? " · retake" : ""}
                  </button>
                ))}
                {chosen.filter((code) => !planning?.courses.some((c) => c.code === code)).map((code) => (
                  <button key={code} type="button" className="on" aria-pressed="true" onClick={() => toggle(code)}>{code}</button>
                ))}
              </div>
              {others.length > 0 && (
                <select aria-label="Add another course" value="" onChange={(e) => e.target.value && toggle(e.target.value)}>
                  <option value="">Add another course…</option>
                  {others.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
                </select>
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

          {planning && lab.length > 0 && (
            <details className="ai-panel sim-fold">
              <summary>Try grades yourself <small>private, never changes your record</small></summary>
              <ScenarioLab planning={planning} baseline={data.baseline} target={target} scenarios={lab} onChange={setLab} simulate={simulateMyScenarios} gradePoints={data.gradePoints} />
            </details>
          )}

          <details className="ai-panel sim-fold">
            <summary>My academic record</summary>
            <AcademicImprovementSnapshot snapshot={data.academicSnapshot} transcriptPath="/my/transcript" />
          </details>

          {data.requests.length > 0 && (
            <section className="ai-panel sim-card">
              <h2>Your requests</h2>
              <ul className="sim-list">
                {data.requests.map((r) => (
                  <li key={r.id}><span>Target {r.targetCgpa.toFixed(2)} · {r.strugglingCourses.map((c) => c.code).join(", ")}</span><span className="ai-status">{r.status}</span></li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
