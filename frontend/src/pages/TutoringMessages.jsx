import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CircleAlert, Eye, MessageCircle, RefreshCw, Search } from "lucide-react";

import { errorText } from "../components/GraduationPlanParts.jsx";
import { TutorStatus, formatDay } from "../components/PeerTutoringParts.jsx";
import { getMessageThread, getMessageThreads } from "../services/peerTutoringService.js";

/*
| Sprint 3 - Peer tutoring (Coordinator)
| The messages tutors and learners send each other about their sessions, so the
| Coordinator can supervise them. Read-only: the Coordinator cannot reply, and
| reading a thread does not mark it as read for the students.
*/

function sentAt(value) {
  return new Date(value).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function lastActivity(value) {
  return new Date(value).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function Thread({ sessionId }) {
  const [thread, setThread] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    setThread(null);
    setError("");
    getMessageThread(sessionId)
      .then((result) => current && setThread(result))
      .catch((err) => current && setError(errorText(err, "This conversation could not be loaded.")));
    return () => {
      current = false;
    };
  }, [sessionId]);

  if (error) {
    return (
      <p className="pt-chat-error" role="alert">
        <CircleAlert size={15} /> {error}
      </p>
    );
  }
  if (!thread) return <p className="gp-empty">Loading...</p>;

  const name = (from) => (from === "tutor" ? thread.tutor?.fullName : thread.learner?.fullName) ?? from;

  return (
    <>
      <header className="pt-course-head">
        <div>
          <strong>
            {thread.course.code} {thread.course.name ? `· ${thread.course.name}` : ""}
          </strong>
          <div className="gp-muted">
            {formatDay(thread.date)}, {thread.start}-{thread.end}
          </div>
        </div>
        <TutorStatus status={thread.status} />
      </header>
      <p className="gp-muted">
        Tutor: <strong>{thread.tutor?.fullName}</strong> ({thread.tutor?.studentId}) · Learner:{" "}
        <strong>{thread.learner?.fullName}</strong> ({thread.learner?.studentId})
        {thread.topic ? ` · Topic: ${thread.topic}` : ""}
      </p>

      <div className="pt-chat-list pt-chat-review">
        {thread.messages.map((m) => (
          <div key={m.id} className={`pt-chat-message ${m.from === "learner" ? "right" : ""}`}>
            <p>{m.body}</p>
            <small>
              {name(m.from)} ({m.from}) · {sentAt(m.sentAt)}
            </small>
          </div>
        ))}
      </div>

      <p className="gp-muted pt-chat-hint">
        <Eye size={14} /> You can read this conversation but not reply. The students are not told when you read it.
      </p>
    </>
  );
}

function TutoringMessages() {
  const [searchParams, setSearchParams] = useSearchParams();
  const selected = searchParams.get("session");

  const [threads, setThreads] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  const load = useCallback(async (q = "") => {
    setError("");
    try {
      setThreads(await getMessageThreads(q.trim()));
    } catch (err) {
      setError(errorText(err, "The conversations could not be loaded."));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="gp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Coordinator</p>
          <h1>Session messages</h1>
          <p className="page-description">Read what tutors and learners send each other about their sessions.</p>
        </div>

        <button type="button" className="button secondary" onClick={() => load(query)}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>

      {error ? (
        <div className="error-card" role="alert">
          <CircleAlert size={20} />
          <div>
            <strong>Something went wrong</strong>
            <span>{error}</span>
          </div>
          <button type="button" className="button secondary" onClick={() => load(query)}>
            Try again
          </button>
        </div>
      ) : (
        <div className="pt-review-layout">
          <section className="gp-card">
            <form
              className="pt-review-search"
              onSubmit={(event) => {
                event.preventDefault();
                load(query);
              }}
            >
              <input
                type="search"
                value={query}
                aria-label="Search conversations"
                placeholder="Student name, ID or course code"
                onChange={(e) => setQuery(e.target.value)}
              />
              <button type="submit" className="button secondary">
                <Search size={15} /> Search
              </button>
            </form>

            {!threads ? (
              <p className="gp-empty">Loading...</p>
            ) : threads.length === 0 ? (
              <p className="gp-empty">{query ? "No conversations match your search." : "No tutoring messages yet."}</p>
            ) : (
              <ul className="pt-thread-list">
                {threads.map((t) => (
                  <li key={t.sessionId}>
                    <button
                      type="button"
                      className={selected === t.sessionId ? "active" : ""}
                      aria-current={selected === t.sessionId ? "true" : undefined}
                      onClick={() => setSearchParams({ session: t.sessionId })}
                    >
                      <strong>
                        {t.course.code} · {t.tutor?.fullName} and {t.learner?.fullName}
                      </strong>
                      <span className="gp-muted">
                        <MessageCircle size={13} /> {t.messages} {t.messages === 1 ? "message" : "messages"} · last{" "}
                        {lastActivity(t.lastMessageAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="gp-card">
            {selected ? <Thread sessionId={selected} /> : <p className="gp-empty">Choose a conversation to read it.</p>}
          </section>
        </div>
      )}
    </div>
  );
}

export default TutoringMessages;
