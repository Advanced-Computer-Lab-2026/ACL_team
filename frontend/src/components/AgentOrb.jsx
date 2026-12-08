import { useEffect, useState } from "react";
import { AlertTriangle, CircleCheck, CircleX, WifiOff } from "lucide-react";

import { shortDate } from "./accommodationBits.jsx";

/*
| How an assistant shows its work: a glowing orb with a moving waveform while it is analysing, then a result card
| that settles in with the outcome. The wording depends on what was found, so a good result and a problem never read alike.
*/

export function Orb({ state = "thinking" }) {
  return (
    <span className={`ag-orb ${state}`} aria-hidden="true">
      <i className="b1" />
      <i className="b2" />
      <i className="b3" />
      <span className="ag-wave">
        <u /><u /><u /><u /><u />
      </span>
    </span>
  );
}

const DOC_STEPS = ["Opening the document", "Reading the text", "Looking for the dates", "Looking for the medical stamp", "Checking the signature"];

export function AgentThinking({ agent, steps = DOC_STEPS }) {
  const STEPS = steps;
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 1100);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="ag-panel thinking" role="status" aria-live="polite" style={{ "--agent": agent.color }}>
      <Orb state="thinking" />
      <div>
        <p className="ag-who"><b>{agent.name}</b> · {agent.role}</p>
        <p key={step} className="ag-step">{STEPS[step]}…</p>
      </div>
    </div>
  );
}

const days = (n) => `${n} day${n === 1 ? "" : "s"}`;

// One line of the checklist: good, a warning, or a failure
function Check({ tone, label, children }) {
  const Icon = tone === "ok" ? CircleCheck : tone === "bad" ? CircleX : AlertTriangle;
  return (
    <li className={`ag-check ${tone}`}>
      <Icon size={16} aria-hidden="true" />
      <span><b>{label}</b><small>{children}</small></span>
    </li>
  );
}

// What the analyst found in the medical excuse, for the advisor and the Coordinator
export function ExcuseAnalysis({ analysis: a, approvalBlock, emergency }) {
  const { agent } = a;
  if (a.unavailable) {
    return (
      <div className="ag-panel result off" style={{ "--agent": agent.color }}>
        <Orb state="off" />
        <div className="ag-result">
          <p className="ag-who"><b>{agent.name}</b> · {agent.role}</p>
          <p className="ag-title"><WifiOff size={16} aria-hidden="true" /> Not available right now</p>
          <p className="ag-body">Please read the medical document yourself and decide.</p>
        </div>
      </div>
    );
  }
  const problems = Boolean(approvalBlock);
  const doubts = !problems && (a.issues?.length > 0 || a.matchesStudent === false || a.confidence === "low" || a.signaturePresent === false);
  const tone = problems ? "bad" : doubts ? "warn" : "ok";
  const title = problems ? "Invalid excuse" : doubts ? "Check before deciding" : "The excuse looks valid";

  return (
    <div className={`ag-panel result ${tone}`} role="status" aria-live="polite" style={{ "--agent": agent.color }}>
      <Orb state={tone} />
      <div className="ag-result">
        <p className="ag-who"><b>{agent.name}</b> · {agent.role}</p>
        <p className="ag-title">{title}</p>
        {a.summary && <p className="ag-body">{a.summary}{a.issuer ? ` Issued by ${a.issuer}.` : ""}</p>}
        <ul className="ag-checks">
          <Check tone={a.readable ? "ok" : "bad"} label="Medical document">{a.readable ? "Readable" : "Not readable or not a medical document"}</Check>
          <Check tone={!a.readable ? "bad" : a.stampPresent ? "ok" : "bad"} label="Medical stamp">{a.stampPresent ? a.stampNote || "Stamp found" : "No stamp found"}</Check>
          <Check tone={!a.readable ? "bad" : a.signaturePresent ? "ok" : "warn"} label="Signature">{a.signaturePresent ? "Signed" : "No signature found"}</Check>
          <Check tone={!a.found ? "warn" : emergency && !a.accepted ? "warn" : "ok"} label="Dates in the excuse">
            {a.found ? `${shortDate(a.startDate)} → ${shortDate(a.endDate)} · ${days(a.days)}${a.confidence === "high" ? "" : ` · ${a.confidence} confidence`}` : "No period written in it"}
          </Check>
          {emergency && a.found && (
            <Check tone={a.matchesStudent ? "ok" : "warn"} label="Student's dates">{a.matchesStudent ? "Match the excuse" : "Different from the excuse"}</Check>
          )}
          {emergency && a.found && a.issues?.length > 0 && <Check tone="warn" label="Date rules">{a.issues.join(" ")}</Check>}
        </ul>
      </div>
    </div>
  );
}
