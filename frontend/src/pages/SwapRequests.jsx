import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  CalendarClock,
  ChevronDown,
  CircleAlert,
  Clock3,
  Lock,
  RefreshCw,
  Send,
  Undo2,
} from "lucide-react";

import ExplainedButton from "../components/ExplainedButton.jsx";
import Timetable from "../components/Timetable";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import {
  completeSwapRequest,
  getCompletableSwapRequests,
  getMySwapRequests,
  getSwapOverview,
  submitSwapRequest,
  withdrawSwapRequest,
} from "../services/swapRequestService.js";
import "../styles/swap-requests.css";

/*
| Member 7 - Whole-schedule swaps for normal students
|   Req 35  New request: current group is filled in from the processed schedule
|           (read-only); the student picks one or more eligible groups
|   Req 36  Open swaps: requests the student can complete (requester is anonymous)
|   Req 37  Complete one: both groups and all slots are exchanged at once
|   Req 38  My requests: submitted / completed requests and their statuses
|   Req 39  Withdraw my open request
*/

const STATUS_FILTERS = ["All", "Open", "Completed", "Withdrawn", "Expired"];

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Africa/Cairo",
      })
    : "—";

const errorText = (err, fallback) => err?.response?.data?.message || fallback;

// Not errors: the student simply has nothing to swap yet (no processed schedule, or no term in progress)
const UNAVAILABLE_CODES = ["NO_SCHEDULE", "NO_CURRENT_TERM"];
const isUnavailable = (err) => UNAVAILABLE_CODES.includes(err?.response?.data?.code);

// A group with a button that opens its full weekly schedule
function GroupSchedule({ title, subtitle, schedule, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const classCount = schedule?.meetings?.length ?? 0;

  return (
    <section className={`sw-group${open ? " is-open" : ""}`}>
      <div className="sw-group-head">
        {children}
        <button
          type="button"
          className="sw-group-toggle"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span>
            <strong>{title}</strong>
            <span className="sw-muted">
              {subtitle ? `${subtitle} · ` : ""}
              {classCount} {classCount === 1 ? "class" : "classes"} per week
              {schedule?.daysOff?.length ? ` · Days off: ${schedule.daysOff.join(", ")}` : ""}
            </span>
          </span>
          <ChevronDown size={18} className={open ? "sw-chevron is-open" : "sw-chevron"} aria-hidden="true" />
        </button>
      </div>

      {open && schedule && (
        <div className="sw-group-body">
          <Timetable meetings={schedule.meetings} days={schedule.days} daysOff={schedule.daysOff} />
        </div>
      )}
    </section>
  );
}

function Banner({ open, children, title }) {
  return (
    <div className={`sw-banner ${open ? "open" : "closed"}`} role="status">
      {open ? <Clock3 size={20} /> : <Lock size={20} />}
      <div>
        {title && <strong>{title}</strong>}
        <p>{children}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ Req 35: new request */

function NewRequestTab({ overview, busy, onSubmit }) {
  const toast = useToast();
  const [selected, setSelected] = useState([]);

  function toggle(templateId) {
    // Ticking a group while requests are closed explains why instead of doing nothing
    if (!overview.canSubmit) {
      toast.warning(overview.reason, "You can't choose groups right now");
      return;
    }

    setSelected((current) =>
      current.includes(templateId) ? current.filter((id) => id !== templateId) : [...current, templateId]
    );
  }

  async function submit(event) {
    event.preventDefault();
    if (await onSubmit(selected)) setSelected([]);
  }

  const { term, currentGroup, courseCodes, currentSchedule, eligibleGroups, activeRequest, canSubmit, reason } = overview;

  // Why Submit can't be used yet (shown in a popup when it is clicked)
  const submitBlockedReason = !canSubmit
    ? reason
    : selected.length === 0
      ? "Choose at least one group you would like to move to first."
      : null;

  return (
    <form className="sw-stack" onSubmit={submit}>
      {canSubmit ? (
        <Banner open>
          Swap requests are open until <strong>{formatDate(term.swapDeadline)}</strong>. You can have one open request
          at a time.
        </Banner>
      ) : (
        <Banner open={false} title="You can't submit a new request right now">
          {reason}
        </Banner>
      )}

      <div className="sw-card">
        <h2>Your current group</h2>
        <p className="sw-muted">Filled in from your processed schedule. You can't edit it.</p>

        <dl className="sw-facts">
          <div>
            <dt>Current group</dt>
            <dd>{currentGroup.label}</dd>
          </div>
          <div>
            <dt>Major · Semester</dt>
            <dd>
              {currentGroup.major} · Semester {currentGroup.semester}
            </dd>
          </div>
          <div>
            <dt>Registered courses</dt>
            <dd>{courseCodes.join(", ")}</dd>
          </div>
        </dl>

        <GroupSchedule title="Your current weekly schedule" schedule={currentSchedule} defaultOpen />
      </div>

      {activeRequest && (
        <div className="sw-card">
          <h2>Your open request</h2>
          <p>
            Sent {formatDate(activeRequest.submittedAt)} · Wants to move to{" "}
            <strong>{activeRequest.desiredGroups.map((group) => group.label).join(", ")}</strong>. You can withdraw it
            from the <em>My requests</em> tab.
          </p>
        </div>
      )}

      <div className="sw-card">
        <h2>Choose the groups you would like to move to</h2>
        <p className="sw-muted">
          Only groups in this term with exactly the same registered courses are listed. Pick one or more.
        </p>

        {eligibleGroups.length === 0 ? (
          <p className="sw-empty">There are no eligible destination groups.</p>
        ) : (
          <div className="sw-list">
            {eligibleGroups.map((group) => (
              <GroupSchedule
                key={group.templateId}
                title={group.label}
                subtitle={`${group.major} · Semester ${group.semester}`}
                schedule={group}
              >
                <label className="sw-check">
                  <input
                    type="checkbox"
                    checked={selected.includes(group.templateId)}
                    disabled={busy}
                    aria-disabled={!canSubmit || undefined}
                    className={canSubmit ? undefined : "is-disabled"}
                    onChange={() => toggle(group.templateId)}
                    aria-label={`Choose ${group.label}`}
                  />
                </label>
              </GroupSchedule>
            ))}
          </div>
        )}

        <div className="sw-actions">
          <span className="sw-muted">
            {selected.length} {selected.length === 1 ? "group" : "groups"} selected
          </span>
          <ExplainedButton
            type="submit"
            className="button primary"
            busy={busy}
            disabledReason={submitBlockedReason}
            warningTitle="You can't submit a swap request yet"
          >
            <Send size={15} /> {busy ? "Sending..." : "Submit swap request"}
          </ExplainedButton>
        </div>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------ Reqs 36, 37: open swaps */

function OpenSwapsTab({ data, busy, onComplete }) {
  if (!data) return <p className="sw-empty">Loading open swap requests...</p>;

  return (
    <div className="sw-stack">
      {data.term.deadlinePassed ? (
        <Banner open={false} title="Swaps are closed">
          The swap deadline ({formatDate(data.term.swapDeadline)}) has passed.
        </Banner>
      ) : (
        <Banner open>
          These students asked to move into your group (<strong>{data.myGroup.label}</strong>) and have exactly your
          courses. Completing one moves you into their group, and them into yours.
        </Banner>
      )}

      {data.requests.length === 0 ? (
        <p className="sw-empty">There are no open swap requests you can complete right now.</p>
      ) : (
        data.requests.map((request) => (
          <article key={request.id} className="sw-card sw-request status-open">
            <header>
              <div>
                <span className="sw-pill">Anonymous student</span>
                <h3>
                  {request.requesterGroup.label} <ArrowLeftRight size={16} /> {data.myGroup.label}
                </h3>
              </div>
              <span className="sw-status open">Open</span>
            </header>

            <p className="sw-muted">
              Asked on {formatDate(request.submittedAt)} · Desired groups:{" "}
              {request.desiredGroups.map((group) => group.label).join(", ")}
            </p>

            <GroupSchedule
              title={`You would move into ${request.requesterGroup.label}`}
              subtitle={`${request.requesterGroup.major} · Semester ${request.requesterGroup.semester}`}
              schedule={request.requesterSchedule}
            />

            <footer>
              <span />
              <ExplainedButton
                className="button primary"
                busy={busy}
                disabledReason={
                  data.term.deadlinePassed
                    ? `The swap deadline (${formatDate(data.term.swapDeadline)}) has passed, so swaps can no longer be completed.`
                    : null
                }
                warningTitle="You can't complete this swap"
                onClick={() => onComplete(request)}
              >
                <ArrowLeftRight size={15} /> Complete swap
              </ExplainedButton>
            </footer>
          </article>
        ))
      )}
    </div>
  );
}

/* ------------------------------------------------------------ Reqs 38, 39: my requests */

function statusNote(request) {
  if (request.role === "completer") {
    return `You completed this swap on ${formatDate(request.completedAt)} and moved into ${request.currentGroup?.label}.`;
  }

  switch (request.status) {
    case "Completed":
      return `Completed on ${formatDate(request.completedAt)}. You moved into ${request.destinationGroup?.label}.`;
    case "Withdrawn":
      return request.withdrawnReason === "completedAnotherSwap"
        ? `Withdrawn automatically on ${formatDate(request.withdrawnAt)} because you completed another student's swap.`
        : `Withdrawn on ${formatDate(request.withdrawnAt)}.`;
    case "Expired":
      return `Expired on ${formatDate(request.expiredAt)}: no one completed it before the swap deadline.`;
    default:
      return "Waiting for a student in one of your desired groups to complete it.";
  }
}

function MyRequestsTab({ requests, busy, onWithdraw }) {
  const [filter, setFilter] = useState("All");

  const counts = useMemo(() => {
    const result = { All: requests.length };
    for (const request of requests) result[request.status] = (result[request.status] ?? 0) + 1;
    return result;
  }, [requests]);

  const shown = filter === "All" ? requests : requests.filter((request) => request.status === filter);

  return (
    <div className="sw-stack">
      <div className="acad-switch" role="tablist" aria-label="Filter by status">
        {STATUS_FILTERS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={filter === name}
            className={filter === name ? "active" : ""}
            onClick={() => setFilter(name)}
          >
            {name} <span>{counts[name] ?? 0}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 && (
        <p className="sw-empty">
          {requests.length === 0 ? "You have not made or completed any swap request yet." : `No ${filter.toLowerCase()} requests.`}
        </p>
      )}

      {shown.map((request) => (
        <article key={request.id} className={`sw-card sw-request status-${request.status.toLowerCase()}`}>
          <header>
            <div>
              <span className="sw-pill">
                {request.role === "completer" ? "Swap you completed" : "Your request"} · {request.term}
              </span>
              <h3>
                {request.role === "completer"
                  ? `You moved into ${request.currentGroup?.label}`
                  : `${request.currentGroup?.label} → ${request.desiredGroups.map((group) => group.label).join(" or ")}`}
              </h3>
            </div>
            <span className={`sw-status ${request.status.toLowerCase()}`}>{request.status}</span>
          </header>

          <p className="sw-muted">{statusNote(request)}</p>

          {request.role === "requester" && (
            <div className="sw-list">
              <GroupSchedule
                title={`Current group when requested: ${request.currentGroup?.label}`}
                schedule={request.currentGroup}
              />
              {request.desiredGroups.map((group) => (
                <GroupSchedule key={group.templateId} title={`Desired: ${group.label}`} schedule={group} />
              ))}
            </div>
          )}

          <footer>
            <span>
              <CalendarClock size={14} /> Sent {formatDate(request.submittedAt)}
              {request.courseCodes.length ? ` · ${request.courseCodes.join(", ")}` : ""}
            </span>

            {request.canWithdraw && (
              <button type="button" className="button secondary" disabled={busy} onClick={() => onWithdraw(request)}>
                <Undo2 size={15} /> Withdraw
              </button>
            )}
          </footer>
        </article>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ page */

function SwapRequests() {
  const toast = useToast();
  const confirm = useConfirm();

  const [tab, setTab] = useState("new");
  const [overview, setOverview] = useState(null);
  const [openSwaps, setOpenSwaps] = useState(null);
  const [mine, setMine] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setUnavailable("");

    try {
      const [nextOverview, nextOpen, nextMine] = await Promise.all([
        getSwapOverview(),
        getCompletableSwapRequests(),
        getMySwapRequests(),
      ]);

      setOverview(nextOverview);
      setOpenSwaps(nextOpen);
      setMine(nextMine);
    } catch (err) {
      setOverview(null);
      setOpenSwaps(null);

      if (isUnavailable(err)) {
        // No schedule to swap yet: explain it calmly and still show any past requests
        const message = errorText(err, "Swaps are not available for you right now.");
        setUnavailable(
          err.response.data.code === "NO_SCHEDULE"
            ? `${message} Once the coordinator assigns you to a standard schedule group, you can ask to swap with another group here.`
            : message
        );
        setMine(await getMySwapRequests().catch(() => []));
      } else {
        setError(errorText(err, "Your swap information could not be loaded."));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function submit(templateIds) {
    const labels = overview.eligibleGroups
      .filter((group) => templateIds.includes(group.templateId))
      .map((group) => group.label)
      .join(", ");

    const confirmed = await confirm({
      title: "Submit this swap request?",
      message: `You are asking to move from ${overview.currentGroup.label} to ${labels}. Any student in one of those groups with the same courses can complete it.`,
      confirmLabel: "Submit request",
    });

    if (!confirmed) return false;

    setBusy(true);

    try {
      const result = await submitSwapRequest(templateIds);
      toast.success(result.message, "Request submitted");
      await load();
      setTab("mine");
      return true;
    } catch (err) {
      toast.error(errorText(err, "The swap request could not be submitted."), "Could not submit");
      await load();
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function complete(request) {
    const confirmed = await confirm({
      title: "Complete this swap?",
      message: `You will move from ${openSwaps.myGroup.label} into ${request.requesterGroup.label}, with all of its lectures, tutorials and labs. Your courses stay the same. This can't be undone.`,
      confirmLabel: "Complete swap",
      tone: "danger",
    });

    if (!confirmed) return;

    setBusy(true);

    try {
      const result = await completeSwapRequest(request.id);
      toast.success(result.message, "Swap completed");
    } catch (err) {
      toast.error(errorText(err, "The swap could not be completed."), "Could not complete");
    } finally {
      await load();
      setBusy(false);
    }
  }

  async function withdraw(request) {
    const confirmed = await confirm({
      title: "Withdraw this swap request?",
      message: "No one will be able to complete it any more. You can submit a new request before the deadline.",
      confirmLabel: "Withdraw request",
      tone: "danger",
    });

    if (!confirmed) return;

    setBusy(true);

    try {
      const result = await withdrawSwapRequest(request.id);
      toast.success(result.message, "Request withdrawn");
    } catch (err) {
      toast.error(errorText(err, "The request could not be withdrawn."), "Could not withdraw");
    } finally {
      await load();
      setBusy(false);
    }
  }

  const tabs = [
    { id: "new", label: "New request" },
    { id: "open", label: "Open swaps", count: openSwaps?.requests.length ?? 0 },
    { id: "mine", label: "My requests", count: mine.length },
  ];

  return (
    <div className="sw-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Normal student{overview?.term ? ` · ${overview.term.label}` : ""}</p>
          <h1>Swap requests</h1>
          <p className="page-description">
            Swap your whole schedule with a student in another group that has exactly the same courses.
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

      {overview && (
        <>
          <div className="template-tabs" role="tablist">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={tab === item.id ? "active" : ""}
                onClick={() => setTab(item.id)}
              >
                {item.label} {item.count !== undefined && <span>{item.count}</span>}
              </button>
            ))}
          </div>

          {tab === "new" && <NewRequestTab overview={overview} busy={busy} onSubmit={submit} />}
          {tab === "open" && <OpenSwapsTab data={openSwaps} busy={busy} onComplete={complete} />}
          {tab === "mine" && <MyRequestsTab requests={mine} busy={busy} onWithdraw={withdraw} />}
        </>
      )}

      {unavailable && !loading && (
        <>
          <Banner open={false} title="Swaps aren't available for you yet">
            {unavailable}
          </Banner>
          {mine.length > 0 && <MyRequestsTab requests={mine} busy={busy} onWithdraw={withdraw} />}
        </>
      )}

      {!overview && loading && <p className="sw-empty">Loading your swap information...</p>}
    </div>
  );
}

export default SwapRequests;
