import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { message } from "../components/accommodationBits.jsx";
import { useToast } from "../components/feedbackContext.js";
import { createExam, getExamCourses } from "../services/examService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/* Creating an exam. Only students with an approved medical arrangement on the exam day are placed and told to choose a gate. */
export default function ExamNew() {
  const navigate = useNavigate();
  const toast = useToast();
  const [courses, setCourses] = useState(null);
  const [form, setForm] = useState({ course: "", kind: "Final", date: "", startTime: "10:00", endTime: "12:00" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => { getExamCourses().then(setCourses).catch((err) => setError(message(err, "The courses could not be loaded."))); }, []);
  const course = courses?.find((c) => c.id === form.course);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const made = await createExam(form);
      toast.success(`Exam created. ${made.seats} students with an approved arrangement were told to choose a gate.`);
      navigate(`/exams/manage/${made.id}`, { replace: true });
    } catch (err) {
      setError(message(err, "The exam could not be created."));
      setBusy(false);
    }
  }

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">COORDINATOR · EXAMS</p>
          <h1>New exam</h1>
          <p className="page-description">Only students whose medical arrangement is approved for the exam date are placed by the system. They are told to choose their entry gate.</p>
        </div>
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}
      <form onSubmit={submit} className="af-form">
        <header className="af-head"><b>Exam details</b></header>
        <div className="af-body">
          <fieldset className="af-block">
            <legend><i>1</i> Course</legend>
            <label className="af-field">
              <span>Course</span>
              <select value={form.course} onChange={set("course")}>
                <option value="">Choose…</option>
                {courses?.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name} ({c.students} students)</option>)}
              </select>
            </label>
            <div className="af-grid three" role="radiogroup" aria-label="Kind of exam">
              {["Midterm", "Final", "Quiz"].map((k) => (
                <button key={k} type="button" role="radio" aria-checked={form.kind === k} className={`af-tile${form.kind === k ? " on" : ""}`} onClick={() => setForm((f) => ({ ...f, kind: k }))}><b>{k}</b></button>
              ))}
            </div>
          </fieldset>
          <fieldset className="af-block">
            <legend><i>2</i> When</legend>
            <label className="af-field"><span>Date</span><input type="date" value={form.date} min={new Date().toISOString().slice(0, 10)} onChange={set("date")} /></label>
            <div className="af-dates">
              <label className="af-field"><span>Starts</span><input type="time" value={form.startTime} onChange={set("startTime")} /></label>
              <label className="af-field"><span>Ends</span><input type="time" value={form.endTime} onChange={set("endTime")} /></label>
            </div>
          </fieldset>
        </div>
        <footer className="af-foot">
          <Link to="/exams/manage" className="button secondary">Cancel</Link>
          <button type="submit" className="button primary" disabled={!form.course || !form.date || busy}>{busy ? "Creating..." : course ? `Create for ${course.students} students` : "Create exam"}</button>
        </footer>
      </form>
    </div>
  );
}
