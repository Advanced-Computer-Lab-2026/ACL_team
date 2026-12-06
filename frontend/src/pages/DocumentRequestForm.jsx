import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, CreditCard, Hourglass, Wallet, Zap } from "lucide-react";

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
  const [method, setMethod] = useState("wallet");
  const [cardNumber, setCardNumber] = useState("");
  const [holder, setHolder] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvc, setCvc] = useState("");

  useEffect(() => {
    getCatalogueEntry(key)
      .then((d) => {
        setDoc(d);
        setLanguage(d.languages[0] ?? "en");
        // a student whose wallet cannot cover the fee starts on the card
        if (d.fee > d.walletBalance) setMethod("card");
      })
      .catch((err) => setError(message(err, "This document could not be loaded.")));
  }, [key]);

  const purpose = choice === "Other" ? other.trim() : choice;
  const enough = doc ? doc.walletBalance >= doc.fee : false;
  const digits = cardNumber.replace(/\D/g, "");
  const [expMonth, expYear] = expiry.split("/");
  const cardReady = digits.length >= 13 && holder.trim().length >= 2 && /^\d{2}$/.test(expMonth ?? "") && /^\d{2}$/.test(expYear ?? "") && /^\d{3,4}$/.test(cvc);
  const paymentReady = !doc || doc.free || (method === "wallet" ? enough : cardReady);
  const canSubmit = doc && doc.eligible && paymentReady && (!doc.requiresPurpose || purpose.length >= 3) && !busy;

  async function submit(event) {
    event.preventDefault();
    const ok = await confirm({
      title: doc.free ? "Submit this request?" : `Pay ${egp(doc.fee)} and submit?`,
      message: doc.free
        ? `Your request for ${doc.name} will be sent.`
        : method === "wallet"
          ? `${egp(doc.fee)} will be taken from your wallet for ${doc.name}. Your balance will be ${egp(doc.walletBalance - doc.fee)}.`
          : `${egp(doc.fee)} will be charged to the card ending ${digits.slice(-4)} for ${doc.name}.`,
      confirmLabel: doc.free ? "Submit" : "Pay and submit",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const request = await submitDocumentRequest({
        typeKey: doc.key,
        purpose: doc.requiresPurpose ? purpose : "",
        language,
        ...(doc.free ? {} : { paymentMethod: method }),
        ...(!doc.free && method === "card" ? { card: { number: digits, holder, expMonth, expYear, cvc } } : {}),
      });
      setCardNumber("");
      setCvc("");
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
              <ul className="dc-info">
                <li>
                  {doc.autoIssue ? <Zap size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
                  {doc.autoIssue ? "Issued as soon as the request is accepted" : `Reviewed by the ${doc.approvalFlow.map((r) => ROLE[r]).join(", then the ")} first`}
                </li>
                <li>
                  <Hourglass size={15} aria-hidden="true" /> {doc.validityDays ? `Valid for ${doc.validityDays} days after it is issued` : "Never expires"}
                </li>
              </ul>
              <p className="dc-help">
                The document carries a QR code anyone can scan to check it is genuine. A scan shows: {doc.verifierSees.length ? doc.verifierSees.join(", ").toLowerCase() : "only that it is valid"}. Never your grades.
              </p>
            </section>

            <section className="dc-section">
              <h3>Payment</h3>
              {doc.free ? (
                <p className="dc-help">This document is free. Nothing to pay.</p>
              ) : (
                <>
                  <div className="dc-seg" role="radiogroup" aria-label="Payment method">
                    <button type="button" role="radio" aria-checked={method === "wallet"} className={method === "wallet" ? "on" : ""} onClick={() => setMethod("wallet")}>
                      <Wallet size={15} aria-hidden="true" /> Wallet
                    </button>
                    <button type="button" role="radio" aria-checked={method === "card"} className={method === "card" ? "on" : ""} onClick={() => setMethod("card")}>
                      <CreditCard size={15} aria-hidden="true" /> Card
                    </button>
                  </div>

                  {method === "wallet" ? (
                    <>
                      <ul className="dc-pay">
                        <li>
                          <span>Your wallet</span>
                          <b>{egp(doc.walletBalance)}</b>
                        </li>
                        <li>
                          <span>After paying</span>
                          <b className={enough ? "" : "short"}>{enough ? egp(doc.walletBalance - doc.fee) : "Not enough"}</b>
                        </li>
                      </ul>
                      {!enough && (
                        <p className="dc-help dc-warn">
                          Your wallet does not cover this fee. Pay by card instead
                          {user?.studentType === "advising" ? (
                            <>
                              {" "}
                              or <Link to="/wallet">open your wallet</Link>
                            </>
                          ) : null}
                          .
                        </p>
                      )}
                    </>
                  ) : (
                    <div className="dc-card-form">
                      <label>
                        <span>Card number</span>
                        <input inputMode="numeric" autoComplete="cc-number" value={cardNumber} onChange={(e) => setCardNumber(e.target.value.replace(/\D/g, "").slice(0, 19).replace(/(\d{4})(?=\d)/g, "$1 "))} placeholder="1234 5678 9012 3456" />
                      </label>
                      <label>
                        <span>Name on the card</span>
                        <input autoComplete="cc-name" value={holder} onChange={(e) => setHolder(e.target.value)} maxLength={60} />
                      </label>
                      <div className="dc-two">
                        <label>
                          <span>Expiry (MM/YY)</span>
                          <input inputMode="numeric" autoComplete="cc-exp" value={expiry} onChange={(e) => { const d = e.target.value.replace(/\D/g, "").slice(0, 4); setExpiry(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d); }} placeholder="MM/YY" />
                        </label>
                        <label>
                          <span>Security code</span>
                          <input inputMode="numeric" autoComplete="cc-csc" value={cvc} onChange={(e) => setCvc(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="123" />
                        </label>
                      </div>
                      <p className="dc-help">Test mode: 4242 4242 4242 4242 is approved, with any future date and 3 digits. Card details are never saved.</p>
                    </div>
                  )}
                </>
              )}
              <p className="dc-total">
                <span>You pay</span>
                <b>{doc.free ? "Free" : egp(doc.fee)}</b>
              </p>
            </section>
          </div>

          <div className="dc-savebar">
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
