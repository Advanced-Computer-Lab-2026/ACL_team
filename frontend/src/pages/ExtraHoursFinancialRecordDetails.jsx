import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { getFinancialRecord } from "../services/extraHoursFinancialRecordService.js";
import { financialRecordListPath } from "../utils/financialRecordFilters.js";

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

function ExtraHoursFinancialRecordDetails() {
  const { recordId } = useParams();
  const [searchParams] = useSearchParams();
  const listPath = financialRecordListPath(searchParams);
  const [phase, setPhase] = useState("loading");
  const [record, setRecord] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setPhase("loading");
    setRecord(null);
    setError("");

    getFinancialRecord(recordId)
      .then((data) => {
        if (cancelled) {
          return;
        }

        if (!data.record) {
          setError("That extra-hours financial record was not found.");
          setPhase("error");
          return;
        }

        setRecord(data.record);
        setPhase("ready");
      })
      .catch((requestError) => {
        if (cancelled) {
          return;
        }

        setError(
          requestError.response?.data?.error?.message ||
            "That extra-hours financial record could not be loaded."
        );
        setPhase("error");
      });

    return () => {
      cancelled = true;
    };
  }, [recordId]);

  const studentName = record?.student?.fullName || "Unknown student";
  const studentId = record?.student?.studentId || "No student ID";

  return (
    <div className="fin-page">
      <Link className="back-link" to={listPath}>
        ← Back to financial records
      </Link>

      <div className="page-heading wallet-heading">
        <div>
          <p className="eyebrow">COORDINATOR / ADMINISTRATOR</p>
          <h1>Financial record details</h1>
          <p className="page-description">
            Read-only details for one extra-hours financial record.
          </p>
        </div>
      </div>

      {phase === "loading" && (
        <p className="wallet-message" role="status">
          Loading financial record...
        </p>
      )}

      {phase === "error" && (
        <section className="wallet-panel fin-panel">
          <p className="wallet-message wallet-error" role="alert">
            {error}
          </p>
        </section>
      )}

      {phase === "ready" && record && (
        <section className="wallet-panel fin-panel fin-detail" aria-busy="false">
          {record.origin === "demo" && (
            <p className="fin-demo-note">
              <span className="wallet-type demo">Demo</span>
              This is a sample record. It is not a real payment.
            </p>
          )}

          <dl className="fin-detail-list">
            <div>
              <dt>Student</dt>
              <dd>
                {studentName}
                <span className="student-email">{studentId}</span>
              </dd>
            </div>
            <div>
              <dt>Request</dt>
              <dd>{record.requestReference}</dd>
            </div>
            <div>
              <dt>Amount</dt>
              <dd className="fin-amount">{formatEgp(record.amount)}</dd>
            </div>
            <div>
              <dt>Settlement option</dt>
              <dd>
                {SETTLEMENT_LABELS[record.settlementOption] ||
                  record.settlementOption}
              </dd>
            </div>
            <div>
              <dt>{REFERENCE_LABELS[record.referenceKind] || "Reference"}</dt>
              <dd>{record.reference}</dd>
            </div>
            <div>
              <dt>Date</dt>
              <dd>{formatDate(record.date)}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <span className={`wallet-type ${record.status}`}>
                  {STATUS_LABELS[record.status] || record.status}
                </span>
              </dd>
            </div>
            {record.installmentLabel && (
              <div>
                <dt>Installment</dt>
                <dd>{record.installmentLabel}</dd>
              </div>
            )}
          </dl>
        </section>
      )}
    </div>
  );
}

export default ExtraHoursFinancialRecordDetails;
