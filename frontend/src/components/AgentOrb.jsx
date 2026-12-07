import { useEffect, useState } from "react";
import { AlertTriangle, CalendarCheck, CircleCheck, CircleX, WifiOff } from "lucide-react";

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

const STEPS = ["Opening the document", "Reading the text", "Looking for the dates", "Checking them against the rules"];

export function AgentThinking({ agent }) {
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

// result: what the server returned from reading the excuse
export function AgentResult({ result }) {
  const { agent } = result;
  let tone = "ok";
  let Icon = CircleCheck;
  let title;
  let body;

  if (result.unavailable) {
    tone = "off";
    Icon = WifiOff;
    title = "Not available right now";
    body = "Enter the dates from your excuse yourself and carry on.";
  } else if (!result.readable) {
    tone = "bad";
    Icon = CircleX;
    title = "This does not look like a medical excuse";
    body = "The file is not readable or is not a medical document. Upload a clearer copy.";
  } else if (!result.found) {
    tone = "warn";
    Icon = AlertTriangle;
    title = "I could not find the dates";
    body = "The excuse is readable but no period is written in it. Enter the dates yourself or upload another copy.";
  } else if (!result.accepted) {
    tone = "warn";
    Icon = AlertTriangle;
    title = "These dates cannot be accepted";
    body = null;
  } else {
    title = result.confidence === "high" ? "Dates confirmed" : "Dates found, please double-check";
    body = result.confidence === "high"
      ? `The excuse is clear and the period fits the rules. ${result.summary}`
      : `I had to work some of this out, so check the dates against your document. ${result.summary}`;
  }

  return (
    <div className={`ag-panel result ${tone}`} role="status" aria-live="polite" style={{ "--agent": agent.color }}>
      <Orb state={tone} />
      <div className="ag-result">
        <p className="ag-who"><b>{agent.name}</b> · {agent.role}</p>
        <p className="ag-title"><Icon size={16} aria-hidden="true" /> {title}</p>
        {result.found && (
          <p className="ag-range">
            <CalendarCheck size={15} aria-hidden="true" />
            <b>{shortDate(result.startDate)}</b> <span>→</span> <b>{shortDate(result.endDate)}</b>
            <em>{days(result.days)}</em>
          </p>
        )}
        {result.found && !result.accepted && (
          <ul className="ag-issues">
            {result.issues.map((i) => <li key={i}>{i}</li>)}
          </ul>
        )}
        {body && <p className="ag-body">{body}</p>}
        {result.found && !result.accepted && <p className="ag-body">Change the dates below or upload a different excuse.</p>}
      </div>
    </div>
  );
}
