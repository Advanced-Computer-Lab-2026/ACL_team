import { useState } from "react";
import { Plus, X } from "lucide-react";

const W = 900;
const CX = W / 2;
const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

/*
| The student's planner as a simple map: the target CGPA in the middle, the courses on the left (with their target grade
| and, later, how they went) and the steps on the right. Steps tick off with one tap and the student can add their own.
*/
export default function PlanMap({ target, current, courses, steps, onSteps, busy = false }) {
  const [text, setText] = useState("");
  const rows = Math.max(courses.length, steps.length, 3);
  const H = rows * 62 + 24;
  const CY = H / 2;
  const y = (i, n) => CY + (i - (n - 1) / 2) * 62;
  const done = steps.filter((s) => s.done).length;
  const own = steps.filter((s) => s.own).length;

  const toggle = (i) => onSteps(steps.map((s, k) => (k === i ? { ...s, done: !s.done } : s)));
  const remove = (i) => onSteps(steps.filter((_, k) => k !== i));
  const add = (event) => {
    event.preventDefault();
    const value = text.trim();
    if (!value || own >= 5) return;
    onSteps([...steps, { text: value.slice(0, 120), own: true, done: false }]);
    setText("");
  };

  return (
    <div className="pm">
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Your plan map" className="pm-svg">
        {courses.map((c, i) => <path key={`lc${c.code}`} className="pm-link" d={`M ${CX - 62} ${CY} C ${CX - 140} ${CY}, 280 ${y(i, courses.length)}, 260 ${y(i, courses.length)}`} />)}
        {steps.map((s, i) => <path key={`ls${i}`} className={`pm-link${s.done ? " done" : ""}`} d={`M ${CX + 62} ${CY} C ${CX + 140} ${CY}, ${W - 280} ${y(i, steps.length)}, ${W - 260} ${y(i, steps.length)}`} />)}

        <g className="pm-center">
          <circle cx={CX} cy={CY} r="62" />
          <text x={CX} y={CY - 12} className="pm-cap">Target CGPA</text>
          <text x={CX} y={CY + 16} className="pm-big">{Number(target).toFixed(2)}</text>
          {current != null && <text x={CX} y={CY + 36} className="pm-cap">now {Number(current).toFixed(2)}</text>}
        </g>

        {courses.map((c, i) => (
          <g key={c.code} className={`pm-node course ${c.state}`} transform={`translate(10 ${y(i, courses.length) - 23})`}>
            <rect width="250" height="46" rx="12" />
            <text x="14" y="20" className="pm-t">{c.code} · {c.grade}</text>
            <text x="14" y="36" className="pm-s">{c.note ?? clip(c.name ?? "", 32)}</text>
          </g>
        ))}

        {steps.map((s, i) => (
          <g key={`${s.text}${i}`} className={`pm-node step${s.done ? " done" : ""}`} transform={`translate(${W - 260} ${y(i, steps.length) - 23})`} role="checkbox" aria-checked={s.done} aria-label={s.text} tabIndex={0}
            onClick={() => !busy && toggle(i)} onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (!busy) toggle(i); } }}>
            <rect width="250" height="46" rx="12" />
            <circle cx="22" cy="23" r="9" className="pm-tick" />
            {s.done && <path d="M17 23 l4 4 l8 -9" className="pm-check" />}
            <text x="40" y="20" className="pm-t">{clip(s.text, 30)}</text>
            <text x="40" y="36" className="pm-s">{s.own ? "My step" : s.category ?? "Advisor's step"}</text>
          </g>
        ))}
      </svg>

      <div className="pm-foot">
        <span>{done} of {steps.length} steps done</span>
        <form onSubmit={add} className="pm-add">
          <input value={text} maxLength={120} onChange={(e) => setText(e.target.value)} placeholder={own >= 5 ? "You can add up to 5 steps" : "Add a step of your own"} disabled={own >= 5} aria-label="Add a step of your own" />
          <button type="submit" className="button secondary" disabled={!text.trim() || own >= 5 || busy}><Plus size={15} aria-hidden="true" /> Add</button>
        </form>
      </div>
      {own > 0 && (
        <ul className="pm-own">
          {steps.map((s, i) => s.own && (
            <li key={`${s.text}${i}`}>{s.text}<button type="button" className="button quiet" aria-label={`Remove ${s.text}`} onClick={() => remove(i)}><X size={14} /></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}
