import { useEffect, useRef, useState } from "react";
import { Banknote, CircleCheck, Clock3, Search, TriangleAlert } from "lucide-react";

import { listFinancialRecords } from "../services/extraHoursFinancialRecordService.js";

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
  const [status, setStatus] = useState("loading");
  const [records, setRecords] = useState([]);
  const [error, setError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const requestId = useRef(0);

  function loadRecords(query) {
    const id = requestId.current + 1;
    requestId.current = id;
    setStatus("loading");
    setError("");

    listFinancialRecords(query)
      .then((data) => {
        if (requestId.current !== id) {
          return;
        }

        setRecords(data.records);
        setStatus("ready");
      })
      .catch((requestError) => {
        if (requestId.current !== id) {
          return;
        }

        setError(
          requestError.response?.data?.error?.message ||
            "Extra-hours financial records could not be loaded."
        );
        setStatus("error");
      });
  }

  useEffect(() => {
    loadRecords("");

    return () => {
      requestId.current += 1;
    };
  }, []);

  function handleSearch(event) {
    event.preventDefault();
    const nextQuery = searchInput.trim();
    setSearchInput(nextQuery);
    setActiveQuery(nextQuery);
    loadRecords(nextQuery);
  }

  function handleClear() {
    setSearchInput("");
    setActiveQuery("");
    loadRecords("");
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
  const problems = (counts.failed || 0) + (counts.cancelled || 0) + (counts.refunded || 0);
  const visible =
    statusFilter === "all"
      ? records
      : records.filter((record) => record.status === statusFilter);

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

      {status === "ready" && records.length > 0 && (
        <div className="fin-summary">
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
              <small>All records</small>
              <strong>{records.length}</strong>
              <em>in this list</em>
            </div>
          </div>
        </div>
      )}

      <section className="wallet-panel fin-panel">
        <form className="search-row" onSubmit={handleSearch}>
          <div className="search-field">
            <Search size={18} />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Student ID, request ID, or reference"
              aria-label="Search financial records"
            />
          </div>
          <button type="submit">Search</button>
          <button
            type="button"
            className="secondary-button"
            onClick={handleClear}
          >
            Clear
          </button>
        </form>

        {status === "ready" && records.length > 0 && (
          <div className="fin-chips" role="group" aria-label="Filter by status">
            {["all", ...Object.keys(STATUS_LABELS)].map((key) => (
              <button
                key={key}
                type="button"
                className={statusFilter === key ? "active" : ""}
                onClick={() => setStatusFilter(key)}
              >
                {key === "all" ? "All" : STATUS_LABELS[key]}
                <span>{key === "all" ? records.length : counts[key] || 0}</span>
              </button>
            ))}
          </div>
        )}

        {status === "loading" && (
          <p className="wallet-message" role="status">
            Loading financial records...
          </p>
        )}

        {status === "error" && (
          <p className="wallet-message wallet-error" role="alert">
            {error}
          </p>
        )}

        {status === "ready" && records.length === 0 && (
          <p className="wallet-message">
            {activeQuery
              ? `No extra-hours financial records match "${activeQuery}".`
              : "No extra-hours financial records yet."}
          </p>
        )}

        {status === "ready" && records.length > 0 && visible.length === 0 && (
          <p className="wallet-message">No records have this status.</p>
        )}

        {status === "ready" && visible.length > 0 && (
          <div className="wallet-table-wrap">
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
                </tr>
              </thead>
              <tbody>
                {visible.map((record) => (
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
