import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, DoorOpen, Plus } from "lucide-react";

import { CertCard } from "../components/CertCard.jsx";
import { message } from "../components/accommodationBits.jsx";
import { getExams } from "../services/examService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/* The Coordinator's exams: each card opens the placement screen. */
const fmt = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default function ExamManage() {
  const [exams, setExams] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { getExams().then(setExams).catch((err) => setError(message(err, "The exams could not be loaded."))); }, []);

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">COORDINATOR · EXAMS</p>
          <h1>Exams</h1>
          <p className="page-description">Create an exam, wait for students to choose their entry gate, then place them in halls. Students who need step-free access are only placed in halls they can reach.</p>
        </div>
        <Link to="/exams/manage/new" className="button primary"><Plus size={16} aria-hidden="true" /> New exam</Link>
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}
      {!exams && !error && <p className="cp-note">Loading...</p>}
      {exams?.length === 0 && <p className="cp-note">No exam has been created yet.</p>}
      <div className="dc-certs">
        {exams?.map((e) => (
          <CertCard
            key={e.id}
            to={`/exams/manage/${e.id}`}
            typeKey="exam"
            title={e.course}
            kicker={e.kind}
            lines={[`${e.startTime}–${e.endTime}`]}
            equalFacts
            facts={[{ icon: DoorOpen, text: `${e.placed}/${e.seats} placed`, tone: e.seats && e.placed === e.seats ? "ok" : "wait" }, { icon: CalendarDays, text: fmt(e.date) }]}
            label={`Open the ${e.kind} exam of ${e.course}`}
          />
        ))}
      </div>
    </div>
  );
}
