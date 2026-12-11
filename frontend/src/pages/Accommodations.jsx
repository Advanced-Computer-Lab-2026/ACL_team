import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Accessibility, ArrowUpDown, FileText, Footprints, Plus, Route } from "lucide-react";

import { ArrangementCard, message } from "../components/accommodationBits.jsx";
import { getMyAccommodations } from "../services/accommodationService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

// What a student can ask for (the same three needs as the request form)
const NEEDS = [
  { icon: Route, title: "Step-free routes", text: "Ways between classes that avoid stairs" },
  { icon: ArrowUpDown, title: "A building with a lift", text: "Rooms you can reach without climbing" },
  { icon: Footprints, title: "Short walks", text: "Enough time and little distance between classes" },
];

/* A student's special arrangements (accessibility feature, step 2): the list, with a way to ask for new ones. */
export default function Accommodations() {
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getMyAccommodations().then(setRequests).catch((err) => setError(message(err, "Your requests could not be loaded.")));
  }, []);

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · SPECIAL ARRANGEMENTS</p>
          <h1>Special arrangements</h1>
          <p className="page-description">If a medical reason makes stairs, long walks or tight breaks hard for you, ask for arrangements. Your advisor and the Coordinator will take them into account when planning your classes.</p>
        </div>
      </div>

      {error && <p className="error-message" role="alert">{error}</p>}
      {!requests && !error && <p className="cp-note">Loading...</p>}

      {/* No requests yet: explain what can be asked for, with the button in the middle */}
      {requests?.length === 0 && (
        <section className="ar-empty" aria-labelledby="ar-empty-title">
          <span className="ar-empty-icon" aria-hidden="true"><Accessibility size={30} /></span>
          <h2 id="ar-empty-title">No requests yet</h2>
          <p className="ar-empty-text">You can ask for any of these, for the whole term or, in an emergency, for the dates on your medical excuse.</p>
          <ul className="ar-empty-needs">
            {NEEDS.map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <Icon size={18} aria-hidden="true" />
                <strong>{title}</strong>
                <span>{text}</span>
              </li>
            ))}
          </ul>
          <p className="ar-empty-note">
            <FileText size={15} aria-hidden="true" /> You will need a stamped medical excuse (PDF, JPG or PNG, up to 3 MB).
          </p>
          <Link to="/accommodations/new" className="button primary"><Plus size={16} aria-hidden="true" /> New request</Link>
        </section>
      )}

      {requests?.length > 0 && (
        <>
          <div className="ar-toolbar">
            <Link to="/accommodations/new" className="button primary"><Plus size={16} aria-hidden="true" /> New request</Link>
          </div>
          <ul className="ar-list">
            {requests.map((r) => <ArrangementCard key={r.id} r={r} to={`/accommodations/${r.id}`} />)}
          </ul>
        </>
      )}
    </div>
  );
}
