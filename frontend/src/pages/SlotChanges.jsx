import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarClock, CircleAlert, Clock3, Lock, MapPin, RefreshCw, Send, Undo2 } from "lucide-react";

import { useConfirm, useToast } from "../components/feedbackContext.js";
import {
  getMySlotChangeRequests,
  getSlotChangeOptions,
  requestSlotChange,
  withdrawSlotChangeRequest,
} from "../services/slotChangeService.js";
import { slotNumberTitle } from "../utils/slotLabel.js";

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
        <strong>{slotNumberTitle(slot.type, slot.groupNumber)}</strong>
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
            placeholder="For example: tutorial 2, or any slot on Sunday"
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

const STATUS_FILTERS = ["All", "Pending", "Approved", "Rejected", "Withdrawn"];

const slotText = (slot) => `${slot.type === "Lecture" ? `Lecture group ${slot.groupNumber}` : `${slot.type} ${slot.groupNumber}`} · ${slot.day} ${slot.startTime}–${slot.endTime} · ${slot.room}`;

const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" })
    : "—";

// Requirement 41: one of my requests, its status, and the response
function RequestCard({ request, busy, onWithdraw }) {
  return (
    <article className={`sc-request status-${request.status.toLowerCase()}`}>
      <header>
        <div>
          <span className="sc-code">{request.course?.code}</span>
          <h3>{request.course?.name}</h3>
        </div>

        <span className={`sc-status ${request.status.toLowerCase()}`}>{request.status}</span>
      </header>

      <p className="sc-current">
        <small>Current {request.slotType.toLowerCase()}</small>
        {request.currentSlot ? slotText(request.currentSlot) : "This slot is no longer in your schedule"}
      </p>

      {request.note && (
        <p className="sc-note">
          <small>Your note</small>
          {request.note}
        </p>
      )}

      {request.response && (
        <div className="sc-response">
          <small>
            {request.status === "Approved" ? "Approved" : "Rejected"}
            {request.response.answeredBy ? ` by ${request.response.answeredBy.fullName}` : ""}
            {request.response.answeredAt ? ` on ${formatDateTime(request.response.answeredAt)}` : ""}
          </small>

          {request.response.replacementSlot && (
            <p className="sc-replacement">
              <ArrowRight size={16} /> New slot: {slotText(request.response.replacementSlot)}
            </p>
          )}

          {request.response.note && <p>{request.response.note}</p>}
        </div>
      )}

      <footer>
        <span>
          Sent {formatDateTime(request.submittedAt)}
          {request.withdrawnAt ? ` · withdrawn ${formatDateTime(request.withdrawnAt)}` : ""}
        </span>

        {request.status === "Pending" && (
          <button type="button" className="button secondary" disabled={busy} onClick={() => onWithdraw(request)}>
            <Undo2 size={15} /> Withdraw
          </button>
        )}
      </footer>
    </article>
  );
}

// Requirement 40: an advising student asks for a change to one assigned slot.
// The student cannot change the slot directly; an advisor or coordinator decides.
function SlotChanges() {
  const toast = useToast();
  const confirm = useConfirm();

  const [tab, setTab] = useState("request");
  const [requests, setRequests] = useState([]);
  const [statusFilter, setStatusFilter] = useState("All");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openSlot, setOpenSlot] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [options, mine] = await Promise.all([getSlotChangeOptions(), getMySlotChangeRequests()]);

      setData(options);
      setRequests(mine);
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

  // Requirement 42: withdraw a pending request, after asking
  async function withdraw(request) {
    const confirmed = await confirm({
      title: "Withdraw this request?",
      message: `Your request to change ${request.course?.code} ${request.slotType.toLowerCase()} will be cancelled. You can send a new one later.`,
      confirmLabel: "Withdraw request",
      tone: "danger",
    });

    if (!confirmed) return;

    setSending(true);

    try {
      const result = await withdrawSlotChangeRequest(request.id);

      toast.success(result.message, "Request withdrawn");
      await load();
    } catch (err) {
      toast.error(err.response?.data?.message || "The request could not be withdrawn.", "Could not withdraw");
      await load();
    } finally {
      setSending(false);
    }
  }

  const counts = useMemo(() => {
    const result = { All: requests.length };

    for (const request of requests) result[request.status] = (result[request.status] ?? 0) + 1;

    return result;
  }, [requests]);

  const shownRequests = statusFilter === "All" ? requests : requests.filter((r) => r.status === statusFilter);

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
          <h1>Slot changes</h1>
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
        <div className="template-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "request"} className={tab === "request" ? "active" : ""} onClick={() => setTab("request")}>
            Request a change
          </button>
          <button type="button" role="tab" aria-selected={tab === "mine"} className={tab === "mine" ? "active" : ""} onClick={() => setTab("mine")}>
            My requests <span>{requests.length}</span>
          </button>
        </div>
      )}

      {data && tab === "mine" && (
        <>
          <div className="acad-switch" role="tablist" aria-label="Filter by status">
            {STATUS_FILTERS.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={statusFilter === name}
                className={statusFilter === name ? "active" : ""}
                onClick={() => setStatusFilter(name)}
              >
                {name} <span>{counts[name] ?? 0}</span>
              </button>
            ))}
          </div>

          <div className="sc-requests">
            {shownRequests.map((request) => (
              <RequestCard key={request.id} request={request} busy={sending} onWithdraw={withdraw} />
            ))}
          </div>

          {shownRequests.length === 0 && (
            <p className="sc-empty">
              {requests.length === 0 ? "You have not asked for any slot change yet." : `No ${statusFilter.toLowerCase()} requests.`}
            </p>
          )}
        </>
      )}

      {data && tab === "request" && (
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
