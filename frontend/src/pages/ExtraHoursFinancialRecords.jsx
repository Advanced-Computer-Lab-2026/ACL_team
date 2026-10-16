import { useEffect, useRef, useState } from "react";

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

  return (
    <div>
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

      <section className="wallet-panel">
        <form className="search-row" onSubmit={handleSearch}>
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Student ID, request ID, or reference"
            aria-label="Search financial records"
          />
          <button type="submit">Search</button>
          <button
            type="button"
            className="secondary-button"
            onClick={handleClear}
          >
            Clear
          </button>
        </form>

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

        {status === "ready" && records.length > 0 && (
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
                {records.map((record) => (
                  <tr key={record.id}>
                    <td>
                      {record.student.fullName}
                      <div className="wallet-message">
                        {record.student.studentId}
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
                    <td>{formatEgp(record.amount)}</td>
                    <td>
                      {SETTLEMENT_LABELS[record.settlementOption] ||
                        record.settlementOption}
                    </td>
                    <td>
                      {record.reference}
                      <div className="wallet-message">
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
