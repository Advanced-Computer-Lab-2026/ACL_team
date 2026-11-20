import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, CircleAlert, RefreshCw, Search, X } from "lucide-react";

import { ExitExamCard } from "../components/ExitExamParts.jsx";
import { errorText } from "../components/GraduationPlanParts.jsx";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { decideExitExamRequest, getExitExamRequests } from "../services/exitExamService.js";
import "../styles/graduation-plans.css";
import Pager, { usePaged } from "../components/Pager.jsx";

/*
| Member 7 - Requirement 109
| The Coordinator approves or rejects exit-exam requests with a response note.
| Approval lets the course be represented by an exit exam in the graduation plan;
| rejection means the Advisor must place it in a valid term.
*/

const STATUS_FILTERS = ["All", "Pending", "Approved", "Rejected"];
const NOTE_MAX = 1000;

function DecisionForm({ request, busy, onDecide }) {
  const [note, setNote] = useState("");

  return (
    <div className="gp-exit-form">
      <label className="gp-note">
        Response note
        <textarea
          value={note}
          rows={3}
          maxLength={NOTE_MAX}
          placeholder="Explain your decision"
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="gp-actions">
        <span />
        <button type="button" className="button secondary danger" disabled={busy} onClick={() => onDecide(request, "reject", note)}>
          <X size={15} /> Reject
        </button>
        <button type="button" className="button primary" disabled={busy} onClick={() => onDecide(request, "approve", note)}>
          <Check size={15} /> Approve
        </button>
      </div>
    </div>
  );
}

function ExitExamRequests() {
  const toast = useToast();
  const confirm = useConfirm();

  const [requests, setRequests] = useState([]);
  const [statusFilter, setStatusFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRequests(await getExitExamRequests());
    } catch (err) {
      setError(errorText(err, "Exit-exam requests could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const result = { All: requests.length };
    for (const r of requests) result[r.status] = (result[r.status] ?? 0) + 1;
    return result;
  }, [requests]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== "All" && r.status !== statusFilter) return false;
      if (!q) return true;
      return [r.student?.studentId, r.student?.fullName, r.advisor?.fullName, r.advisor?.email, r.course.code].some((v) =>
        String(v ?? "").toLowerCase().includes(q)
      );
    });
  }, [requests, statusFilter, search]);

  // A page at a time; a new filter or search starts again at page 1
  const paged = usePaged(shown, 10, shown);

  async function decide(request, decision, note) {
    if (!note.trim()) {
      toast.error("Please write a response note first.", "Note required");
      return;
    }

    const approving = decision === "approve";
    const confirmed = await confirm({
      title: approving ? "Approve this exit exam?" : "Reject this exit exam?",
      message: approving
        ? `${request.course.code} can then be represented by an exit exam in ${request.student?.fullName}'s graduation plan.`
        : `The advisor will have to place ${request.course.code} in a valid term before submitting the plan.`,
      confirmLabel: approving ? "Approve" : "Reject",
      tone: approving ? undefined : "danger",
    });

    if (!confirmed) return;

    setBusy(true);
    try {
      const result = await decideExitExamRequest(request.id, decision, note);
      toast.success(result.message, approving ? "Approved" : "Rejected");
    } catch (err) {
      toast.error(errorText(err, "The decision could not be saved."), "Could not save");
    } finally {
      await load();
      setBusy(false);
    }
  }

  return (
    <div className="gp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Coordinator</p>
          <h1>Exit-exam requests</h1>
          <p className="page-description">
            Requests from advisors for students whose single remaining failed course cannot be repeated before
            graduation.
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

      <section className="gp-card">
        <div className="search-field">
          <Search size={18} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student ID or name, advisor, or course code..."
            aria-label="Search exit-exam requests"
          />
        </div>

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
      </section>

      {paged.rows.map((request) => (
        <ExitExamCard key={request.id} request={request} showStudent>
          {request.status === "Pending" && <DecisionForm request={request} busy={busy} onDecide={decide} />}
        </ExitExamCard>
      ))}

      <Pager paged={paged} noun="requests" />

      {!loading && shown.length === 0 && (
        <p className="gp-empty">
          {requests.length === 0 ? "No exit-exam requests have been sent yet." : "No requests match your search or filter."}
        </p>
      )}
    </div>
  );
}

export default ExitExamRequests;
