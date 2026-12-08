import { useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";

import { ListRow, message } from "../components/accommodationBits.jsx";
import { getMyExams } from "../services/examService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/* A student's exams: choose the gate to enter by, then see the hall and the walk to it. */
const STATUS = { "gate-needed": ["Choose gate", "wait"], "gate-chosen": ["Gate set", "wait"], placed: ["Hall set", "ok"] };
const fmt = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default function StudentExams() {
  const [exams, setExams] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { getMyExams().then(setExams).catch((err) => setError(message(err, "Your exams could not be loaded."))); }, []);

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · EXAMS</p>
          <h1>My exams</h1>
          <p className="page-description">Choose the gate you will enter the university by. The Coordinator then places you in the nearest suitable hall, and you will see the walk to it here.</p>
        </div>
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}
      {!exams && !error && <p className="cp-note">Loading...</p>}
      {exams?.length === 0 && <p className="cp-note">You have no exams yet.</p>}
      <ul className="ar-list">
        {exams?.map((e) => (
          <ListRow key={e.id} to={`/exams/${e.id}`} icon={ClipboardCheck} title={`${e.course} ${e.kind.toLowerCase()} exam`} sub={`${fmt(e.date)} · ${e.startTime}–${e.endTime}`} state={e.hall ? `Hall ${e.hall}` : STATUS[e.status][0]} tone={e.hall ? "ok" : STATUS[e.status][1]} label={`Open the ${e.kind} exam of ${e.course}`} />
        ))}
      </ul>
    </div>
  );
}
