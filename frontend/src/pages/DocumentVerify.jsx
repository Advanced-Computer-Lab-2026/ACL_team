import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ShieldAlert, ShieldCheck, ShieldX } from "lucide-react";

import { getToken } from "../utils/session.js";
import { verifyDocument } from "../services/documentService.js";
import "../styles/documents.css";

/*
| The public page behind the QR code on an official document (feature 4). No login.
| It says whether the document is genuine and still valid, and shows only the facts the document type allows.
*/

// Back goes to the page the person came from in our system: a student's documents, a staff member's dashboard, or the login
function backTarget() {
  if (!getToken()) return ["/login", "Back to the university system"];
  let role = "";
  try {
    role = JSON.parse(localStorage.getItem("user") ?? "{}").role;
  } catch {
    role = "";
  }
  return role === "student" ? ["/documents?tab=documents", "Back to my documents"] : ["/dashboard", "Back to the dashboard"];
}

const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const VERDICT = {
  active: { tone: "ok", Icon: ShieldCheck, title: "Genuine and valid", text: "The university issued this document and it is still valid." },
  expired: { tone: "warn", Icon: ShieldAlert, title: "Genuine, but expired", text: "The university issued this document, but it is no longer valid." },
  revoked: { tone: "bad", Icon: ShieldX, title: "Revoked", text: "The university withdrew this document. Do not accept it." },
  replaced: { tone: "warn", Icon: ShieldAlert, title: "Replaced by a newer document", text: "This document was replaced. Ask its holder for the current one." },
  invalid: { tone: "bad", Icon: ShieldX, title: "Not found", text: "No document matches this code. It may be forged or mistyped." },
};

function DocumentVerify() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [typed, setTyped] = useState("");

  useEffect(() => {
    if (!code) return undefined;
    let alive = true;
    verifyDocument(code)
      .then((r) => alive && (setResult(r), setError("")))
      .catch((err) => alive && setError(err?.response?.data?.error?.message || "The check could not be done. Try again."));
    return () => {
      alive = false;
    };
  }, [code]);

  const verdict = result && VERDICT[result.state];

  return (
    <main className="vf-page">
      <div className="vf-card">
        <Link to={backTarget()[0]} className="vf-back">
          <ArrowLeft size={15} aria-hidden="true" /> {backTarget()[1]}
        </Link>
        <div className="vf-brand">German University in Cairo · Document check</div>

        {!code && <p className="dc-help">Type the Document ID printed on the document (for example GUC-2026-000123), or scan its QR code.</p>}

        <form
          className="vf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) navigate(`/verify/${encodeURIComponent(typed.trim())}`);
          }}
        >
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Document ID" aria-label="Document ID" />
          <button type="submit" className="button primary" disabled={!typed.trim()}>
            Check
          </button>
        </form>

        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {code && !result && !error && <p className="cp-note">Checking...</p>}

        {verdict && (
          <>
            <div className={`vf-verdict ${verdict.tone}`} role="status">
              <verdict.Icon size={34} aria-hidden="true" style={{ margin: "0 auto" }} />
              <h1>{verdict.title}</h1>
              <p>{verdict.text}</p>
            </div>
            {result.state !== "invalid" && (
              <>
                <dl className="dc-facts">
                  <div><dt>Document</dt><dd>{result.typeName}</dd></div>
                  <div><dt>Document ID</dt><dd>{result.documentId}</dd></div>
                  {result.disclosed.map((d) => (
                    <div key={d.label}><dt>{d.label}</dt><dd>{d.value}</dd></div>
                  ))}
                  {result.replacedBy && <div><dt>Replaced by</dt><dd>{result.replacedBy}</dd></div>}
                </dl>
                <p className="vf-hash">Fingerprint (SHA-256) of the issued PDF: {result.pdfHash}. A copy that was altered will not match it.</p>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}

export default DocumentVerify;
