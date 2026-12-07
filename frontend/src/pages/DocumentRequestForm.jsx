import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, CreditCard, Hourglass, Lock, Wallet, Zap } from "lucide-react";

import { getCatalogueEntry, submitDocumentRequest } from "../services/documentService.js";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| Asking for one document (feature 4, step 3): what it is for, the language, and how to pay.
| A free document has no payment section at all. A card is paid on Paymob's own page, so the student is sent there
| and card details never reach this application. The requirements are checked again by the server before charging.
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
  const [method, setMethod] = useState("wallet");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getCatalogueEntry(key)
      .then((d) => {
        setDoc(d);
        setLanguage(d.languages[0] ?? "en");
        // a student whose wallet cannot cover the fee starts on the card, when the card is available
        if (d.fee > d.walletBalance && d.cardAvailable) setMethod("card");
      })
      .catch((err) => setError(message(err, "This document could not be loaded.")));
  }, [key]);

  const purpose = choice === "Other" ? other.trim() : choice;
  const enough = doc ? doc.walletBalance >= doc.fee : false;
  const paymentReady = !doc || doc.free || (method === "wallet" ? enough : doc.cardAvailable);
  const canSubmit = doc && doc.eligible && paymentReady && (!doc.requiresPurpose || purpose.length >= 3) && !busy;

  async function submit(event) {
    event.preventDefault();
    const ok = await confirm({
      title: doc.free ? "Submit this request?" : method === "card" ? `Pay ${egp(doc.fee)} by card?` : `Pay ${egp(doc.fee)} from your wallet?`,
      message: doc.free
        ? `Your request for ${doc.name} will be sent.`
        : method === "card"
          ? `You will be taken to Paymob's secure page to pay ${egp(doc.fee)} for ${doc.name}. Your request is sent once the payment is confirmed.`
          : `${egp(doc.fee)} will be taken from your wallet for ${doc.name}. Your balance will be ${egp(doc.walletBalance - doc.fee)}.`,
      confirmLabel: doc.free ? "Submit" : method === "card" ? "Continue to payment" : "Pay and submit",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const result = await submitDocumentRequest({
        typeKey: doc.key,
        purpose: doc.requiresPurpose ? purpose : "",
        language,
        ...(doc.free ? {} : { paymentMethod: method }),
      });
      if (result.checkoutUrl) {
        window.location.assign(result.checkoutUrl);
        return;
      }
      toast.success(`Request ${result.request.requestId} submitted.`);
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
        <Link to="/documents" className="button secondary" style={{ width: "fit-content" }}>
          Back to the documents
        </Link>
      </div>
    );
  if (!doc) return <p className="cp-note" role="status">Loading the document...</p>;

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
        <section className="dc-section dc-single">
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
        <form onSubmit={submit}>
          <div className="dc-sections">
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
                  <span>Language</span>
                  <div className="dc-chips">
                    {doc.languages.map((l) => (
                      <button key={l} type="button" className={`dc-chip${language === l ? " on" : ""}`} aria-pressed={language === l} onClick={() => setLanguage(l)}>
                        {LANGUAGE[l]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {!doc.free && (
                <ul className="dc-info">
                  <li>
                    {doc.autoIssue ? <Zap size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
                    {doc.autoIssue ? "Issued as soon as the request is accepted" : `Reviewed by the ${doc.approvalFlow.map((r) => ROLE[r]).join(", then the ")} first`}
                  </li>
                  <li>
                    <Hourglass size={15} aria-hidden="true" /> {doc.validityDays ? `Valid for ${doc.validityDays} days after it is issued` : "Never expires"}
                  </li>
                </ul>
              )}
              {doc.free && (
                <div className="dc-card-actions">
                  <Link to="/documents" className="button secondary">
                    Cancel
                  </Link>
                  <button type="submit" className="button primary" disabled={!canSubmit}>
                    {busy ? "Please wait..." : "Submit request"}
                  </button>
                </div>
              )}
            </section>

            {doc.free ? (<section className="dc-section">
              <h3>What happens next</h3>
              <ol className="dc-next">
                <li><b>1</b><span>You submit the request.</span></li>
                <li><b>2</b><span>{doc.autoIssue ? "It is accepted and issued straight away." : `The ${doc.approvalFlow.map((r) => ROLE[r]).join(", then the ")} reviews it.`}</span></li>
                <li><b>3</b><span>Download it from My requests. {doc.validityDays ? `It stays valid for ${doc.validityDays} days.` : "It never expires."}</span></li>
              </ol>
</section>) : null}

            {doc.free && (
              <section className="dc-section dc-wide">
                <h3>What anyone who scans the QR code sees</h3>
                <div className="dc-chips">
                  {(doc.verifierSees.length ? doc.verifierSees : ["Only that the document is valid"]).map((f) => (
                    <span key={f} className="dc-chip on">{f}</span>
                  ))}
                </div>
                <p className="dc-help">Every document has a unique ID and a QR code that anyone can scan to check it is genuine. Your grades are never shown.</p>
              </section>
            )}

            {!doc.free && (
              <section className="dc-section">
                <h3>Payment</h3>
                <div className="dc-seg" role="radiogroup" aria-label="Payment method">
                  <button type="button" role="radio" aria-checked={method === "wallet"} className={method === "wallet" ? "on" : ""} onClick={() => setMethod("wallet")}>
                    <Wallet size={15} aria-hidden="true" /> Wallet
                  </button>
                  <button type="button" role="radio" aria-checked={method === "card"} className={method === "card" ? "on" : ""} onClick={() => setMethod("card")} disabled={!doc.cardAvailable} title={doc.cardAvailable ? undefined : "Card payment is not set up yet"}>
                    <CreditCard size={15} aria-hidden="true" /> Card
                  </button>
                </div>

                {method === "wallet" ? (
                  <>
                    <ul className="dc-pay" aria-label="Wallet payment">
                      <li>
                        <span>Wallet balance</span>
                        <b>{egp(doc.walletBalance)}</b>
                      </li>
                      <li>
                        <span>This document</span>
                        <b>− {egp(doc.fee)}</b>
                      </li>
                      <li className="dc-pay-result">
                        <span>Balance left</span>
                        <b className={enough ? "" : "short"}>{enough ? egp(doc.walletBalance - doc.fee) : "Not enough"}</b>
                      </li>
                    </ul>
                    {!enough && (
                      <p className="dc-help dc-warn" role="alert">
                        Your wallet does not cover this fee.{doc.cardAvailable ? " Pay by card instead" : ""}
                        {user?.studentType === "advising" ? (
                          <>
                            {doc.cardAvailable ? " or " : " "}
                            <Link to="/wallet">open your wallet</Link>
                          </>
                        ) : null}
                        .
                      </p>
                    )}
                  </>
                ) : (
                  <div className="dc-secure">
                    <Lock size={18} aria-hidden="true" />
                    <p>
                      You will be taken to <b>Paymob</b>, a secure payment page, to enter your card. Your card details are never shared with the university. Your request is sent as soon as the payment is confirmed.
                    </p>
                  </div>
                )}
                {!doc.cardAvailable && <p className="dc-help">Card payment is not set up yet. Pay from your wallet.</p>}

                <p className="dc-total">
                  <span>You pay</span>
                  <b>{egp(doc.fee)}</b>
                </p>
              </section>
            )}
          </div>

          {!doc.free && (<div className="dc-savebar">
            <Link to="/documents" className="button secondary">
              Cancel
            </Link>
            <button type="submit" className="button primary" disabled={!canSubmit}>
              {busy ? "Please wait..." : doc.free ? "Submit request" : method === "card" ? "Continue to payment" : `Pay ${egp(doc.fee)} and submit`}
            </button>
          </div>)}
        </form>
      )}
    </div>
  );
}

export default DocumentRequestForm;
