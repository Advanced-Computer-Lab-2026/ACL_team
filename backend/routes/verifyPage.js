import { Router } from "express";

import { verifyDocument } from "../services/documentIssueService.js";

/*
| The page a phone opens after scanning the QR code on an official document. It is served by the backend itself, so
| it works from any device that can reach the backend (for example through a public address) without the web app.
| It shows the same answer as the check inside the app: genuine, expired, revoked or replaced, and only what the
| document type allows.
*/
const router = Router();
const hits = new Map();

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const VERDICT = {
  active: ["#1f7a49", "#e3f3ea", "Genuine and valid", "The university issued this document and it is still valid."],
  expired: ["#8a5a0a", "#fbefd9", "Genuine, but expired", "The university issued this document, but it is no longer valid."],
  revoked: ["#b3302c", "#f8e1e0", "Revoked", "The university withdrew this document. Do not accept it."],
  replaced: ["#8a5a0a", "#fbefd9", "Replaced by a newer document", "Ask its holder for the current one."],
  invalid: ["#b3302c", "#f8e1e0", "Not found", "No document matches this code. It may be forged or mistyped."],
};

function page(result) {
  const [color, bg, title, text] = VERDICT[result.state] ?? VERDICT.invalid;
  const rows = result.state === "invalid" ? [] : [["Document", result.typeName], ["Document ID", result.documentId], ...result.disclosed.map((d) => [d.label, d.value]), ...(result.replacedBy ? [["Replaced by", result.replacedBy]] : [])];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Document check - GUC</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#f6f1ec;color:#2a1a1a;display:grid;place-items:start center;padding:24px 14px}
main{width:min(520px,100%);background:#fff;border:1px solid #e3d8cc;border-radius:18px;padding:22px;display:grid;gap:14px}
.brand{text-align:center;color:#6b1f2a;font-weight:800}.v{border-radius:14px;padding:16px;text-align:center;background:${bg};color:${color}}
.v h1{margin:0 0 4px;font-size:1.4rem}.v p{margin:0;font-size:.92rem}dl{margin:0;display:grid;gap:6px}
dl div{display:flex;justify-content:space-between;gap:12px;padding-bottom:5px;border-bottom:1px solid #eee;font-size:.92rem}dt{color:#7a6a6a}dd{margin:0;font-weight:700;text-align:right}
.h{word-break:break-all;font-size:.72rem;color:#7a6a6a}</style></head><body><main>
<div class="brand">German University in Cairo &middot; Document check</div>
<div class="v" role="status"><h1>${esc(title)}</h1><p>${esc(text)}</p></div>
${rows.length ? `<dl>${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
${result.pdfHash ? `<p class="h">Fingerprint (SHA-256) of the issued PDF: ${esc(result.pdfHash)}. A copy that was altered will not match it.</p>` : ""}
</main></body></html>`;
}

router.get("/:code", async (req, res) => {
  const now = Date.now();
  const recent = (hits.get(req.ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(req.ip, recent);
  if (recent.length > 40) return res.status(429).send("Too many checks. Wait a minute and try again.");
  try {
    res.set({ "Cache-Control": "no-store", "Content-Type": "text/html; charset=utf-8" });
    return res.send(page(await verifyDocument(req.params.code, { source: "qr" })));
  } catch (error) {
    console.error("Verify page error:", error);
    return res.status(500).send("The check could not be done. Try again.");
  }
});

export default router;
