import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, CircleAlert, Clock3, Lock, MapPin, RefreshCw, Send } from "lucide-react";

import { useToast } from "../components/feedbackContext.js";
import { getSlotChangeOptions, requestSlotChange } from "../services/slotChangeService.js";

const NOTE_MAX = 500;

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Cairo" })
    : "—";

function SlotCard({ slot, open, canRequest, busy, onOpen, onClose, onSend }) {
  const [note, setNote] = useState("");

  async function submit(event) {
    event.preventDefault();

    if (await onSend(slot, note)) setNote("");
  }

  return (
    <article className={`sc-slot${slot.pendingRequest ? " pending" : ""}`}>
      <header>
        <span className="sc-type">{slot.type}</span>
        <strong>Group {slot.groupNumber}</strong>
      </header>

      <dl>
        <div>
          <dt><CalendarClock size={15} /> When</dt>
          <dd>
            {slot.day}, {slot.startTime}–{slot.endTime}
          </dd>
        </div>
        <div>
          <dt><MapPin size={15} /> Room</dt>
          <dd>{slot.room}</dd>
        </div>
      </dl>

      {slot.pendingRequest ? (
        <p className="sc-pending">
          <Clock3 size={16} /> Request sent on {formatDate(slot.pendingRequest.submittedAt)}. Waiting for your advisor.
        </p>
      ) : open ? (
        <form onSubmit={submit}>
          <label htmlFor={`note-${slot.slotId}`}>What would you prefer? (optional)</label>
          <textarea
            id={`note-${slot.slotId}`}
            value={note}
            maxLength={NOTE_MAX}
            rows={3}
            placeholder="For example: tutorial group 2, or any slot on Sunday"
            onChange={(e) => setNote(e.target.value)}
          />

          <div className="sc-form-foot">
            <small>
              {note.length}/{NOTE_MAX}
            </small>

            <div>
              <button type="button" className="button secondary" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                <Send size={15} /> {busy ? "Sending..." : "Send request"}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <button type="button" className="button secondary sc-ask" disabled={!canRequest} onClick={onOpen}>
          Request a change
        </button>
      )}
    </article>
  );
}

// Requirement 40: an advising student asks for a change to one assigned slot.
// The student cannot change the slot directly; an advisor or coordinator decides.
function SlotChanges() {
  const toast = useToast();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openSlot, setOpenSlot] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      setData(await getSlotChangeOptions());
    } catch (err) {
      setError(err.response?.data?.message || "Your schedule could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function send(slot, note) {
    setSending(true);

    try {
      const result = await requestSlotChange(slot.slotId, note);

      toast.success(result.message, "Request sent");
      setOpenSlot("");
      await load();

      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || "The request could not be sent.", "Could not send");

      return false;
    } finally {
      setSending(false);
    }
  }

  // One section per course, so a course's lecture, tutorial and lab sit together
  const courses = useMemo(() => {
    const groups = new Map();

    for (const slot of data?.slots ?? []) {
      const key = slot.course?.code ?? "Other";

      if (!groups.has(key)) groups.set(key, { course: slot.course, slots: [] });

      groups.get(key).slots.push(slot);
    }

    const order = { Lecture: 0, Tutorial: 1, Lab: 2 };

    return [...groups.values()].map((g) => ({ ...g, slots: g.slots.sort((a, b) => order[a.type] - order[b.type]) }));
  }, [data]);

  return (
    <div className="sc-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Advising student{data?.term ? ` · ${data.term.label}` : ""}</p>
          <h1>Request a slot change</h1>
          <p className="page-description">
            Choose the lecture, tutorial or lab you want changed. Your advisor decides and picks the new slot.
          </p>
        </div>

        <button type="button" className="button secondary" onClick={load} disabled={loading}>
          <RefreshCw size={16} className={loading ? "spin" : ""} /> Refresh
        </button>
      </div>

      {error && (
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
      )}

      {data && (
        <>
          {data.eligible ? (
            <div className="sc-banner open">
              <Clock3 size={20} />
              <p>
                Requests are open until <strong>{formatDate(data.term?.advisingDeadline)}</strong>, or until your
                schedule is processed.
              </p>
            </div>
          ) : (
            <div className="sc-banner closed" role="status">
              <Lock size={20} />
              <div>
                <strong>Slot changes are closed</strong>
                <p>{data.reason}</p>
              </div>
            </div>
          )}

          {courses.map(({ course, slots }) => (
            <section key={course?.code ?? "other"} className="sc-course">
              <header>
                <span className="sc-code">{course?.code}</span>
                <h2>{course?.name}</h2>
              </header>

              <div className="sc-slots">
                {slots.map((slot) => (
                  <SlotCard
                    key={slot.slotId}
                    slot={slot}
                    open={openSlot === slot.slotId}
                    canRequest={data.eligible}
                    busy={sending}
                    onOpen={() => setOpenSlot(slot.slotId)}
                    onClose={() => setOpenSlot("")}
                    onSend={send}
                  />
                ))}
              </div>
            </section>
          ))}

          {courses.length === 0 && <p className="sc-empty">There are no assigned slots to show yet.</p>}
        </>
      )}

      {!data && loading && <p className="sc-empty">Loading your schedule...</p>}
    </div>
  );
}

export default SlotChanges;
