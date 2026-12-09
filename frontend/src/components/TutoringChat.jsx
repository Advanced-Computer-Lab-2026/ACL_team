import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, Send } from "lucide-react";

import { errorText, formatDate } from "./GraduationPlanParts.jsx";
import { getSessionMessages, sendSessionMessage } from "../services/peerTutoringService.js";
import { getStoredUser } from "../utils/session.js";

/*
| Sprint 3 - Peer tutoring, flow step 5
| Messages between the tutor and the learner of one accepted session, for example
| to agree on a room or share what to prepare. The thread checks for new
| messages every few seconds while it is open.
*/

const MESSAGE_MAX = 1000;
const REFRESH_MS = 8000;

function sentAt(value) {
  return new Date(value).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function TutoringChat({ session, onRead }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef(null);
  const other = session.with?.fullName ?? "the other student";
  // The login is shared by every tab of the browser: if another tab logs in as someone else,
  // this thread would be loaded as that person, so it stops instead
  const ownerRef = useRef(getStoredUser()?._id);
  const [switched, setSwitched] = useState(false);
  const stillMe = useCallback(() => {
    const same = getStoredUser()?._id === ownerRef.current;
    if (!same) setSwitched(true);
    return same;
  }, []);

  const load = useCallback(async () => {
    if (!stillMe()) return;
    try {
      const result = await getSessionMessages(session.id);
      setData(result);
      setError("");
      onRead?.(session.id);
    } catch (err) {
      setError(errorText(err, "The messages could not be loaded."));
    }
  }, [session.id, onRead, stillMe]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  // Keep the newest message in view
  const count = data?.messages.length ?? 0;
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [count]);

  async function send(event) {
    event?.preventDefault();
    const body = text.trim();
    if (!body || sending || !stillMe()) return;
    setSending(true);
    try {
      const message = await sendSessionMessage(session.id, body);
      setData((current) => ({ ...current, messages: [...(current?.messages ?? []), message] }));
      setText("");
      setError("");
    } catch (err) {
      setError(errorText(err, "Your message could not be sent."));
    } finally {
      setSending(false);
    }
  }

  if (switched) {
    return (
      <div className="pt-chat">
        <p className="pt-chat-error" role="alert">
          <CircleAlert size={15} /> You logged in to another account in another tab of this browser. Reload the page to continue
          as that account. To test as two students at once, use a private window for the second one.
        </p>
      </div>
    );
  }

  if (!data && !error) return <p className="gp-muted pt-chat">Loading messages...</p>;

  const messages = data?.messages ?? [];
  const lastMine = [...messages].reverse().find((m) => m.mine);

  return (
    <div className="pt-chat">
      <div className="pt-chat-list" ref={listRef} aria-live="polite">
        {messages.length === 0 ? (
          <p className="gp-muted">No messages yet. Say hello, or agree on where to meet.</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`pt-chat-message${m.mine ? " mine" : ""}`}>
              <p>{m.body}</p>
              <small>
                {m.mine ? "You" : other} · {sentAt(m.sentAt)}
                {m.id === lastMine?.id && m.readAt ? " · Seen" : ""}
              </small>
            </div>
          ))
        )}
      </div>

      {error && (
        <p className="pt-chat-error" role="alert">
          <CircleAlert size={15} /> {error}
        </p>
      )}

      <p className="gp-muted pt-chat-note">The coordinator can read these messages to keep tutoring safe and respectful.</p>

      {data?.canMessage ? (
        <form className="pt-chat-form" onSubmit={send}>
          <textarea
            value={text}
            rows={2}
            maxLength={MESSAGE_MAX}
            aria-label={`Message to ${other}`}
            placeholder={`Message ${other}. Press Enter to send, Shift+Enter for a new line.`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) send(e);
            }}
          />
          <button type="submit" className="button primary" disabled={sending || !text.trim()}>
            <Send size={15} /> {sending ? "Sending..." : "Send"}
          </button>
        </form>
      ) : (
        data && (
          <p className="gp-muted">
            {["Cancelled", "Declined"].includes(session.status)
              ? `This session was ${session.status.toLowerCase()}, so messages are closed.`
              : `Messages for this session closed on ${formatDate(data.closesAt)}.`}{" "}
            You can still read them.
          </p>
        )
      )}
    </div>
  );
}

export default TutoringChat;
