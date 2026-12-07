import { useEffect, useState } from "react";
import { CalendarDays, DoorOpen } from "lucide-react";

import { CertCard } from "../components/CertCard.jsx";
import { message } from "../components/accommodationBits.jsx";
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
      <div className="dc-certs">
        {exams?.map((e) => (
          <CertCard
            key={e.id}
            to={`/exams/${e.id}`}
            typeKey="exam"
            title={e.course}
            kicker={e.kind}
            state={e.past ? "muted" : ""}
            lines={[`${e.startTime}–${e.endTime}`]}
            equalFacts
            facts={[{ icon: DoorOpen, text: e.hall ? `Hall ${e.hall}` : STATUS[e.status][0], tone: STATUS[e.status][1] }, { icon: CalendarDays, text: fmt(e.date) }]}
            label={`Open the ${e.kind} exam of ${e.course}`}
          />
        ))}
      </div>
    </div>
  );
}
