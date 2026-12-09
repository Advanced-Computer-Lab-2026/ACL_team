import { useEffect, useMemo, useState } from "react";

import ScenarioEditor from "../components/ScenarioEditor.jsx";
import ScenarioComparison from "../components/ScenarioComparison.jsx";
import useScenarioPreview from "../hooks/useScenarioPreview.js";
import AcademicImprovementSnapshot from "../components/AcademicImprovementSnapshot.jsx";
import { useToast } from "../components/feedbackContext.js";
import {
  getMyAcademicImprovement,
  simulateMyScenarios,
  submitAcademicImprovement,
} from "../services/academicImprovementService.js";
import "../styles/academic-improvement.css";

function errorMessage(error, fallback) {
  return error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || fallback;
}

function dateLabel(value) {
  return value ? new Date(value).toLocaleString() : "Just now";
}

export default function AcademicImprovement() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [targetCgpa, setTargetCgpa] = useState("");
  const [selectedCourses, setSelectedCourses] = useState([]);
  const [otherCourses, setOtherCourses] = useState("");
  const [concerns, setConcerns] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [whatIf, setWhatIf] = useState([
    { name: "Steady", termLabel: "Next term", courses: [] },
    { name: "Ambitious", termLabel: "Next term", courses: [] },
  ]);
  const whatIfPreview = useScenarioPreview(simulateMyScenarios, whatIf, Boolean(data?.baseline));

  useEffect(() => {
    let active = true;
    getMyAcademicImprovement()
      .then((result) => active && setData(result))
      .catch((err) => active && setError(errorMessage(err, "Your academic information could not be loaded.")));
    return () => { active = false; };
  }, []);

  const customCourses = useMemo(
    () => otherCourses.split(",").map((course) => course.trim()).filter(Boolean),
    [otherCourses]
  );
  const chosenCourses = useMemo(
    () => [...new Map([...selectedCourses, ...customCourses].map((course) => [course.toLowerCase(), course])).values()],
    [selectedCourses, customCourses]
  );

  function toggleCourse(code) {
    setSelectedCourses((current) =>
      current.includes(code) ? current.filter((item) => item !== code) : [...current, code]
    );
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const request = await submitAcademicImprovement({
        targetCgpa: Number(targetCgpa),
        strugglingCourses: chosenCourses,
        concerns: concerns.trim(),
      });
      setData((current) => ({ ...current, requests: [request, ...current.requests] }));
      setTargetCgpa("");
      setSelectedCourses([]);
      setOtherCourses("");
      setConcerns("");
      toast.success("Your request was sent to your assigned advisor.");
    } catch (err) {
      setError(errorMessage(err, "Your request could not be sent."));
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) return <div className="ai-page"><p className="ai-muted">Loading your academic information...</p></div>;

  return (
    <div className="ai-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · ACADEMIC IMPROVEMENT</p>
          <h1>Academic Improvement Simulator</h1>
          <p className="page-description">Set an academic goal, identify courses where you need support, and send your advisor a request with your current academic history.</p>
        </div>
      </header>

      {error && <p className="error-message" role="alert">{error}</p>}
      {!data ? null : (
        <>
          <section className="ai-panel">
            <div className="ai-panel-heading">
              <div>
                <h2>Your academic picture</h2>
                <p>This snapshot is retrieved from your academic records and included with each request.</p>
              </div>
              <span className="ai-advisor">{data.advisor ? `Advisor: ${data.advisor.fullName}` : "No assigned advisor"}</span>
            </div>
            <AcademicImprovementSnapshot snapshot={data.academicSnapshot} transcriptPath="/my/transcript" />
          </section>

          <section className="ai-panel ai-form">
            <div className="ai-panel-heading">
              <div>
                <h2>What-if explorer</h2>
                <p>Try future grades and course loads to see how your CGPA could move. This is private to you, uses your official record as the starting point, and never changes your grades or sends anything to your advisor.</p>
              </div>
              <span className="ai-chip">Estimate only</span>
            </div>
            {data.baseline ? (
              <>
                <ScenarioEditor scenarios={whatIf} onChange={setWhatIf} courseOptions={data.academicSnapshot.courseOptions} gradePoints={data.gradePoints} maxScenarios={4} />
                <ScenarioComparison
                  baseline={data.baseline}
                  target={Number(targetCgpa) >= 0.7 ? Number(targetCgpa) : null}
                  scenarios={whatIfPreview.result?.scenarios ?? []}
                  loading={whatIfPreview.loading}
                  error={whatIfPreview.error}
                />
              </>
            ) : <p className="ai-muted">Scenarios become available once your official CGPA and graded credits are on record.</p>}
          </section>

          <form className="ai-panel ai-form" onSubmit={submit}>
            <div className="ai-panel-heading">
              <div>
                <h2>Request academic improvement assistance</h2>
                <p>Your advisor will receive your goal, concerns, and the academic snapshot above.</p>
              </div>
            </div>
            {!data.advisor && <p className="ai-warning">You need an active assigned advisor before you can send this request.</p>}

            <label className="ai-field ai-target">
              <span>Target CGPA</span>
              <input
                type="number"
                min="0.7"
                max="5"
                step="0.01"
                value={targetCgpa}
                onChange={(event) => setTargetCgpa(event.target.value)}
                placeholder="e.g. 2.50"
                required
              />
              <small>GUC grade-point scale: 0.70–5.00; lower values represent better performance.</small>
            </label>

            <fieldset className="ai-fieldset">
              <legend>Courses you are struggling with <em>choose at least one</em></legend>
              {data.academicSnapshot.courseOptions.length ? (
                <div className="ai-course-options">
                  {data.academicSnapshot.courseOptions.map((course) => (
                    <label className="ai-course-option" key={course.code}>
                      <input
                        type="checkbox"
                        checked={selectedCourses.includes(course.code)}
                        onChange={() => toggleCourse(course.code)}
                      />
                      <span><strong>{course.code}</strong>{course.name}</span>
                    </label>
                  ))}
                </div>
              ) : <p className="ai-muted">No course list is available yet. You can enter course names below.</p>}
              <label className="ai-field ai-other-courses">
                <span>Other courses (optional; up to 20 courses total)</span>
                <input
                  type="text"
                  value={otherCourses}
                  onChange={(event) => setOtherCourses(event.target.value)}
                  placeholder="Enter course codes or names, separated by commas"
                  maxLength={500}
                />
              </label>
            </fieldset>

            <label className="ai-field">
              <span>Academic concerns</span>
              <textarea
                value={concerns}
                onChange={(event) => setConcerns(event.target.value)}
                rows={4}
                minLength={10}
                maxLength={1500}
                placeholder="Tell your advisor what is getting in the way and what kind of support would help."
                required
              />
              <small>{concerns.trim().length}/1500 characters · at least 10 characters</small>
            </label>

            <footer className="ai-form-footer">
            <span>{chosenCourses.length} course{chosenCourses.length === 1 ? "" : "s"} selected · maximum 20</span>
              <button
                type="submit"
                className="button primary"
              disabled={busy || !data.advisor || !targetCgpa || !chosenCourses.length || chosenCourses.length > 20 || concerns.trim().length < 10}
              >
                {busy ? "Sending..." : "Send to my advisor"}
              </button>
            </footer>
          </form>

          <section className="ai-panel">
            <div className="ai-panel-heading"><div><h2>Your requests</h2><p>Requests sent to your assigned advisor.</p></div></div>
            {data.requests.length ? (
              <ul className="ai-request-list">
                {data.requests.map((request) => (
                  <li key={request.id}>
                    <div><strong>Target CGPA {request.targetCgpa.toFixed(2)}</strong><span>{request.strugglingCourses.map((course) => course.name).join(", ")}</span></div>
                    <span className="ai-status">{request.status}</span>
                    <small>{dateLabel(request.submittedAt)}</small>
                  </li>
                ))}
              </ul>
            ) : <p className="ai-muted">You have not sent an academic improvement request yet.</p>}
          </section>
        </>
      )}
    </div>
  );
}
