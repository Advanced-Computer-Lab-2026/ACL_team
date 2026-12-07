import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Award, Download, ShieldCheck } from "lucide-react";

import { downloadDocumentPdf, getMyDocument, replaceIssuedDocument, revokeIssuedDocument } from "../services/documentService.js";
import { useAuth } from "../context/useAuth.js";
import { useToast } from "../components/feedbackContext.js";
import "../styles/course-projects.css";
import "../styles/documents.css";

/*
| One issued document (feature 4): the certificate as it reads, and everything about it - its ID, dates, who issued
| it, the QR code and the SHA-256 fingerprint - with the PDF to download.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const STATE = { Active: ["Valid", "ok"], Expired: ["Expired", "wait"], Revoked: ["Revoked", "bad"], Replaced: ["Replaced", "wait"] };

function DocumentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const admin = user?.role === "administrator";
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState("");
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getMyDocument(id).then(setDoc).catch((err) => setError(message(err, "The document could not be loaded.")));
  }, [id]);

  async function download() {
    setBusy(true);
    try {
      await downloadDocumentPdf(doc.id, `${doc.documentId}.pdf`);
    } catch (err) {
      toast.error(message(err, "The document could not be downloaded."), "Not downloaded");
    } finally {
      setBusy(false);
    }
  }

  async function change(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await (action === "revoke" ? revokeIssuedDocument : replaceIssuedDocument)(doc.id, reason);
      toast.success(action === "revoke" ? "The document was revoked and the student was told." : "A new document was issued and this one was retired.");
      setAction(null);
      setReason("");
      if (action === "replace") navigate(`/document-types/issued/${result.id}`);
      else setDoc(await getMyDocument(doc.id));
    } catch (err) {
      toast.error(message(err, "The change could not be saved."), "Not saved");
    } finally {
      setBusy(false);
    }
  }

  if (error)
    return (
      <div className="cp-page">
        <p className="error-message" role="alert">{error}</p>
        <Link to={admin ? "/document-types" : "/documents?tab=documents"} className="button secondary" style={{ width: "fit-content" }}>Back</Link>
      </div>
    );
  if (!doc) return <div className="cp-page"><p className="cp-note">Loading...</p></div>;

  const [label, tone] = STATE[doc.status];
  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">OFFICIAL DOCUMENT</p>
          <h1>{doc.typeName}</h1>
          <p className="page-description">{doc.documentId}{admin && doc.studentName ? ` · ${doc.studentName} (${doc.studentId})` : ""}</p>
        </div>
        <span className={`dc-state ${tone}`} style={{ alignSelf: "start" }}>{label}</span>
      </div>

      {doc.statusReason && <p className="dc-help dc-warn" role="status">{doc.statusReason}</p>}

      <div className="dc-detail">
        <article className="dc-paper" aria-label="The document">
          <span className="dc-cert-seal" aria-hidden="true"><Award size={22} /></span>
          <small className="dc-cert-kicker">German University in Cairo</small>
          <h2>{doc.title}</h2>
          {doc.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          {doc.table && (
            <table className="dc-paper-table">
              <tbody>
                {doc.table.map((row, i) => (
                  <tr key={i}>
                    {row.map((c, j) => (i === 0 ? <th key={j}>{c}</th> : <td key={j}>{c}</td>))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </article>

        <aside className="dc-section">
          <h3>Details</h3>
          <dl className="dc-facts">
            <div><dt>Document ID</dt><dd>{doc.documentId}</dd></div>
            <div><dt>Issued</dt><dd>{day(doc.issuedAt)}</dd></div>
            <div><dt>{doc.status === "Expired" ? "Expired" : "Valid until"}</dt><dd>{doc.expiresAt ? day(doc.expiresAt) : "Never expires"}</dd></div>
            <div><dt>Issued by</dt><dd>{doc.issuer}</dd></div>
          </dl>
          <div className="dc-qr">
            <img src={doc.qr} alt="QR code to check this document" width="150" height="150" />
            <p className="dc-help">Anyone who scans this sees: {doc.disclosed.map((d) => d.label.toLowerCase()).join(", ") || "only that it is valid"}.</p>
          </div>
          <p className="vf-hash">SHA-256 of the PDF: {doc.pdfHash}</p>
          <div className="dc-actions">
            <button type="button" className="button primary" onClick={download} disabled={busy}>
              <Download size={14} aria-hidden="true" /> {busy ? "Preparing..." : "Download PDF"}
            </button>
            <Link className="button secondary" to={new URL(doc.verifyUrl).pathname}>
              <ShieldCheck size={14} aria-hidden="true" /> Check page
            </Link>
          </div>
          {admin && doc.status === "Active" && !action && (
            <div className="dc-actions">
              <button type="button" className="button secondary" onClick={() => setAction("replace")}>Replace</button>
              <button type="button" className="button secondary" onClick={() => setAction("revoke")}>Revoke</button>
            </div>
          )}
          {admin && action && (
            <form onSubmit={change} className="dc-revoke">
              <label className="dc-help">{action === "revoke" ? "Why is this document revoked? The student will read it." : "Why is it replaced? A new document with a new ID is issued from the current records."}</label>
              <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="At least 5 characters" aria-label="Reason" />
              <div className="dc-actions">
                <button type="submit" className={`button ${action === "revoke" ? "danger" : "primary"}`} disabled={busy || reason.trim().length < 5}>{busy ? "Please wait..." : action === "revoke" ? "Revoke" : "Replace"}</button>
                <button type="button" className="button secondary" onClick={() => { setAction(null); setReason(""); }}>Cancel</button>
              </div>
            </form>
          )}
        </aside>
      </div>
    </div>
  );
}

export default DocumentDetail;
