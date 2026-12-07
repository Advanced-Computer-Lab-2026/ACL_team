import { CertCard } from "./CertCard.jsx";
import { CalendarRange, Hourglass, Sparkles } from "lucide-react";

export const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
export const shortDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const STATE = {
  Pending: { label: "Pending", tone: "wait" },
  Active: { label: "Active", tone: "ok" },
  Approved: { label: "Approved", tone: "ok" },
  Ended: { label: "Ended", tone: "wait" },
  Rejected: { label: "Rejected", tone: "bad" },
  Cancelled: { label: "Cancelled", tone: "bad" },
};

const SHORT = { "Mobility aid (wheelchair, crutches, walker)": "Mobility aid", "Injury or surgery": "Injury or surgery", "Chronic condition": "Chronic condition", "Other medical reason": "Other reason" };
const period = (r) => {
  if (r.kind === "planned") return "Whole term";
  const a = new Date(r.startDate);
  const b = new Date(r.endDate);
  const f = (d, year) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });
  return `${f(a)} – ${f(b, a.getFullYear() !== b.getFullYear() || b.getFullYear() !== new Date().getFullYear())}`;
};

// Two chips of the same size: where the request stands, and what it covers
export function ArrangementCard({ r, to, kicker }) {
  const s = STATE[r.shownStatus] ?? STATE.Pending;
  const status = r.status === "Pending" ? (r.awaiting === "coordinator" ? "Coordinator" : "Advisor") : s.label;
  return (
    <CertCard
      to={to}
      typeKey="accommodation"
      title={r.kind === "emergency" ? "Emergency" : "Planned"}
      kicker={kicker ?? "Special arrangements"}
      state={["Rejected", "Cancelled"].includes(r.shownStatus) ? "stopped" : r.shownStatus === "Ended" ? "muted" : ""}
      lines={[SHORT[r.condition] ?? r.condition]}
      equalFacts
      facts={[{ icon: Hourglass, text: status, tone: r.status === "Pending" ? "wait" : s.tone }, { icon: CalendarRange, text: period(r) }]}
      label={`Open request ${r.requestId}`}
    />
  );
}

// Every assistant shows under its own name and job, so people always know who is helping
export function AgentNote({ agent, tone = "info", children }) {
  return (
    <div className={`ag-note ${tone}`} style={{ "--agent": agent.color }}>
      <span className="ag-avatar" aria-hidden="true">{agent.name[0]}</span>
      <div>
        <p className="ag-who"><b>{agent.name}</b> · {agent.role} <Sparkles size={12} aria-hidden="true" /></p>
        <div className="ag-say">{children}</div>
      </div>
    </div>
  );
}
