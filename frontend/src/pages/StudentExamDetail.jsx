import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Pause, Play, RotateCcw } from "lucide-react";

import CampusMap, { usePlayback } from "../components/CampusMap.jsx";
import { message } from "../components/accommodationBits.jsx";
import { useToast } from "../components/feedbackContext.js";
import { chooseExamGate, getMyExam } from "../services/examService.js";
import { getCampus } from "../services/campusService.js";
import "../styles/campus-map.css";
import "../styles/course-projects.css";
import "../styles/documents.css";

/* One exam for the student: click a gate on the map, and once placed, see the hall and the walk from the gate. */
export default function StudentExamDetail() {
  const { id } = useParams();
  const toast = useToast();
  const [exam, setExam] = useState(null);
  const [campus, setCampus] = useState(null);
  const [gate, setGate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getMyExam(id).then((e) => { setExam(e); setGate(e.gate ?? ""); }).catch((err) => setError(message(err, "This exam could not be loaded.")));
    getCampus().then(setCampus).catch(() => {});
  }, [id]);

  const route = exam?.route?.ok ? exam.route : null;
  const mode = exam?.stepFree ? "stepfree" : "walk";
  const playback = usePlayback(route?.seconds, `${exam?.gate}-${exam?.hall}`);

  if (error && !exam) return <div className="cp-page"><p className="error-message" role="alert">{error}</p></div>;
  if (!exam || !campus) return <div className="cp-page"><p className="cp-note">Loading...</p></div>;
  const gateName = (code) => campus.gates.find((g) => g.code === code)?.name ?? `Gate ${code}`;

  async function save() {
    setBusy(true);
    try {
      setExam(await chooseExamGate(id, gate));
      setError("");
      toast.success(`Gate ${gate} saved.`);
    } catch (err) {
      setError(message(err, "The gate could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · EXAM</p>
          <h1>{exam.course} {exam.kind.toLowerCase()} exam</h1>
          <p className="page-description">{new Date(exam.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · {exam.startTime}–{exam.endTime}{exam.courseName ? ` · ${exam.courseName}` : ""}</p>
        </div>
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}

      <div className="cm-layout">
        <section className="cm-panel">
          <p className="dc-help">{exam.locked ? (exam.hall ? "You have been placed. The route from your gate is shown." : "This exam has started.") : "Click the gate you will enter by. Only gates open to students can be chosen."}</p>
          <CampusMap campus={campus} from={gate ? `gate:${gate}` : ""} to={exam.hall ? `room:${exam.hall}` : ""} route={route} mode={mode} progress={route ? playback.progress : 0} studentGatesOnly onPick={(ref) => !exam.locked && ref.startsWith("gate:") && setGate(ref.slice(5))} />
        </section>

        <aside className="cm-side">
          <dl className="dc-facts">
            <div><dt>Entry gate</dt><dd>{gate ? gateName(gate) : "Not chosen"}</dd></div>
            <div><dt>Hall</dt><dd>{exam.hall ? exam.hall : "Not placed yet"}</dd></div>
            {exam.stepFree && <div><dt>Access</dt><dd>Step-free hall</dd></div>}
          </dl>
          {!exam.locked && (
            <button type="button" className="button primary" disabled={!gate || gate === exam.gate || busy} onClick={save}>{busy ? "Saving..." : exam.gate ? "Change gate" : "Confirm gate"}</button>
          )}
          {exam.hall && route && (
            <>
              <p className="cm-note">{route.minutes} min walk from {gateName(exam.gate)} to hall {exam.hall} ({route.meters} m){exam.reason ? ` · ${exam.reason}` : ""}.</p>
              <ol className="cm-steps">{route.steps.map((st, i) => <li key={i}>{st.text}</li>)}</ol>
              <div className="cm-player">
                <button type="button" className="button secondary" onClick={() => (playback.progress >= 1 ? playback.replay() : playback.setPlaying(!playback.playing))} aria-label={playback.playing ? "Pause" : "Play"}>
                  {playback.playing ? <Pause size={16} /> : playback.progress >= 1 ? <RotateCcw size={16} /> : <Play size={16} />}
                </button>
                <input type="range" min="0" max="100" value={Math.round(playback.progress * 100)} onChange={(e) => { playback.setPlaying(false); playback.setProgress(e.target.value / 100); }} aria-label="Position along the route" />
              </div>
            </>
          )}
          {exam.gate && !exam.hall && <p className="dc-help">Your gate is saved. The Coordinator will place you soon and you will be notified.</p>}
        </aside>
      </div>
    </div>
  );
}
