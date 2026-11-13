import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { useConfirm, useToast } from "../components/feedbackContext.js";
import {
  getFinancialRecord,
  getReversalEligibility,
  reverseFinancialRecord,
} from "../services/extraHoursFinancialRecordService.js";
import { financialRecordListPath } from "../utils/financialRecordFilters.js";
import {
  canSubmitReversal,
  reversalActionLabel,
  reversalActorLabel,
  reversalConfirmation,
  reversalErrorMessage,
  reversalRefusal,
  shouldLoadReversalEligibility,
} from "../utils/financialRecordReversal.js";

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

function hasReversalHistory(record) {
  return Boolean(
    record?.reversedAt ||
      record?.reversalNote ||
      record?.reversedBy ||
      record?.status === "refunded" ||
      record?.status === "cancelled"
  );
}

function ExtraHoursFinancialRecordDetails() {
  const { recordId } = useParams();
  const [searchParams] = useSearchParams();
  const listPath = financialRecordListPath(searchParams);
  const confirm = useConfirm();
  const toast = useToast();
  const [reloadKey, setReloadKey] = useState(0);
  const [phase, setPhase] = useState("loading");
  const [record, setRecord] = useState(null);
  const [error, setError] = useState("");
  const [eligibility, setEligibility] = useState(null);
  const [eligibilityError, setEligibilityError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPhase("loading");
    setRecord(null);
    setError("");
    setEligibility(null);
    setEligibilityError("");
    setActionError("");

    getFinancialRecord(recordId)
      .then((data) => {
        if (cancelled) return;

        if (!data.record) {
          setError("That extra-hours financial record was not found.");
          setPhase("error");
          return;
        }

        setRecord(data.record);
        setPhase("ready");
      })
      .catch((requestError) => {
        if (cancelled) return;

        setError(
          requestError.response?.data?.error?.message ||
            "That extra-hours financial record could not be loaded."
        );
        setPhase("error");
      });

    return () => {
      cancelled = true;
    };
  }, [recordId, reloadKey]);

  useEffect(() => {
    if (phase !== "ready" || !shouldLoadReversalEligibility(record)) {
      setEligibility(null);
      return undefined;
    }

    let cancelled = false;
    setEligibilityError("");

    getReversalEligibility(record.id)
      .then((data) => {
        if (cancelled) return;
        setEligibility(data.eligibility ?? null);
      })
      .catch((requestError) => {
        if (cancelled) return;
        setEligibility(null);
        setEligibilityError(reversalErrorMessage(requestError));
      });

    return () => {
      cancelled = true;
    };
  }, [phase, record]);

  async function refreshRecord() {
    setReloadKey((value) => value + 1);
  }

  async function onReverse() {
    if (!canSubmitReversal({ busy, eligibility })) return;

    setBusy(true);
    setActionError("");

    try {
      const confirmed = await confirm(reversalConfirmation({ record, eligibility }));
      if (!confirmed) return;

      await reverseFinancialRecord(record.id);
      toast.success(
        eligibility.operation === "cancel"
          ? "The deferred charge was cancelled."
          : "The approved amount was refunded to the student wallet."
      );
      await refreshRecord();
    } catch (requestError) {
      const refusal = reversalRefusal(requestError);
      setActionError(refusal.message);
      if (refusal.refresh) await refreshRecord();
    } finally {
      setBusy(false);
    }
  }

  const studentName = record?.student?.fullName || "Unknown student";
  const studentId = record?.student?.studentId || "No student ID";
  const actionLabel = reversalActionLabel(eligibility);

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
            Review one extra-hours financial record. A refund or deferred cancellation is offered only when the record is still eligible.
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
        <section className="wallet-panel fin-panel fin-detail" aria-busy={busy}>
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
            {hasReversalHistory(record) && (
              <>
                <div>
                  <dt>Reversed at</dt>
                  <dd>{record.reversedAt ? formatDate(record.reversedAt) : "Not recorded"}</dd>
                </div>
                <div>
                  <dt>Reversal note</dt>
                  <dd>{record.reversalNote || "Not recorded"}</dd>
                </div>
                <div>
                  <dt>Reversed by</dt>
                  <dd>{reversalActorLabel(record.reversedBy)}</dd>
                </div>
              </>
            )}
          </dl>

          <div className="fin-reversal">
            {eligibilityError && (
              <p className="wallet-message wallet-error" role="alert">
                {eligibilityError}
              </p>
            )}
            {actionError && (
              <p className="wallet-message wallet-error" role="alert">
                {actionError}
              </p>
            )}
            {eligibility && !actionLabel && eligibility.message && (
              <p className="fin-reversal-note">{eligibility.message}</p>
            )}
            {actionLabel && (
              <button
                type="button"
                className="button danger"
                disabled={!canSubmitReversal({ busy, eligibility })}
                onClick={onReverse}
              >
                {busy ? "Working..." : actionLabel}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

export default ExtraHoursFinancialRecordDetails;
