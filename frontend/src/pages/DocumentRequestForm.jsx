import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Hourglass, Wallet, Zap } from "lucide-react";

import { getCatalogueEntry, submitDocumentRequest } from "../services/documentService.js";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Asking for one document (feature 4, step 3): what it is for, the language, and the payment.
| The requirements are checked again by the server before anything is charged.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
const ROLE = { advisor: "Advisor", coordinator: "Coordinator" };
const PURPOSES = ["Visa application", "Employment", "Applying to another university", "Scholarship or sponsor", "Embassy or consulate", "Personal records"];
const LANGUAGE = { en: "English", ar: "Arabic" };
const egp = (n) => `${Number(n).toLocaleString("en-GB", { maximumFractionDigits: 2 })} EGP`;

function DocumentRequestForm() {
  const { key } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();

  const [doc, setDoc] = useState(null);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState(PURPOSES[0]);
  const [other, setOther] = useState("");
  const [language, setLanguage] = useState("en");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getCatalogueEntry(key)
      .then((d) => {
        setDoc(d);
        setLanguage(d.languages[0] ?? "en");
      })
      .catch((err) => setError(message(err, "This document could not be loaded.")));
  }, [key]);

  const purpose = choice === "Other" ? other.trim() : choice;
  const enough = doc ? doc.walletBalance >= doc.fee : false;
  const canSubmit = doc && doc.eligible && enough && (!doc.requiresPurpose || purpose.length >= 3) && !busy;

  async function submit(event) {
    event.preventDefault();
    const ok = await confirm({
      title: doc.free ? "Submit this request?" : `Pay ${egp(doc.fee)} and submit?`,
      message: doc.free ? `Your request for ${doc.name} will be sent.` : `${egp(doc.fee)} will be taken from your wallet for ${doc.name}. Your balance will be ${egp(doc.walletBalance - doc.fee)}.`,
      confirmLabel: doc.free ? "Submit" : "Pay and submit",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const request = await submitDocumentRequest({ typeKey: doc.key, purpose: doc.requiresPurpose ? purpose : "", language });
      toast.success(`Request ${request.requestId} submitted.`);
      navigate("/documents?tab=requests");
    } catch (err) {
      toast.error(message(err, "The request could not be submitted."), "Not submitted");
      setBusy(false);
    }
  }

  if (error)
    return (
      <div className="cp-page">
        <p className="error-message" role="alert">
          {error}
        </p>
      </div>
    );
  if (!doc) return <p className="cp-note">Loading...</p>;

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · OFFICIAL DOCUMENTS</p>
          <h1>{doc.name}</h1>
          <p className="page-description">{doc.description}</p>
        </div>
      </div>

      {!doc.eligible && (
        <section className="dc-section">
          <h3>This document is not available to you yet</h3>
          <ul className="dc-checks">
            {doc.requirements.filter((r) => !r.met).map((r) => (
              <li key={r.key} className="unmet">
                <span>{r.reason}</span>
              </li>
            ))}
          </ul>
          <Link to="/documents" className="button secondary" style={{ width: "fit-content" }}>
            Back to the documents
          </Link>
        </section>
      )}

      {doc.eligible && (
        <form className="dc-request" onSubmit={submit}>
          <section className="dc-section">
            <h3>Your request</h3>
            {doc.requiresPurpose && (
              <>
                <label>
                  <span>What is it for?</span>
                  <select value={choice} onChange={(e) => setChoice(e.target.value)}>
                    {PURPOSES.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                    <option>Other</option>
                  </select>
                </label>
                {choice === "Other" && (
                  <label>
                    <span>Tell us what for</span>
                    <input value={other} onChange={(e) => setOther(e.target.value)} maxLength={200} placeholder="At least 3 characters" />
                  </label>
                )}
              </>
            )}
            {doc.languages.length > 1 && (
              <div className="dc-fieldset">
                <strong>Language</strong>
                <div className="dc-chips">
                  {doc.languages.map((l) => (
                    <button key={l} type="button" className={`dc-chip${language === l ? " on" : ""}`} aria-pressed={language === l} onClick={() => setLanguage(l)}>
                      {LANGUAGE[l]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="cp-facts">
              <div>
                {doc.autoIssue ? <Zap size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
                {doc.autoIssue ? "Issued as soon as the request is accepted" : `Reviewed by the ${doc.approvalFlow.map((r) => ROLE[r]).join(", then the ")} first`}
              </div>
              <div>
                <Hourglass size={15} aria-hidden="true" /> {doc.validityDays ? `Valid for ${doc.validityDays} days after it is issued` : "Never expires"}
              </div>
            </div>
          </section>

          <section className="dc-section">
            <h3>Payment</h3>
            <ul className="dc-pay">
              <li>
                <span>Fee</span>
                <b>{doc.free ? "Free" : egp(doc.fee)}</b>
              </li>
              {!doc.free && (
                <>
                  <li>
                    <span>
                      <Wallet size={14} aria-hidden="true" /> Your wallet
                    </span>
                    <b>{egp(doc.walletBalance)}</b>
                  </li>
                  <li>
                    <span>After paying</span>
                    <b className={enough ? "" : "short"}>{enough ? egp(doc.walletBalance - doc.fee) : "Not enough"}</b>
                  </li>
                </>
              )}
            </ul>
            {!enough && (
              <p className="dc-state no">
                Your wallet does not cover this fee.{user?.studentType === "advising" && (
                  <>
                    {" "}
                    <Link to="/wallet">Open your wallet</Link>.
                  </>
                )}
              </p>
            )}
            {doc.free && <p className="dc-help">No payment is needed for this document.</p>}
          </section>

          <div className="dc-savebar" style={{ gridColumn: "1 / -1" }}>
            <Link to="/documents" className="button secondary">
              Cancel
            </Link>
            <button type="submit" className="button primary" disabled={!canSubmit}>
              {busy ? "Submitting..." : doc.free ? "Submit request" : `Pay ${egp(doc.fee)} and submit`}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default DocumentRequestForm;
