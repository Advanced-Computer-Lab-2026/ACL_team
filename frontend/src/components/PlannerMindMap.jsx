import { useState } from "react";
import { Plus, X } from "lucide-react";

const W = 1000;
const H = 520;
const CX = W / 2;
const CY = H / 2;
const RX = 360;
const RY = 190;
const COLORS = ["#7a2e3a", "#c98a1a", "#2e9d62", "#2f6fb5", "#8a4fa0", "#c0562f", "#1f8a8a", "#a3476a", "#5d7a2e", "#b5572a"];
const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

/*
| "My planner": a mind map the student grows themselves. Their CGPA goal sits in the middle, every goal or target they
| write becomes a coloured branch. Tap a branch when it is achieved, and the ring around the centre fills up.
| Ideas to start from are offered as chips; the map is a private draft and never changes any official record.
*/
export default function PlannerMindMap({ title, value, entries, onChange, ideas = [], busy = false }) {
  const [goal, setGoal] = useState("");
  const [target, setTarget] = useState("");
  const n = entries.length;
  const done = entries.filter((e) => e.done).length;
  const progress = n ? done / n : 0;
  const R = 74;
  const pos = (i) => {
    const angle = (i / Math.max(n, 1)) * Math.PI * 2 - Math.PI / 2;
    return { x: CX + RX * Math.cos(angle), y: CY + RY * Math.sin(angle) };
  };

  const add = (event, preset) => {
    event?.preventDefault();
    const text = (preset?.goal ?? goal).trim();
    if (!text || n >= 10) return;
    onChange([...entries, { goal: text.slice(0, 200), target: (preset?.target ?? target).trim().slice(0, 60), done: false }]);
    if (!preset) { setGoal(""); setTarget(""); }
  };
  const toggle = (i) => onChange(entries.map((e, k) => (k === i ? { ...e, done: !e.done } : e)));
  const remove = (i) => onChange(entries.filter((_, k) => k !== i));
  const free = ideas.filter((idea) => !entries.some((e) => e.goal === idea.goal)).slice(0, 4);

  return (
    <div className="mm">
      <svg viewBox={`0 0 ${W} ${H}`} className="mm-svg" role="group" aria-label="My planner mind map">
        <defs>
          <radialGradient id="mm-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#7a2e3a" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#7a2e3a" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx={CX} cy={CY} rx={RX + 40} ry={RY + 40} fill="url(#mm-glow)" />

        {!n && ["A goal", "A target", "A habit", "A deadline"].map((label, i) => {
          const angle = (i / 4) * Math.PI * 2 - Math.PI / 4;
          const x = CX + RX * Math.cos(angle);
          const y = CY + RY * Math.sin(angle);
          return (
            <g key={label} className="mm-ghost">
              <path d={`M ${CX} ${CY} L ${x} ${y}`} />
              <rect x={x - 80} y={y - 24} width="160" height="48" rx="24" />
              <text x={x} y={y + 5}>+ {label}</text>
            </g>
          );
        })}

        {entries.map((e, i) => {
          const p = pos(i);
          const color = COLORS[i % COLORS.length];
          return <path key={`l${i}`} className={`mm-branch${e.done ? " done" : ""}`} stroke={color} d={`M ${CX} ${CY} Q ${(CX + p.x) / 2 + (p.y - CY) * 0.18} ${(CY + p.y) / 2 - (p.x - CX) * 0.12}, ${p.x} ${p.y}`} />;
        })}

        <g className="mm-center">
          <circle className="mm-pulse" cx={CX} cy={CY} r={R + 10} />
          <circle className="mm-ring-bg" cx={CX} cy={CY} r={R + 6} />
          <circle className="mm-ring" cx={CX} cy={CY} r={R + 6} strokeDasharray={`${2 * Math.PI * (R + 6) * progress} ${2 * Math.PI * (R + 6)}`} transform={`rotate(-90 ${CX} ${CY})`} />
          <circle className="mm-core" cx={CX} cy={CY} r={R} />
          <text x={CX} y={CY - 14} className="mm-cap">{title}</text>
          <text x={CX} y={CY + 18} className="mm-big">{value}</text>
          <text x={CX} y={CY + 40} className="mm-cap">{n ? `${done} of ${n} reached` : "start your map"}</text>
        </g>

        {entries.map((e, i) => {
          const p = pos(i);
          const color = COLORS[i % COLORS.length];
          return (
            <g key={`${e.goal}${i}`} className={`mm-node${e.done ? " done" : ""}`} style={{ "--c": color }} transform={`translate(${p.x - 92} ${p.y - 29})`}>
              <g role="checkbox" aria-checked={e.done} aria-label={`${e.goal}${e.target ? `, target ${e.target}` : ""}`} tabIndex={0} className="mm-hit"
                onClick={() => !busy && toggle(i)} onKeyDown={(ev) => { if (ev.key === " " || ev.key === "Enter") { ev.preventDefault(); if (!busy) toggle(i); } }}>
                <rect width="184" height="58" rx="29" />
                <circle cx="29" cy="29" r="12" className="mm-dot" />
                {e.done && <path d="M23 29 l4 4 l8 -9" className="mm-check" />}
                <text x="50" y={e.target ? 25 : 34} className="mm-t">{clip(e.goal, 19)}</text>
                {e.target && <text x="50" y="43" className="mm-s">Target: {clip(e.target, 16)}</text>}
              </g>
              <g role="button" aria-label={`Remove ${e.goal}`} tabIndex={0} className="mm-x" onClick={() => remove(i)} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); remove(i); } }}>
                <circle cx="170" cy="6" r="10" />
                <path d="M166 2 l8 8 M174 2 l-8 8" />
              </g>
            </g>
          );
        })}
      </svg>

      {!n && <p className="mm-empty">Your map is empty. Write a goal below or tap an idea to grow your first branch.</p>}

      {free.length > 0 && (
        <div className="mm-ideas" aria-label="Ideas">
          <small>Ideas</small>
          {free.map((idea) => <button key={idea.goal} type="button" disabled={n >= 10 || busy} onClick={() => add(null, idea)}><Plus size={13} aria-hidden="true" /> {idea.goal}</button>)}
        </div>
      )}

      <form className="mm-add" onSubmit={add}>
        <input value={goal} maxLength={200} onChange={(e) => setGoal(e.target.value)} placeholder={n >= 10 ? "Your map is full (10 goals)" : "A goal, e.g. Pass MATH 203 with a C"} disabled={n >= 10} aria-label="Goal" />
        <input value={target} maxLength={60} onChange={(e) => setTarget(e.target.value)} placeholder="Target (optional)" disabled={n >= 10} aria-label="Target" className="mm-target" />
        <button type="submit" className="button primary" disabled={!goal.trim() || n >= 10 || busy}><Plus size={15} aria-hidden="true" /> Add branch</button>
      </form>
    </div>
  );
}
