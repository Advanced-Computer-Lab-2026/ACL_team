import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CheckCircle2, Clock, XCircle } from "lucide-react";

import { cancelDocumentRequest, getMyDocumentRequest } from "../services/documentService.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Where Paymob sends the student back. Coming back proves nothing: the payment counts only when Paymob's signed
| message reaches the server. This page asks the server until that message has arrived, then says what happened.
*/

const POLL_MS = 3000;
const GIVE_UP_AFTER = 40; // about two minutes

function DocumentPaymentReturn() {
  const { id } = useParams();
  const [request, setRequest] = useState(null);
  const [tries, setTries] = useState(0);
  const [error, setError] = useState("");
  const timer = useRef(null);

  useEffect(() => {
    let live = true;
    async function check(count) {
      try {
        const r = await getMyDocumentRequest(id);
        if (!live) return;
        setRequest(r);
        setTries(count);
        if (r.status === "AwaitingPayment" && count < GIVE_UP_AFTER) timer.current = setTimeout(() => check(count + 1), POLL_MS);
      } catch {
        if (live) setError("We could not find this request.");
      }
    }
    check(0);
    return () => {
      live = false;
      clearTimeout(timer.current);
    };
  }, [id]);

  const waiting = request?.status === "AwaitingPayment";
  const paid = request && request.paymentStatus === "Paid";
  const failed = request && !waiting && !paid;

  async function giveUp() {
    try {
      setRequest(await cancelDocumentRequest(id));
    } catch {
      setError("This request could not be cancelled.");
    }
  }

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · OFFICIAL DOCUMENTS</p>
          <h1>Your payment</h1>
        </div>
      </div>

      <section className="dc-section dc-single dc-result" aria-live="polite">
        {error && <p className="error-message" role="alert">{error}</p>}
        {!error && !request && <p className="cp-note">Checking your payment...</p>}

        {waiting && (
          <>
            <Clock size={34} aria-hidden="true" />
            <h3>{tries < GIVE_UP_AFTER ? "Confirming your payment" : "Still waiting for the confirmation"}</h3>
            <p className="dc-help">
              {tries < GIVE_UP_AFTER
                ? `Paymob is confirming your payment for ${request.typeName}. This usually takes a few seconds. You can stay on this page.`
                : "The confirmation has not arrived yet. If you paid, it will appear in My requests as soon as it does. If you did not pay, you can cancel this request."}
            </p>
            <div className="dc-actions">
              <Link to="/documents?tab=requests" className="button secondary">
                Go to my requests
              </Link>
              <button type="button" className="button secondary" onClick={giveUp}>
                Cancel this request
              </button>
            </div>
          </>
        )}

        {paid && (
          <>
            <CheckCircle2 size={34} className="ok" aria-hidden="true" />
            <h3>Payment received</h3>
            <p className="dc-help">
              Your request {request.requestId} for {request.typeName} {request.status === "Approved" ? "was accepted and your document is being prepared." : "was sent for review. You will be told when it is decided."}
            </p>
            <div className="dc-actions">
              <Link to="/documents?tab=requests" className="button primary">
                See my requests
              </Link>
            </div>
          </>
        )}

        {failed && (
          <>
            <XCircle size={34} className="bad" aria-hidden="true" />
            <h3>The payment was not completed</h3>
            <p className="dc-help">Nothing was charged and the request was cancelled. You can request the document again.</p>
            <div className="dc-actions">
              <Link to="/documents" className="button primary">
                Back to the documents
              </Link>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export default DocumentPaymentReturn;
