import { Fragment, useEffect, useRef, useState } from "react";

import { getMyPaymentDocument, listMyFinancialRecords } from "../services/extraHoursFinancialRecordService.js";
import {
  buildPaymentDocumentPdf,
  historyDocumentAction,
  keepDocumentResponse,
  paymentDocumentErrorMessage,
  readPaymentDocument,
} from "../utils/paymentDocument.js";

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

function DocumentPreview({ preview, onClose }) {
  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const paymentDocument = preview.phase === "ready" ? preview.document : null;

  function downloadPdf() {
    if (!paymentDocument) {
      return;
    }

    const file = buildPaymentDocumentPdf(paymentDocument);
    file.pdf.save(file.filename);
  }

  return (
    <div className="payment-document-overlay" onClick={onClose}>
      <section
        className="payment-document"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-document-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="payment-document-title">
          {paymentDocument ? paymentDocument.title : "Payment document"}
        </h2>

        {preview.phase === "loading" && (
          <p className="wallet-message" role="status">
            Loading the payment document...
          </p>
        )}

        {preview.phase === "error" && (
          <p className="wallet-message wallet-error" role="alert">
            {preview.error}
          </p>
        )}

        {paymentDocument && (
          <>
            <p className="payment-document-status">{paymentDocument.status}</p>
            <dl>
              {paymentDocument.lines
                .filter((line) => line.label !== "Status" && line.label !== "Notice")
                .map((line) => (
                  <Fragment key={line.label}>
                    <dt>{line.label}</dt>
                    <dd>{line.value}</dd>
                  </Fragment>
                ))}
            </dl>
            {paymentDocument.notice && (
              <p className="payment-document-notice" role="note">
                {paymentDocument.notice}
              </p>
            )}
          </>
        )}

        <div className="payment-document-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            Close
          </button>
          {paymentDocument && (
            <button type="button" className="primary-button" onClick={downloadPdf}>
              Download PDF
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

function MyExtraHoursFinancialHistory() {
  const [status, setStatus] = useState("loading");
  const [records, setRecords] = useState([]);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const requestId = useRef(0);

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

  useEffect(() => {
    return () => {
      requestId.current += 1;
    };
  }, []);

  function closePreview() {
    requestId.current += 1;
    setPreview(null);
  }

  function openDocument(recordId) {
    const nextRequestId = requestId.current + 1;
    requestId.current = nextRequestId;
    setPreview({
      recordId,
      phase: "loading",
      document: null,
      error: "",
    });

    getMyPaymentDocument(recordId)
      .then((payload) => {
        if (!keepDocumentResponse(nextRequestId, requestId.current)) {
          return;
        }

        const document = readPaymentDocument(payload);

        if (!document) {
          setPreview({
            recordId,
            phase: "error",
            document: null,
            error: "The payment document could not be read.",
          });
          return;
        }

        setPreview({
          recordId,
          phase: "ready",
          document,
          error: "",
        });
      })
      .catch((requestError) => {
        if (!keepDocumentResponse(nextRequestId, requestId.current)) {
          return;
        }

        setPreview({
          recordId,
          phase: "error",
          document: null,
          error: paymentDocumentErrorMessage(requestError),
        });
      });
  }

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
                  <th scope="col">Document</th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => {
                  const action = historyDocumentAction(record);

                  return (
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
                      <td>
                        {action && (
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => openDocument(record.id)}
                          >
                            {action.label}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {preview && <DocumentPreview preview={preview} onClose={closePreview} />}
    </div>
  );
}

export default MyExtraHoursFinancialHistory;
