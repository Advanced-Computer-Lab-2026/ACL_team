import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Banknote,
  ChevronDown,
  CircleCheck,
  Clock3,
  Search,
  SlidersHorizontal,
  TriangleAlert,
} from "lucide-react";

import { listFinancialRecords } from "../services/extraHoursFinancialRecordService.js";
import {
  applyFilterChange,
  createRequestGate,
  dateRangeError,
  filtersAreActive,
  filtersFromSearchParams,
  financialRecordDetailsPath,
  hiddenFilterCount,
  initialFilterState,
  paramsFromFilters,
  resultMessage,
  shownCountLabel,
  submitSearch,
  summaryCaption,
} from "../utils/financialRecordFilters.js";

const SETTLEMENT_LABELS = {
  wallet: "Wallet",
  gateway: "Payment gateway",
  deferred: "Next installment",
};

const STATUS_LABELS = {
  paid: "Paid",
  deferred: "Deferred",
  failed: "Failed",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

const REFERENCE_LABELS = {
  transaction: "Transaction",
  deferredCharge: "Deferred charge",
};

function formatEgp(amount) {
  const formatted = Number(amount).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${formatted} EGP`;
}

function formatDate(iso) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

function ExtraHoursFinancialRecords() {
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedKey = searchParams.toString();
  const applied = useMemo(
    () => filtersFromSearchParams(searchParams),
    [appliedKey]
  );
  const [filters, setFilters] = useState(applied);
  const [showMore, setShowMore] = useState(() => hiddenFilterCount(applied) > 0);
  const [rangeError, setRangeError] = useState("");
  const [phase, setPhase] = useState("loading");
  const [records, setRecords] = useState([]);
  const [error, setError] = useState("");
  const filtersRef = useRef(filters);
  const recordsRef = useRef([]);
  const gate = useRef(null);

  if (!gate.current) {
    gate.current = createRequestGate();
  }

  // The list request follows the URL. Typing in the search box updates
  // filters.searchInput only, so it does not start a second request.
  useEffect(() => {
    const problem = dateRangeError(applied.from, applied.to);

    if (problem) {
      recordsRef.current = [];
      setRecords([]);
      setRangeError(`${problem} The list has not been updated.`);
      setPhase("ready");
      return undefined;
    }

    const id = gate.current.start();
    const keepPrevious = recordsRef.current.length > 0;
    setPhase(keepPrevious ? "refreshing" : "loading");
    setError("");
    setRangeError("");

    listFinancialRecords(paramsFromFilters(applied))
      .then((data) => {
        if (!gate.current.isCurrent(id)) {
          return;
        }

        const nextRecords = data.records ?? [];
        recordsRef.current = nextRecords;
        setRecords(nextRecords);
        setPhase("ready");
      })
      .catch((requestError) => {
        if (!gate.current.isCurrent(id)) {
          return;
        }

        recordsRef.current = [];
        setRecords([]);
        setError(
          requestError.response?.data?.error?.message ||
            "Extra-hours financial records could not be loaded."
        );
        setPhase("error");
      });

    return () => {
      gate.current.invalidate();
    };
  }, [applied]);

  function publish(nextFilters) {
    filtersRef.current = nextFilters;
    setFilters(nextFilters);
    const problem = dateRangeError(nextFilters.from, nextFilters.to);
    setRangeError(problem ? `${problem} The list has not been updated.` : "");

    if (problem) {
      return;
    }

    const next = new URLSearchParams(paramsFromFilters(nextFilters));
    const current = new URLSearchParams(paramsFromFilters(applied));

    if (next.toString() === current.toString()) {
      return;
    }

    setSearchParams(next, { replace: true });
  }

  function handleSearch(event) {
    event.preventDefault();
    publish(submitSearch(filtersRef.current));
  }

  function handleFilterChange(patch) {
    publish(applyFilterChange(filtersRef.current, patch));
  }

  function handleClear() {
    setShowMore(false);
    publish(initialFilterState());
  }

  const counts = records.reduce((acc, record) => {
    acc[record.status] = (acc[record.status] || 0) + 1;
    return acc;
  }, {});
  const paidTotal = records
    .filter((record) => record.status === "paid")
    .reduce((sum, record) => sum + Number(record.amount || 0), 0);
  const deferredTotal = records
    .filter((record) => record.status === "deferred")
    .reduce((sum, record) => sum + Number(record.amount || 0), 0);
  const problems =
    (counts.failed || 0) + (counts.cancelled || 0) + (counts.refunded || 0);
  const showRecords = phase === "ready" || phase === "refreshing";
  const message = resultMessage(phase, records.length, applied);
  const moreCount = hiddenFilterCount(filters);
  const busy = phase === "loading" || phase === "refreshing";

  return (
    <div className="fin-page">
      <div className="page-heading wallet-heading">
        <div>
          <p className="eyebrow">COORDINATOR / ADMINISTRATOR</p>
          <h1>Extra-hours financial records</h1>
          <p className="page-description">
            Payments and deferred charges for extra hours. Rows marked Demo
            are sample records and are not real payments.
          </p>
        </div>
      </div>

      {showRecords && records.length > 0 && (
        <div className={`fin-summary${phase === "refreshing" ? " fin-results-pending" : ""}`}>
          <p className="fin-summary-caption">{summaryCaption(phase, applied)}</p>
          <div className="fin-tile">
            <span className="fin-tile-icon tone-green"><Banknote size={20} /></span>
            <div>
              <small>Paid</small>
              <strong>{formatEgp(paidTotal)}</strong>
              <em>{counts.paid || 0} payments</em>
            </div>
          </div>

          <div className="fin-tile">
            <span className="fin-tile-icon tone-orange"><Clock3 size={20} /></span>
            <div>
              <small>Deferred</small>
              <strong>{formatEgp(deferredTotal)}</strong>
              <em>{counts.deferred || 0} charges</em>
            </div>
          </div>

          <div className="fin-tile">
            <span className="fin-tile-icon tone-red"><TriangleAlert size={20} /></span>
            <div>
              <small>Failed, cancelled or refunded</small>
              <strong>{problems}</strong>
              <em>need a look</em>
            </div>
          </div>

          <div className="fin-tile">
            <span className="fin-tile-icon tone-blue"><CircleCheck size={20} /></span>
            <div>
              <small>{shownCountLabel(phase, applied)}</small>
              <strong>{records.length}</strong>
              <em>
                {phase === "refreshing"
                  ? "still on screen"
                  : filtersAreActive(applied)
                    ? "match these filters"
                    : "in this list"}
              </em>
            </div>
          </div>
        </div>
      )}

      <section className="wallet-panel fin-panel" aria-busy={busy}>
        <form className="search-row" onSubmit={handleSearch}>
          <div className="search-field">
            <Search size={18} />
            <label className="sr-only" htmlFor="financial-record-search">
              Search financial records
            </label>
            <input
              id="financial-record-search"
              type="search"
              value={filters.searchInput}
              onChange={(event) => {
                const next = applyFilterChange(filtersRef.current, {
                  searchInput: event.target.value,
                });
                filtersRef.current = next;
                setFilters(next);
              }}
              placeholder="Student ID, request ID, or reference"
            />
          </div>
          <button type="submit">Search</button>
          <button
            type="button"
            className="secondary-button"
            aria-expanded={showMore}
            aria-controls="financial-record-filters"
            onClick={() => setShowMore((open) => !open)}
          >
            <SlidersHorizontal size={16} />
            {showMore
              ? "Fewer filters"
              : moreCount
                ? `More filters (${moreCount})`
                : "More filters"}
            <ChevronDown size={16} className={showMore ? "flip" : ""} />
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={handleClear}
          >
            Clear all
          </button>
        </form>

        {showMore && (
          <div id="financial-record-filters" className="filter-grid">
            <label htmlFor="financial-record-from">
              From
              <input
                id="financial-record-from"
                type="date"
                value={filters.from}
                onChange={(event) => handleFilterChange({ from: event.target.value })}
              />
            </label>
            <label htmlFor="financial-record-to">
              To
              <input
                id="financial-record-to"
                type="date"
                value={filters.to}
                onChange={(event) => handleFilterChange({ to: event.target.value })}
              />
            </label>
            <label htmlFor="financial-record-settlement">
              Settlement option
              <select
                id="financial-record-settlement"
                value={filters.settlementOption}
                onChange={(event) =>
                  handleFilterChange({ settlementOption: event.target.value })
                }
              >
                <option value="">All</option>
                {Object.entries(SETTLEMENT_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label htmlFor="financial-record-status">
              Status
              <select
                id="financial-record-status"
                value={filters.status}
                onChange={(event) => handleFilterChange({ status: event.target.value })}
              >
                <option value="all">All statuses</option>
                {Object.entries(STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          </div>
        )}

        <div className="fin-chips" role="group" aria-label="Filter by status">
          <button
            type="button"
            className={filters.status === "all" ? "active" : ""}
            aria-pressed={filters.status === "all"}
            onClick={() => handleFilterChange({ status: "all" })}
          >
            All
          </button>
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={filters.status === value ? "active" : ""}
              aria-pressed={filters.status === value}
              onClick={() => handleFilterChange({ status: value })}
            >
              {label}
            </button>
          ))}
        </div>

        {rangeError && (
          <p className="wallet-message wallet-error" role="alert">
            {rangeError}
          </p>
        )}

        {message && (
          <p className="wallet-message" role="status">
            {message}
          </p>
        )}

        {phase === "error" && (
          <p className="wallet-message wallet-error" role="alert">
            {error}
          </p>
        )}

        {showRecords && records.length > 0 && (
          <div className={`wallet-table-wrap${phase === "refreshing" ? " fin-results-pending" : ""}`}>
            <table className="wallet-table financial-records-table">
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Request</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Settlement option</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Date</th>
                  <th scope="col">Status</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.id}>
                    <td>
                      <div className="student-cell">
                        <span className="student-avatar">
                          {(record.student.fullName || "?").slice(0, 1)}
                        </span>
                        <div>
                          <div className="student-name">{record.student.fullName}</div>
                          <div className="student-email">{record.student.studentId}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {record.requestReference}
                      {record.origin === "demo" && (
                        <div>
                          <span className="wallet-type demo">Demo</span>
                        </div>
                      )}
                    </td>
                    <td className="fin-amount">{formatEgp(record.amount)}</td>
                    <td>
                      {SETTLEMENT_LABELS[record.settlementOption] ||
                        record.settlementOption}
                    </td>
                    <td>
                      {record.reference}
                      <div className="student-email">
                        {REFERENCE_LABELS[record.referenceKind] ||
                          record.referenceKind}
                      </div>
                    </td>
                    <td>{formatDate(record.date)}</td>
                    <td>
                      <span className={`wallet-type ${record.status}`}>
                        {STATUS_LABELS[record.status] || record.status}
                      </span>
                    </td>
                    <td>
                      <Link
                        className="fin-detail-link"
                        to={financialRecordDetailsPath(record.id, applied)}
                        aria-label={`View details for request ${record.requestReference}`}
                      >
                        View details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default ExtraHoursFinancialRecords;
