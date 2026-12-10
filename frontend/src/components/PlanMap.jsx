import { useState } from "react";
import { Check, Plus, X } from "lucide-react";

/*
| The student's plan as one plain card: the goal, the grades to aim for, and a checklist of steps.
| Steps tick off with one tap and the student can add a few of their own.
*/
export default function PlanMap({ target, current, courses, steps, onSteps, busy = false }) {
  const [text, setText] = useState("");
  const own = steps.filter((s) => s.own).length;
  const done = steps.filter((s) => s.done).length;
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
      <div className="pm-goal">
        <small>Your goal</small>
        <strong>CGPA {Number(target).toFixed(2)}</strong>
        <span>You are at {Number(current).toFixed(2)} now. Lower is better.</span>
      </div>

      <div className="pm-block">
        <h3>Grades to aim for</h3>
        <ul className="pm-grades">
          {courses.map((c) => (
            <li key={c.code} className={c.state}>
              <span><b>{c.code}</b> {c.name}</span>
              <em>{c.note ?? c.grade}</em>
            </li>
          ))}
        </ul>
      </div>

      <div className="pm-block">
        <h3>What to do <small>{done} of {steps.length} done</small></h3>
        <ul className="pm-steps">
          {steps.map((s, i) => (
            <li key={`${s.text}${i}`} className={s.done ? "done" : ""}>
              <button type="button" className="pm-check-btn" role="checkbox" aria-checked={s.done} disabled={busy} onClick={() => toggle(i)}>
                <span className="pm-box">{s.done && <Check size={14} aria-hidden="true" />}</span>
                <span>{s.text}</span>
              </button>
              {s.own && <button type="button" className="button quiet" aria-label={`Remove ${s.text}`} onClick={() => remove(i)}><X size={14} /></button>}
            </li>
          ))}
        </ul>
        <form onSubmit={add} className="pm-add">
          <input value={text} maxLength={120} onChange={(e) => setText(e.target.value)} placeholder={own >= 5 ? "You can add up to 5 steps" : "Add a step of your own"} disabled={own >= 5} aria-label="Add a step of your own" />
          <button type="submit" className="button secondary" disabled={!text.trim() || own >= 5 || busy}><Plus size={15} aria-hidden="true" /> Add</button>
        </form>
      </div>
    </div>
  );
}
