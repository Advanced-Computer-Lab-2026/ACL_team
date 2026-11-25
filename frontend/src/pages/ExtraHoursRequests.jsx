import { useEffect, useMemo, useState } from "react";
import { Eye, Search, SearchX, X } from "lucide-react";
import { Badge, DetailSection, Facts, RequestDetailPage, longDate, shortDate } from "../components/RequestDetailDialog.jsx";
import GuideLink from "../components/GuideLink.jsx";
import ExtraHoursHistory from "../components/ExtraHoursHistory.jsx";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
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

const DECISION_TONES = { pending: "warn", approved: "good", rejected: "bad", withdrawn: "muted" };

const SETTLEMENT_TONES = {
  awaitingPaymentChoice: "warn",
  choiceConfirmed: "warn",
  paid: "good",
  deferredToNextInstallment: "good",
  failed: "bad",
};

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
  // The details open as their own page at <list path>/<request id>; the list keeps its search and filters
  const { requestId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const listPath = requestId ? location.pathname.slice(0, location.pathname.lastIndexOf("/")) : location.pathname;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Requirement 87: response notes (one draft per request) and decision state
  const [notes, setNotes] = useState({});
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  // Reject is allowed only after the current term's advising deadline (the server enforces it too)
  const [deadline, setDeadline] = useState({ advisingDeadline: null, rejectionAllowed: true });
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
        // The details page looks the request up without the list's filters, so a decision never hides it
        const data = requestId ? await getExtraHoursRequestsForCoordinator("", {}) : await getExtraHoursRequestsForCoordinator(query, filters);
        if (!cancelled) {
          setRequests(data.requests || []);
          setDeadline({
            advisingDeadline: data.advisingDeadline ?? null,
            rejectionAllowed: data.rejectionAllowed ?? true,
          });
        }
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
  }, [searchParams, isCoordinator, reloadKey, requestId]); // eslint-disable-line react-hooks/exhaustive-deps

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
      tone: approving ? "approve" : "danger",
    });
    if (!confirmed) return;

    try {
      setDeciding(true);
      const result = await decideExtraHoursRequest(request._id, decision, note);
      if (approving) {
        // Approval confirms the eligibility rules (req 87): say which ones were checked
        const e = result?.eligibility;
        toast.success(
          e
            ? `Not on probation; ${request.requestedHours} of up to ${e.maxExtraHours} extra hour(s); ${e.totalHoursAfter} total hours within the limit.`
            : "The request met every eligibility rule.",
          "Eligibility checks confirmed"
        );
      } else {
        toast.success("Request rejected.");
      }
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
      <div className="student-directory-page">
        <div className="student-directory-header">
          <div>
            <h1>Extra-Hours Requests</h1>
          </div>
        </div>
        <div className="student-directory-error">This page is only available to coordinators.</div>
      </div>
    );
  }

  const hasActiveFilters = Boolean(query) || FILTER_KEYS.some((key) => filters[key]);
  const selected = requests.find((r) => r._id === requestId) || null;

  const decisionTone = (value) => DECISION_TONES[value] || "muted";
  const settlementTone = (value) => SETTLEMENT_TONES[value] || "muted";

  function handleSearch(e) {
    e.preventDefault();
    if (searchInput.trim() !== query) updateParams({ query: searchInput.trim() });
  }

  return (
    <div className="student-directory-page">
      {!requestId && (
      <>
      <div className="student-directory-header">
        <div>
          <h1>Extra-Hours Requests</h1>
          <p>All extra credit-hour requests submitted by advisors.</p>
        </div>

        <div className="student-directory-count">
          {requests.length} request{requests.length === 1 ? "" : "s"}
        </div>
      </div>

      <form className="student-directory-filters" onSubmit={handleSearch}>
        <div className="search-row">
          <div className="search-field">
            <Search size={18} />
            <input
              type="text"
              placeholder="Search by student ID (e.g. 64-12345)..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <button type="submit">Search</button>

          {hasActiveFilters && (
            <button type="button" onClick={clearFilters} className="secondary-button">
              <X size={16} /> Clear
            </button>
          )}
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
        </div>
      </form>

      {error && <div className="student-directory-error">{error}</div>}

      {loading ? (
        <div className="student-directory-loading">Loading requests...</div>
      ) : !error && requests.length === 0 ? (
        <div className="student-directory-empty" role="status">
          <SearchX size={30} aria-hidden="true" />
          <strong>{hasActiveFilters ? "No requests match these filters" : "No extra-hours requests yet"}</strong>
          {hasActiveFilters && <p>Try a different search, or clear the filters to see everything.</p>}
        </div>
      ) : (
        !error && (
          <>
            <div className="student-table-container">
              <table className="student-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Requesting advisor</th>
                    <th>Hours &amp; cost</th>
                    <th>Decision</th>
                    <th>Settlement</th>
                    <th>Submitted</th>
                    <th>
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {paged.rows.map((r) => (
                    <tr key={r._id}>
                      <td>
                        <div className="student-cell">
                          <span className="student-avatar">{(r.student?.fullName || "?").slice(0, 1)}</span>
                          <div>
                            <div className="student-name">{r.student?.fullName || "—"}</div>
                            <div className="student-email">{r.student?.studentId}</div>
                          </div>
                        </div>
                      </td>

                      <td>{r.advisor?.fullName || <span className="student-muted">—</span>}</td>

                      <td>
                        <div>{r.requestedHours} hour{r.requestedHours === 1 ? "" : "s"}</div>
                        <small>EGP {r.totalCost}</small>
                      </td>

                      <td>
                        <Badge tone={decisionTone(r.decision)}>{labelFor(DECISIONS, r.decision)}</Badge>
                      </td>

                      <td>
                        <div>{labelFor(SETTLEMENT_OPTIONS, r.settlementOption, "Not chosen")}</div>
                        <small>{labelFor(SETTLEMENT_STATUSES, r.settlementStatus)}</small>
                      </td>

                      <td>{shortDate(r.createdAt)}</td>

                      <td>
                        <button
                          type="button"
                          className="icon-action"
                          title="View details"
                          aria-label="View details"
                          onClick={() => {
                            setDecisionError("");
                            navigate(`${listPath}/${r._id}${location.search}`);
                          }}
                        >
                          <Eye size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pager paged={paged} noun="requests" />
          </>
        )
      )}

      </>
      )}

      {/* The details page */}
      {requestId && (
        error ? (
          <div className="student-directory-error">{error}</div>
        ) : !selected ? (
          <div className="student-directory-loading">{loading ? "Loading the request..." : "This request could not be found."}</div>
        ) : (
        <RequestDetailPage
          title="Extra-hours request"
          badge={<Badge tone={decisionTone(selected.decision)}>{labelFor(DECISIONS, selected.decision)}</Badge>}
        >
          <div className="rq-grid">
            <DetailSection title="Student and advisor">
              <Facts
                items={[
                  ["Student", selected.student?.fullName],
                  ["Student ID", selected.student?.studentId],
                  ["Requesting advisor", selected.advisor?.fullName],
                  ["Submitted", longDate(selected.createdAt)],
                ]}
              />
            </DetailSection>

            <DetailSection title="Request and payment">
              <Facts
                items={[
                  ["Requested hours", selected.requestedHours],
                  ["Total cost", `EGP ${selected.totalCost}`],
                  ["Settlement option", labelFor(SETTLEMENT_OPTIONS, selected.settlementOption, "Not chosen")],
                  [
                    "Settlement status",
                    <Badge key="s" tone={settlementTone(selected.settlementStatus)}>
                      {labelFor(SETTLEMENT_STATUSES, selected.settlementStatus)}
                    </Badge>,
                  ],
                ]}
              />
            </DetailSection>
          </div>

          <DetailSection title="Requested courses and itemized cost" wide>
            <div className="rq-table-wrap">
              <table className="rq-table">
                <thead>
                  <tr>
                    <th>Course</th>
                    <th>Type</th>
                    <th className="num">Hours</th>
                    <th className="num">Price / hour</th>
                    <th className="num">Subtotal (EGP)</th>
                  </tr>
                </thead>
                <tbody>
                  {(selected.items || []).map((i) => (
                    <tr key={i.courseCode}>
                      <td>
                        <strong>{i.courseCode}</strong>
                        <small>{i.courseName}</small>
                      </td>
                      <td>
                        <Badge tone={i.repeated ? "warn" : "muted"}>{i.repeated ? "Repeated" : "New"}</Badge>
                      </td>
                      <td className="num">{i.hours}</td>
                      <td className="num">{i.pricePerHour}</td>
                      <td className="num">{i.subtotal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DetailSection>

          {/* The checks are one link: the guide it opens shows each result and what it means */}
          <DetailSection
            title="Eligibility checks"
            wide
          >
              <GuideLink label="View the checks" title="Eligibility checks">
                <ul>
                  <li>
                    <strong>Probation: {selected.eligibility?.probation ? "Yes" : "No"}.</strong> A student on probation has a
                    reduced allowance and cannot be given extra hours.
                  </li>
                  <li>
                    <strong>Graduating within a year: {selected.eligibility?.graduatingWithinOneYear ? "Yes" : "No"}.</strong>{" "}
                    Yes when the coordinator accepted the student's graduation plan. Those students may take more extra hours.
                  </li>
                  <li>
                    <strong>Standard allowance: {selected.eligibility?.standardAllowance ?? "—"}.</strong> The credit hours the
                    student may take without extra hours this semester.
                  </li>
                  <li>
                    <strong>Max extra hours: {selected.eligibility?.maxExtraHours ?? "—"}.</strong> The most extra hours this
                    student may be given.
                  </li>
                  <li>
                    <strong>Total hours after approval: {selected.eligibility?.totalHoursAfter ?? "—"}.</strong> The hours already
                    in the schedule plus the hours requested. It has to stay within the standard allowance plus the maximum extra
                    hours.
                  </li>
                </ul>
              </GuideLink>
          </DetailSection>

          <DetailSection title="Status and decision history" wide>
            <ExtraHoursHistory request={selected} />
          </DetailSection>

          {/* Requirement 87: decision form, only while the request is pending */}
          {selected.decision === "pending" && (
            <DetailSection title="Your decision" wide>
              <div className="rq-decision">
                <label htmlFor={`decision-note-${selected._id}`}>Response note (required)</label>
                <textarea
                  id={`decision-note-${selected._id}`}
                  rows={3}
                  maxLength={1000}
                  placeholder="Explain your decision to the advisor"
                  value={notes[selected._id] || ""}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [selected._id]: e.target.value }))}
                />

                {decisionError && <div className="assign-feedback error">{decisionError}</div>}

                <div className="rq-actions">
                  <button type="button" className="button approve" disabled={deciding} onClick={() => handleDecision(selected, "approved")}>
                    Approve
                  </button>
                  <button
                    type="button"
                    className="button reject"
                    disabled={deciding || !deadline.rejectionAllowed}
                    title={deadline.rejectionAllowed ? undefined : "Available after the advising deadline"}
                    onClick={() => handleDecision(selected, "rejected")}
                  >
                    Reject
                  </button>
                </div>

                {!deadline.rejectionAllowed && (
                  <p className="rq-hint">
                    Reject becomes available after the advising deadline
                    {deadline.advisingDeadline ? ` (${longDate(deadline.advisingDeadline)})` : ""}. Until then, approve the
                    request or ask the advisor to edit or withdraw it.
                  </p>
                )}
              </div>
            </DetailSection>
          )}
        </RequestDetailPage>
        )
      )}
    </div>
  );
}

export default ExtraHoursRequests;
