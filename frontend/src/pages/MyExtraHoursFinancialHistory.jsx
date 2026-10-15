import { useEffect, useState } from "react";

import { listMyFinancialRecords } from "../services/extraHoursFinancialRecordService.js";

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

function MyExtraHoursFinancialHistory() {
  const [status, setStatus] = useState("loading");
  const [records, setRecords] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    listMyFinancialRecords()
      .then((data) => {
        if (!cancelled) {
          setRecords(data.records);
          setStatus("ready");
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          setError(
            requestError.response?.data?.error?.message ||
              "Your extra-hours history could not be loaded."
          );
          setStatus("error");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <div className="page-heading wallet-heading">
        <div>
          <p className="eyebrow">ADVISING STUDENT</p>
          <h1>My extra-hours history</h1>
          <p className="page-description">
            Your extra-hours payments and charges deferred to the next
            installment. Rows marked Demo are examples and are not real
            payments.
          </p>
        </div>
      </div>

      <section className="wallet-panel">
        {status === "loading" && (
          <p className="wallet-message" role="status">
            Loading your extra-hours history...
          </p>
        )}

        {status === "error" && (
          <p className="wallet-message wallet-error" role="alert">
            {error}
          </p>
        )}

        {status === "ready" && records.length === 0 && (
          <p className="wallet-message">
            You have no extra-hours payments or deferred charges yet.
          </p>
        )}

        {status === "ready" && records.length > 0 && (
          <div className="wallet-table-wrap">
            <table className="wallet-table my-financial-history-table">
              <thead>
                <tr>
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

export default MyExtraHoursFinancialHistory;
