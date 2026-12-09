import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BookOpen, CalendarDays, Check, CircleAlert, Clock, MessageCircle, Send, UserRound, X } from "lucide-react";

import ExplainedButton from "./ExplainedButton.jsx";
import TutoringChat from "./TutoringChat.jsx";
import { errorText, formatDate } from "./GraduationPlanParts.jsx";
import { Stars, TutorStatus, formatDay } from "./PeerTutoringParts.jsx";
import { useConfirm, useToast } from "./feedbackContext.js";
import { cancelSession, confirmSession, getMySessions, rateSession, respondToSession } from "../services/peerTutoringService.js";

/*
| Sprint 3 - Peer tutoring, flow steps 5, 6 and 7
| This student's sessions as a learner and as a tutor: answering requests,
| cancelling, confirming that a session took place, and rating it.
*/

const NOTE_MAX = 300;
const COMMENT_MAX = 500;
const CONFIRM_HOURS = 48;
const NO_SHOW_LIMIT = 2;
const RATING_LABELS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

function RespondForm({ session, busy, onRespond }) {
  const [note, setNote] = useState("");

  return (
    <div className="pt-inline-form">
      <label className="gp-note">
        Message to {session.with?.fullName ?? "the learner"} (optional)
        <input value={note} maxLength={NOTE_MAX} placeholder="For example: bring the practice sheet" onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="button" className="button reject" disabled={busy} onClick={() => onRespond(session, "decline", note)}>
        <X size={15} /> Decline
      </button>
      <button type="button" className="button approve" disabled={busy} onClick={() => onRespond(session, "accept", note)}>
        <Check size={15} /> Accept
      </button>
    </div>
  );
}

// Flow step 6: each side says whether the session took place
function ConfirmForm({ session, busy, onConfirm }) {
  const other = session.with?.fullName ?? "the other student";
  return (
    <div className="pt-inline-form pt-confirm">
      <span>Did this session take place?</span>
      <button type="button" className="button reject" disabled={busy} onClick={() => onConfirm(session, false)}>
        <X size={15} /> No, {other} did not come
      </button>
      <button type="button" className="button approve" disabled={busy} onClick={() => onConfirm(session, true)}>
        <Check size={15} /> Yes, it took place
      </button>
    </div>
  );
}

// Flow step 7: the learner rates a completed session
function RatingForm({ session, busy, onRate }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const low = rating > 0 && rating <= 2;

  return (
    <form
      className="gp-exit-form"
      onSubmit={(event) => {
        event.preventDefault();
        onRate(session, rating, comment);
      }}
    >
      <div className="pt-rating-row">
        <span>How was your session with {session.with?.fullName ?? "the tutor"}?</span>
        <Stars value={rating} onChange={setRating} size={22} />
        {rating > 0 && <span className="gp-muted">{RATING_LABELS[rating]}</span>}
      </div>
      <label className="gp-note">
        Comment {low ? "(required for a low rating)" : "(optional)"}
        <textarea
          value={comment}
          rows={2}
          maxLength={COMMENT_MAX}
          placeholder="For example: clear explanations, and we solved the practice sheet together"
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      <div className="gp-actions">
        <span />
        <ExplainedButton
          type="submit"
          className="button primary"
          busy={busy}
          disabledReason={!rating ? "Choose from 1 to 5 stars first." : low && !comment.trim() ? "Please say what went wrong, so the tutor can improve." : null}
          warningTitle="Not ready to send"
        >
          <Send size={15} /> Send rating
        </ExplainedButton>
      </div>
    </form>
  );
}

// What the two answers came to, or who still needs to answer
function Outcome({ session }) {
  const other = session.with?.fullName ?? "the other student";
  const tutoring = session.role === "tutor";

  if (session.status === "Accepted" && session.ended && session.myConfirmation) {
    return (
      <div className="gp-decision">
        <small>
          You answered: {session.myConfirmation === "held" ? "it took place" : `${other} did not come`}
        </small>
        <p>
          Waiting for {other} to confirm. If they do not answer within {CONFIRM_HOURS} hours of the session, your answer counts.
        </p>
      </div>
    );
  }

  if (session.status === "No-show") {
    const text =
      session.noShowBy === "me"
        ? "You were recorded as absent from this session."
        : session.noShowBy === "other"
          ? `${other} was recorded as absent from this session.`
          : "Each of you said the other did not come, so the session was recorded as missed.";
    return (
      <div className="gp-decision rejected">
        <small>Missed session</small>
        <p>{text}</p>
      </div>
    );
  }

  if (session.status === "Completed") {
    return (
      <div className="gp-decision accepted">
        <small>{tutoring ? "1.5 hours added to your tutoring record" : "Session completed"}</small>
        {session.rating ? (
          <>
            <p className="pt-rating-row">
              <Stars value={session.rating} size={16} />
              <span className="gp-muted">
                {tutoring ? `${other} rated it` : "Your rating"}: {session.rating} / 5
              </span>
            </p>
            {session.ratingComment && <p>"{session.ratingComment}"</p>}
          </>
        ) : (
          <p>{tutoring ? `${other} has not rated it yet.` : session.can.rate ? "Please rate it below." : "Not rated."}</p>
        )}
      </div>
    );
  }

  return null;
}

function SessionCard({ session, busy, chatOpen, onToggleChat, onRead, onRespond, onCancel, onConfirm, onRate }) {
  const cardRef = useRef(null);
  // Opened from a notification link: bring the card into view
  useEffect(() => {
    if (chatOpen && cardRef.current?.scrollIntoView) cardRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    // only when it is first opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const hasChat = session.can.message || session.messages.total > 0;
  const showCancel = session.can.cancel && !session.can.respond;
  const awaiting = session.status === "Accepted" && session.ended;
  const tone = awaiting
    ? "pending"
    : ["Accepted", "Completed"].includes(session.status)
      ? "approved"
      : ["Declined", "Cancelled", "No-show"].includes(session.status)
        ? "rejected"
        : "pending";
  const tutoring = session.role === "tutor";

  return (
    <article ref={cardRef} className={`gp-exit status-${tone} pt-session-card`}>
      <header className="pt-course-head">
        <div>
          <strong>
            {session.course.code} {session.course.name ? `· ${session.course.name}` : ""}
          </strong>
          <div className="gp-muted">{tutoring ? "You are tutoring" : "You are the learner"}</div>
        </div>
        <TutorStatus status={awaiting ? "Requested" : session.status} label={awaiting ? "Awaiting confirmation" : session.status} />
      </header>

      <div className="pt-session-meta">
        <span>
          <CalendarDays size={15} /> {formatDay(session.date)}
        </span>
        <span>
          <Clock size={15} /> {session.start}-{session.end}
        </span>
        <span>
          <UserRound size={15} /> {tutoring ? "Learner" : "Tutor"}: {session.with?.fullName ?? "—"}
          {session.with?.email ? ` (${session.with.email})` : ""}
        </span>
      </div>

      {session.topic && (
        <p>
          <BookOpen size={14} /> {session.topic}
        </p>
      )}

      {session.responseNote && (
        <div className={`gp-decision ${["Declined", "Cancelled"].includes(session.status) ? "rejected" : "accepted"}`}>
          <small>
            {session.status === "Cancelled"
              ? `Cancelled by ${session.cancelledByMe ? "you" : session.with?.fullName ?? "the other student"}`
              : tutoring
                ? "Your message"
                : `Message from ${session.with?.fullName ?? "the tutor"}`}
          </small>
          <p>{session.responseNote}</p>
        </div>
      )}

      <Outcome session={session} />

      {session.closedTutoring && (
        <div className="gp-decision">
          <small>Tutoring no longer required</small>
          <p>
            {session.closedTutoring.advisor || "Your advisor"} closed the {session.course.code} tutoring on{" "}
            {formatDate(session.closedTutoring.closedAt)}
            {session.closedTutoring.note ? `: ${session.closedTutoring.note}` : "."}
            {["Requested", "Accepted"].includes(session.status) && !session.ended ? " You can still attend this session." : ""}
          </p>
        </div>
      )}

      {session.can.respond && <RespondForm session={session} busy={busy} onRespond={onRespond} />}
      {session.can.confirm && <ConfirmForm session={session} busy={busy} onConfirm={onConfirm} />}
      {session.can.rate && <RatingForm session={session} busy={busy} onRate={onRate} />}

      {(hasChat || showCancel) && (
        <div className="gp-actions">
          {hasChat ? (
            <button type="button" className="button secondary" aria-expanded={chatOpen} onClick={() => onToggleChat(session.id)}>
              <MessageCircle size={15} />
              {chatOpen ? "Hide messages" : session.can.message ? `Message ${session.with?.fullName ?? ""}` : "View messages"}
              {!chatOpen && session.messages.unread > 0 && (
                <span className="pt-unread" aria-label={`${session.messages.unread} unread`}>
                  {session.messages.unread}
                </span>
              )}
            </button>
          ) : (
            <span />
          )}
          {showCancel && (
            <button type="button" className="button secondary danger" disabled={busy} onClick={() => onCancel(session)}>
              <X size={15} /> Cancel session
            </button>
          )}
        </div>
      )}

      {chatOpen && hasChat && <TutoringChat session={session} onRead={onRead} />}

      {session.status === "Requested" && !session.ended && (
        <p className="gp-muted pt-chat-hint">
          <MessageCircle size={14} /> You can message each other once {tutoring ? "you accept" : "the tutor accepts"} the session.
        </p>
      )}
    </article>
  );
}

function TutoringSessions({ refreshKey }) {
  const toast = useToast();
  const confirm = useConfirm();

  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // The session whose messages are open; a notification link opens one with ?chat=<id>
  const [searchParams] = useSearchParams();
  const [openChat, setOpenChat] = useState(() => searchParams.get("chat"));

  useEffect(() => {
    const fromLink = searchParams.get("chat");
    if (fromLink) setOpenChat(fromLink);
  }, [searchParams]);

  const toggleChat = useCallback((id) => setOpenChat((current) => (current === id ? null : id)), []);

  // Opening a thread marks its messages as read
  const markRead = useCallback((id) => {
    setSessions((list) =>
      list?.map((s) => (s.id === id && s.messages.unread ? { ...s, messages: { ...s.messages, unread: 0 } } : s))
    );
  }, []);

  const load = useCallback(async () => {
    setError("");
    try {
      setSessions(await getMySessions());
    } catch (err) {
      setError(errorText(err, "Your sessions could not be loaded."));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const groups = useMemo(() => {
    const list = sessions ?? [];
    const toAnswer = list.filter((s) => s.can.respond || s.can.confirm || s.can.rate);
    const upcoming = list
      .filter((s) => !toAnswer.includes(s) && ["Requested", "Accepted"].includes(s.status) && !s.ended)
      .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
    const shown = new Set([...toAnswer, ...upcoming].map((s) => s.id));
    const past = list.filter((s) => !shown.has(s.id));
    return { toAnswer, upcoming, past };
  }, [sessions]);

  // Runs one action, shows its message and reloads the list
  async function run(action, fallback, title) {
    setBusy(true);
    try {
      const result = await action();
      toast.success(result.message, title);
    } catch (err) {
      toast.error(errorText(err, fallback), "Could not save");
    } finally {
      await load();
      setBusy(false);
    }
  }

  async function respond(session, decision, note) {
    const accepting = decision === "accept";
    const confirmed = await confirm({
      title: accepting ? "Accept this session?" : "Decline this request?",
      message: `${session.course.code} with ${session.with?.fullName} on ${formatDay(session.date)}, ${session.start}-${session.end}.`,
      confirmLabel: accepting ? "Accept" : "Decline",
      tone: accepting ? "approve" : "danger",
    });
    if (!confirmed) return;
    await run(() => respondToSession(session.id, decision, note), "Your answer could not be saved.", accepting ? "Accepted" : "Declined");
  }

  async function cancel(session) {
    const confirmed = await confirm({
      title: "Cancel this session?",
      message: `${session.with?.fullName} will be told that the ${session.course.code} session on ${formatDay(session.date)} is cancelled.`,
      confirmLabel: "Cancel session",
      tone: "danger",
    });
    if (!confirmed) return;
    await run(() => cancelSession(session.id), "The session could not be cancelled.", "Cancelled");
  }

  async function confirmHeld(session, held) {
    const other = session.with?.fullName ?? "the other student";
    const confirmed = await confirm({
      title: held ? "Confirm the session took place?" : `Report that ${other} did not come?`,
      message: held
        ? `Your ${session.course.code} session on ${formatDay(session.date)}, ${session.start}-${session.end}.`
        : `${other} will be recorded as absent. After ${NO_SHOW_LIMIT} missed sessions the coordinator is told.`,
      confirmLabel: held ? "Yes, it took place" : "Report absence",
      tone: held ? "approve" : "danger",
    });
    if (!confirmed) return;
    await run(() => confirmSession(session.id, held), "Your answer could not be saved.", "Answer saved");
  }

  async function rate(session, rating, comment) {
    await run(() => rateSession(session.id, rating, comment), "Your rating could not be saved.", "Rating sent");
  }

  if (error) {
    return (
      <div className="error-card" role="alert">
        <CircleAlert size={20} />
        <div>
          <strong>Something went wrong</strong>
          <span>{error}</span>
        </div>
        <button type="button" className="button secondary" onClick={load}>
          Try again
        </button>
      </div>
    );
  }

  if (!sessions) return <p className="gp-empty">Loading...</p>;
  if (!sessions.length) return <p className="gp-empty">You have no tutoring sessions yet. Book one from "Find a tutor".</p>;

  const section = (title, list) =>
    list.length > 0 && (
      <section className="gp-card">
        <h2>{title}</h2>
        {list.map((session) => (
          <SessionCard
            key={session.id}
            session={session}
            busy={busy}
            chatOpen={openChat === session.id}
            onToggleChat={toggleChat}
            onRead={markRead}
            onRespond={respond}
            onCancel={cancel}
            onConfirm={confirmHeld}
            onRate={rate}
          />
        ))}
      </section>
    );

  return (
    <>
      {section("Needs your answer", groups.toAnswer)}
      {section("Upcoming", groups.upcoming)}
      {section("Past and closed", groups.past)}
    </>
  );
}

export default TutoringSessions;
