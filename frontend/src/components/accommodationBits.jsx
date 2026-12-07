import { CertCard } from "./CertCard.jsx";
import { CalendarRange, Sparkles } from "lucide-react";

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

export function ArrangementCard({ r, to, kicker }) {
  const s = STATE[r.shownStatus] ?? STATE.Pending;
  return (
    <CertCard
      to={to}
      typeKey="accommodation"
      title={r.kind === "emergency" ? "Emergency arrangement" : "Planned arrangement"}
      kicker={kicker ?? "Special arrangements"}
      state={["Rejected", "Cancelled"].includes(r.shownStatus) ? "stopped" : r.shownStatus === "Ended" ? "muted" : ""}
      ribbon={{ label: r.status === "Pending" ? `With ${r.awaiting === "coordinator" ? "Coordinator" : "advisor"}` : s.label, tone: s.tone }}
      lines={[r.condition]}
      facts={[{ icon: CalendarRange, text: r.kind === "planned" ? "Whole term" : `${shortDate(r.startDate)} – ${shortDate(r.endDate)}` }]}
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
