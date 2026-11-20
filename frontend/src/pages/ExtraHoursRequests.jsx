import { Fragment, useEffect, useMemo, useState } from "react";
import ExtraHoursHistory from "../components/ExtraHoursHistory.jsx";
import { useSearchParams } from "react-router-dom";
import {
  getExtraHoursRequestsForCoordinator,
  decideExtraHoursRequest,
  getAdvisors,
} from "../services/advisingService";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import Pager, { usePaged } from "../components/Pager.jsx";

/*
 * Requirements 84, 85, 86, 87
 * Coordinator: view, search and filter all extra-hours requests,
 * then approve or reject a pending request with a response note.
 */

const FILTER_KEYS = ["advisorId", "decision", "settlementOption", "settlementStatus"];

const DECISIONS = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "withdrawn", label: "Withdrawn" },
];

const SETTLEMENT_OPTIONS = [
  { value: "payNow", label: "Pay now" },
  { value: "nextInstallment", label: "Next installment" },
  { value: "none", label: "Not chosen yet" },
];

// Status names come from requirement 95
const SETTLEMENT_STATUSES = [
  { value: "notAvailable", label: "Not applicable yet" },
  { value: "awaitingPaymentChoice", label: "Awaiting Payment Choice" },
  { value: "choiceConfirmed", label: "Choice confirmed" },
  { value: "paid", label: "Paid" },
  { value: "deferredToNextInstallment", label: "Deferred to Next Installment" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "refunded", label: "Refunded" },
];

function labelFor(list, value, fallback = "—") {
  return list.find((x) => x.value === value)?.label || value || fallback;
}

function errorMessage(err, fallback) {
  return err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
}

function ExtraHoursRequests() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const isCoordinator = user?.role === "coordinator";
  const [searchParams, setSearchParams] = useSearchParams();

  const query = searchParams.get("query") || "";
  const filters = useMemo(
    () => Object.fromEntries(FILTER_KEYS.map((key) => [key, searchParams.get(key) || ""])),
    [searchParams]
  );

  const [searchInput, setSearchInput] = useState(query);
  const [requests, setRequests] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [expandedId, setExpandedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Requirement 87: response notes (one draft per request) and decision state
  const [notes, setNotes] = useState({});
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  // A page at a time; a new search or filter starts again at page 1
  const paged = usePaged(requests, 10, requests);

  function updateParams(changes) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true }
    );
  }

  // Advisors for the "Requesting advisor" filter
  useEffect(() => {
    if (!isCoordinator) return;
    getAdvisors()
      .then((data) => setAdvisors(data.advisors || []))
      .catch(() => setAdvisors([]));
  }, [isCoordinator]);

  // Search waits until the user stops typing
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput.trim() !== query) updateParams({ query: searchInput.trim() });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load whenever the search, filters or a decision change
  useEffect(() => {
    if (!isCoordinator) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError("");
        const data = await getExtraHoursRequestsForCoordinator(query, filters);
        if (!cancelled) setRequests(data.requests || []);
      } catch (err) {
        if (!cancelled) {
          setRequests([]);
          setError(errorMessage(err, "Failed to load extra-hours requests. Please try again."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [searchParams, isCoordinator, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleFilterChange(e) {
    updateParams({ [e.target.name]: e.target.value });
  }

  function clearFilters() {
    setSearchInput("");
    setSearchParams({}, { replace: true });
  }

  // Requirement 87: approve or reject with a response note
  async function handleDecision(request, decision) {
    const note = (notes[request._id] || "").trim();
    setDecisionError("");

    if (!note) {
      setDecisionError("Please write a response note before deciding.");
      return;
    }

    const studentName = request.student?.fullName || "this student";
    const approving = decision === "approved";

    const confirmed = await confirm({
      title: approving ? "Approve this request?" : "Reject this request?",
      message: approving
        ? `${request.requestedHours} extra hour(s) (EGP ${request.totalCost}) for ${studentName} will be approved and offered to the student to settle. The hours are not active until the student settles.`
        : `The extra-hours request for ${studentName} will be rejected.`,
      confirmLabel: approving ? "Approve request" : "Reject request",
      tone: approving ? undefined : "danger",
    });
    if (!confirmed) return;

    try {
      setDeciding(true);
      await decideExtraHoursRequest(request._id, decision, note);
      toast.success(approving ? "Request approved." : "Request rejected.");
      setNotes((prev) => {
        const next = { ...prev };
        delete next[request._id];
        return next;
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setDecisionError(errorMessage(err, "Could not save the decision."));
    } finally {
      setDeciding(false);
    }
  }

  if (!isCoordinator) {
    return (
      <div className="page-container">
        <div className="page-header">
          <h1>Extra-Hours Requests</h1>
        </div>
        <p className="error-message">This page is only available to coordinators.</p>
      </div>
    );
  }

  const hasActiveFilters = Boolean(query) || FILTER_KEYS.some((key) => filters[key]);

  return (
    <div className="page-container">
      <div className="page-header">
        <h1>Extra-Hours Requests</h1>
        <p>All extra credit-hour requests submitted by advisors.</p>
      </div>

      <div className="filters-section">
        <div className="search-box">
          <input
            type="text"
            placeholder="Search by student ID (e.g. 64-12345)..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>

        <div className="filter-grid">
          <select name="advisorId" value={filters.advisorId} onChange={handleFilterChange}>
            <option value="">All Requesting Advisors</option>
            {advisors.map((a) => (
              <option key={a._id} value={a._id}>
                {a.fullName}
              </option>
            ))}
          </select>

          <select name="decision" value={filters.decision} onChange={handleFilterChange}>
            <option value="">All Decisions</option>
            {DECISIONS.map((d) => (
              <option key={d.value} value={d.value}>{d.label}</option>
            ))}
          </select>

          <select name="settlementOption" value={filters.settlementOption} onChange={handleFilterChange}>
            <option value="">All Settlement Options</option>
            {SETTLEMENT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          <select name="settlementStatus" value={filters.settlementStatus} onChange={handleFilterChange}>
            <option value="">All Settlement Statuses</option>
            {SETTLEMENT_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>

          <button
            type="button"
            className="secondary-button"
            onClick={clearFilters}
            disabled={!hasActiveFilters}
          >
            Clear filters
          </button>
        </div>
      </div>

      {error ? (
        <p className="error-message">{error}</p>
      ) : (
        <div className="student-list-table">
          {!loading && (
            <p>
              Showing {requests.length} request{requests.length === 1 ? "" : "s"}
            </p>
          )}
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Requesting Advisor</th>
                <th>Hours</th>
                <th>Total Cost (EGP)</th>
                <th>Decision</th>
                <th>Settlement option</th>
                <th>Settlement status</th>
                <th>Submitted</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="9" style={{ textAlign: "center" }}>Loading requests...</td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan="9" style={{ textAlign: "center" }}>
                    {hasActiveFilters
                      ? "No requests match your search or filters."
                      : "No extra-hours requests yet."}
                  </td>
                </tr>
              ) : (
                paged.rows.map((r) => (
                  <Fragment key={r._id}>
                    <tr>
                      <td>
                        {r.student?.fullName || "—"}
                        <br />
                        <small>{r.student?.studentId}</small>
                      </td>
                      <td>{r.advisor?.fullName || "—"}</td>
                      <td>{r.requestedHours}</td>
                      <td>{r.totalCost}</td>
                      <td>{labelFor(DECISIONS, r.decision)}</td>
                      <td>{labelFor(SETTLEMENT_OPTIONS, r.settlementOption, "Not chosen")}</td>
                      <td>{labelFor(SETTLEMENT_STATUSES, r.settlementStatus)}</td>
                      <td>{new Date(r.createdAt).toLocaleString()}</td>
                      <td>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => {
                            setDecisionError("");
                            setExpandedId(expandedId === r._id ? null : r._id);
                          }}
                        >
                          {expandedId === r._id ? "Hide" : "Details"}
                        </button>
                      </td>
                    </tr>

                    {expandedId === r._id && (
                      <tr>
                        <td colSpan="9">
                          <strong>Requested courses and itemized cost</strong>
                          <table>
                            <thead>
                              <tr>
                                <th>Course</th>
                                <th>Type</th>
                                <th>Hours</th>
                                <th>Price / hour</th>
                                <th>Subtotal (EGP)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {r.items.map((i) => (
                                <tr key={i.courseCode}>
                                  <td>{i.courseCode} – {i.courseName}</td>
                                  <td>{i.repeated ? "Repeated" : "New"}</td>
                                  <td>{i.hours}</td>
                                  <td>{i.pricePerHour}</td>
                                  <td>{i.subtotal}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>

                          <p style={{ marginTop: "12px" }}>
                            <strong>Eligibility checks:</strong>{" "}
                            probation: {r.eligibility?.probation ? "yes" : "no"} ·{" "}
                            graduating within one year: {r.eligibility?.graduatingWithinOneYear ? "yes" : "no"} ·{" "}
                            standard allowance: {r.eligibility?.standardAllowance ?? "—"} ·{" "}
                            max extra hours: {r.eligibility?.maxExtraHours ?? "—"} ·{" "}
                            total hours after approval: {r.eligibility?.totalHoursAfter ?? "—"}
                          </p>
                          <strong style={{ display: "block", marginTop: "12px" }}>Status and decision history</strong>
                          <ExtraHoursHistory request={r} />

                          {/* Requirement 87: decision form, only while the request is pending */}
                          {r.decision === "pending" && (
                            <div className="lookup-form" style={{ marginTop: "16px" }}>
                              <label htmlFor={`decision-note-${r._id}`}>Response note (required)</label>
                              <textarea
                                id={`decision-note-${r._id}`}
                                rows={3}
                                maxLength={1000}
                                value={notes[r._id] || ""}
                                onChange={(e) =>
                                  setNotes((prev) => ({ ...prev, [r._id]: e.target.value }))
                                }
                              />

                              {decisionError && (
                                <div className="assign-feedback error" style={{ marginTop: "8px" }}>
                                  {decisionError}
                                </div>
                              )}

                              <div className="lookup-row" style={{ marginTop: "12px" }}>
                                <button
                                  type="button"
                                  className="button primary"
                                  disabled={deciding}
                                  onClick={() => handleDecision(r, "approved")}
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  className="button secondary"
                                  disabled={deciding}
                                  onClick={() => handleDecision(r, "rejected")}
                                >
                                  Reject
                                </button>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <Pager paged={paged} noun="requests" />
    </div>
  );
}

export default ExtraHoursRequests;
