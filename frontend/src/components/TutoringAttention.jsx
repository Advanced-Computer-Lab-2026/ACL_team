import { useCallback, useEffect, useState } from "react";
import { Check, TriangleAlert, UserX } from "lucide-react";

import { errorText, formatDate } from "./GraduationPlanParts.jsx";
import { Stars, formatDay } from "./PeerTutoringParts.jsx";
import { useConfirm, useToast } from "./feedbackContext.js";
import { clearTutorFlag, getTutoringAttention } from "../services/peerTutoringService.js";

/*
| Sprint 3 - Peer tutoring, flow steps 6 and 7 (Coordinator)
| Tutors whose recent ratings are low and students who missed sessions
| repeatedly. Shown above the applications only when something needs attention.
*/

const NOTE_MAX = 500;

function LowRatedTutor({ tutor, busy, onClear }) {
  const [note, setNote] = useState("");
  const { student, record } = tutor;

  return (
    <article className="gp-exit status-rejected">
      <header className="pt-course-head">
        <div>
          <strong>{student.fullName}</strong>
          <div className="gp-muted">
            {student.studentId} · {student.email} · flagged {formatDate(tutor.flaggedAt)}
          </div>
        </div>
        <span className="gp-status rejected">
          Recent average {tutor.recentAverage} / 5
        </span>
      </header>

      <div className="pt-stats">
        <span>{record.sessions} completed sessions</span>
        <span>{record.hours} hours</span>
        <span>Overall {record.rating ?? "—"} / 5</span>
      </div>

      <ul className="pt-suggestions">
        {tutor.ratings.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{r.courseCode}</strong> <span className="gp-muted">· {formatDay(r.date)} · {r.learner}</span>
              {r.comment && <div className="gp-muted">"{r.comment}"</div>}
            </div>
            <Stars value={r.rating} size={16} />
          </li>
        ))}
      </ul>

      <div className="pt-inline-form">
        <label className="gp-note">
          Message to {student.fullName} (optional)
          <input
            value={note}
            maxLength={NOTE_MAX}
            placeholder="For example: let's meet to talk about pacing your sessions"
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <button type="button" className="button approve" disabled={busy} onClick={() => onClear(tutor, note)}>
          <Check size={15} /> Mark as followed up
        </button>
      </div>
    </article>
  );
}

function RepeatedNoShows({ entry, limit }) {
  const { student } = entry;
  return (
    <article className="gp-exit status-rejected">
      <header className="pt-course-head">
        <div>
          <strong>{student.fullName}</strong>
          <div className="gp-muted">
            {student.studentId} · {student.email}
          </div>
        </div>
        <span className="gp-status rejected">
          {entry.count} missed (limit {limit})
        </span>
      </header>
      <ul className="pt-suggestions">
        {entry.sessions.map((s) => (
          <li key={s.id}>
            <div>
              <strong>{s.courseCode}</strong> <span className="gp-muted">· {formatDay(s.date)}</span>
            </div>
            <span className="gp-muted">as the {s.role}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function TutoringAttention({ refreshKey }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getTutoringAttention());
    } catch (err) {
      toast.error(errorText(err, "Tutors needing attention could not be loaded."), "Could not load");
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  async function clear(tutor, note) {
    const confirmed = await confirm({
      title: `Mark ${tutor.student.fullName} as followed up?`,
      message: `${tutor.student.fullName} will get your message and the flag is cleared. It comes back if their ratings stay low.`,
      confirmLabel: "Mark as followed up",
      tone: "approve",
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const result = await clearTutorFlag(tutor.profileId, note);
      toast.success(result.message, "Followed up");
    } catch (err) {
      toast.error(errorText(err, "The flag could not be cleared."), "Could not save");
    } finally {
      await load();
      setBusy(false);
    }
  }

  if (!data || (!data.lowRated.length && !data.noShows.length)) return null;

  return (
    <>
      {data.lowRated.length > 0 && (
        <section className="gp-card" id="low-ratings">
          <h2>
            <TriangleAlert size={18} /> Tutors with low ratings
          </h2>
          <p className="gp-muted">
            Flagged when the average of a tutor's last {data.rules.lowRating.last} ratings is below {data.rules.lowRating.below}.
          </p>
          {data.lowRated.map((tutor) => (
            <LowRatedTutor key={tutor.profileId} tutor={tutor} busy={busy} onClear={clear} />
          ))}
        </section>
      )}

      {data.noShows.length > 0 && (
        <section className="gp-card" id="no-shows">
          <h2>
            <UserX size={18} /> Repeated no-shows
          </h2>
          <p className="gp-muted">Students recorded as absent from {data.rules.noShowLimit} or more tutoring sessions.</p>
          {data.noShows.map((entry) => (
            <RepeatedNoShows key={entry.student.id} entry={entry} limit={data.rules.noShowLimit} />
          ))}
        </section>
      )}
    </>
  );
}

export default TutoringAttention;
