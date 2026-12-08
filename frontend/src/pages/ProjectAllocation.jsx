import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Clock3, Lock, Minus, Pencil, Plus, Search, Trash2, X } from "lucide-react";

import {
  closeRound,
  createRound,
  getAudit,
  getCurrentRound,
  getSupervisors,
  getTopics,
  openRound,
  setTopicStatus,
  updateRound,
  updateTopic,
} from "../services/projectAllocationService.js";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import "../styles/project-allocation.css";

/*
| Bachelor-project allocation (Milestone 3, feature 1), steps 1 and 2.
| The Coordinator sets up a round and opens topics from the stored catalogue for it; the Administrator can look.
*/

const ROUND_STEPS = ["Draft", "Open", "Closed", "Allocated", "Published"];
const GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D"];
const PROGRAMS = ["CS", "DMET"];

// There is one way students are placed, so there is nothing to choose: the best total of everyone's rankings,
// with a higher GPA giving a student more weight when two of them compete for the last seat
const METHOD = [
  ["Rankings become points", "A first choice is worth the most points, the last choice the fewest."],
  ["Best total wins", "The engine finds the placement where everyone together gets the most points, not just the first students in line."],
  ["GPA breaks the competition", "When two students compete for the last seat, the higher GPA counts for more. A tie goes to the earlier ranking."],
];

// One colour per area, picked from the name so an area is the same colour everywhere
const HUES = [352, 28, 150, 215, 270, 190, 330, 95];
function areaHue(area, areas) {
  const index = Math.max(areas.indexOf(area), 0);
  return HUES[index % HUES.length];
}

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;

const pad = (n) => String(n).padStart(2, "0");
function toLocalInput(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const dayAfter = (days, hour) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return toLocalInput(d);
};
const formatDate = (iso) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/* ---------------------------------------------------------------------------------------------- round */

function RoundForm({ round, onSaved, onCancel }) {
  const toast = useToast();
  const editing = Boolean(round);
  const locked = round?.status === "Open"; // while students rank, only the closing date can change

  const [name, setName] = useState(round?.name ?? "Bachelor Projects 2026/2027");
  const [opensAt, setOpensAt] = useState(round ? toLocalInput(round.opensAt) : dayAfter(1, 9));
  const [closesAt, setClosesAt] = useState(round ? toLocalInput(round.closesAt) : dayAfter(15, 23));
  const [maxChoices, setMaxChoices] = useState(round?.maxChoices ?? 5);
  const [programs, setPrograms] = useState(round?.eligibility.programs ?? PROGRAMS);
  const [requireBachelorEligible, setRequire] = useState(round?.eligibility.requireBachelorEligible ?? true);
  const [busy, setBusy] = useState(false);

  // When a round is created the Coordinator also picks which stored topics are offered in it
  const [catalogue, setCatalogue] = useState([]);
  const [picked, setPicked] = useState(new Set());
  useEffect(() => {
    if (editing) return;
    getTopics().then(({ topics }) => {
      setCatalogue(topics);
      setPicked(new Set(topics.map((x) => x.id)));
    }).catch(() => {});
  }, [editing]);

  const togglePicked = (id) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleProgram = (p) => setPrograms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);

    const data = {
      name,
      opensAt: new Date(opensAt).toISOString(),
      closesAt: new Date(closesAt).toISOString(),
      maxChoices: Number(maxChoices),
      programs,
      requireBachelorEligible,
    };

    try {
      const saved = editing
        ? await updateRound(round.id, locked ? { closesAt: data.closesAt } : data)
        : await createRound(data);

      if (editing) {
        toast.success("Round updated.");
      } else {
        // Open the chosen topics for the new round; a supervisor who would go over their maximum is reported
        let opened = 0;
        const refused = [];
        for (const topic of catalogue.filter((x) => picked.has(x.id))) {
          try {
            await setTopicStatus(topic.id, "Open");
            opened += 1;
          } catch (err) {
            refused.push(`${topic.title}: ${message(err, "not opened")}`);
          }
        }
        toast.success(`Round created with ${opened} topic${opened === 1 ? "" : "s"} open.`);
        if (refused.length) toast.error(refused.join(" · "), "Some topics were not opened");
      }
      onSaved(saved);
    } catch (err) {
      toast.error(message(err, "The round could not be saved."), "Not saved");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="pa-roundform" onSubmit={submit}>
      <div className="pa-formgrid">
        <label>
          <span>Round name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} disabled={locked} maxLength={80} required />
        </label>
        <label>
          <span>Opens</span>
          <input type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} disabled={locked} required />
        </label>
        <label>
          <span>Closes</span>
          <input type="datetime-local" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} required />
        </label>
        <label>
          <span>Choices per student</span>
          <select value={maxChoices} onChange={(e) => setMaxChoices(e.target.value)} disabled={locked}>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!editing && (
        <ol className="pa-flow" aria-label="How a round works">
          <li><b>1</b><span>Create the round and pick the topics offered</span></li>
          <li><b>2</b><span>Open it: students see the topics that fit their grades and rank them</span></li>
          <li><b>3</b><span>Close it, run the allocation, check the result</span></li>
          <li><b>4</b><span>Publish: every student sees their project</span></li>
        </ol>
      )}

      <div className="pa-who">
        <span>Who can take part</span>
        {PROGRAMS.map((p) => (
          <button key={p} type="button" className={`pa-chip${programs.includes(p) ? " on" : ""}`} disabled={locked} onClick={() => toggleProgram(p)}>
            {programs.includes(p) && <Check size={13} aria-hidden="true" />} {p}
          </button>
        ))}
        <button type="button" className={`pa-chip${requireBachelorEligible ? " on" : ""}`} disabled={locked} onClick={() => setRequire((v) => !v)}>
          {requireBachelorEligible && <Check size={13} aria-hidden="true" />} Bachelor-project eligible only
        </button>
      </div>

      {!editing && (
        <div className="pa-pick">
          <div className="pa-pick-head">
            <span>Topics offered in this round</span>
            <small>{picked.size} of {catalogue.length} selected</small>
            <button type="button" className="pa-link" onClick={() => setPicked(new Set(catalogue.map((x) => x.id)))}>All</button>
            <button type="button" className="pa-link" onClick={() => setPicked(new Set())}>None</button>
          </div>
          {Object.entries(
            catalogue.reduce((groups, topic) => {
              const key = topic.supervisor?.name ?? "No supervisor";
              (groups[key] ??= []).push(topic);
              return groups;
            }, {}),
          ).map(([supervisor, items]) => (
            <div key={supervisor} className="pa-pick-group">
              <h4>{supervisor}</h4>
              {items.map((topic) => (
                <label key={topic.id} className={`pa-pick-item${picked.has(topic.id) ? " on" : ""}`}>
                  <input type="checkbox" checked={picked.has(topic.id)} onChange={() => togglePicked(topic.id)} />
                  <div>
                    <strong>{topic.title}</strong>
                    <small>{topic.area} · {topic.capacity} seat{topic.capacity === 1 ? "" : "s"} · {topic.difficulty}</small>
                    <p>{topic.description}</p>
                  </div>
                </label>
              ))}
            </div>
          ))}
          {catalogue.length === 0 && <p className="pa-hint">The topic catalogue is empty. Run <code>npm run seed:projects</code> in the backend.</p>}
        </div>
      )}

      <div className="pa-formactions">
        {onCancel && (
          <button type="button" className="button secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="button primary" disabled={busy || programs.length === 0}>
          {busy ? "Saving..." : editing ? "Save changes" : "Create round"}
        </button>
      </div>
    </form>
  );
}

function RoundPanel({ round, canEdit, onChange }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!round) {
    return (
      <section className="pa-card pa-empty-round">
        <div>
          <h2>No allocation round yet</h2>
          <p>{canEdit ? "Create a round to choose when students can rank topics, how many choices they get and how the allocation will work." : "The Coordinator has not created a round yet."}</p>
        </div>
        {canEdit && <RoundForm onSaved={onChange} />}
      </section>
    );
  }

  const step = ROUND_STEPS.indexOf(round.status);

  async function toggle() {
    const opening = round.status === "Draft";

    const ok = await confirm({
      title: opening ? "Open this round to students?" : "Close this round?",
      message: opening
        ? `Students will be able to rank up to ${round.maxChoices} of the ${round.openTopics} open topics. Topics and the number of choices can no longer change once it is open.`
        : "Rankings will be locked. Students can no longer change their choices.",
      confirmLabel: opening ? "Open round" : "Close round",
      tone: opening ? "approve" : "danger",
    });
    if (!ok) return;

    setBusy(true);
    try {
      const next = opening ? await openRound(round.id) : await closeRound(round.id);
      toast.success(opening ? "The round is open." : "The round is closed.");
      onChange({ ...round, ...next });
    } catch (err) {
      toast.error(message(err, "That could not be done."), "Not done");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="pa-card pa-round">
      <header>
        <div>
          <p className="pa-kicker">Current round</p>
          <h2>{round.name}</h2>
        </div>

        {canEdit && ["Draft", "Open"].includes(round.status) && !editing && (
          <div className="pa-roundactions">
            <button type="button" className="button secondary" onClick={() => setEditing(true)}>
              <Pencil size={15} aria-hidden="true" /> Edit
            </button>
            <button type="button" className={`button ${round.status === "Draft" ? "primary" : "reject"}`} disabled={busy || (round.status === "Draft" && round.openTopics === 0)} onClick={toggle}>
              {round.status === "Draft" ? "Open to students" : "Close round"}
            </button>
          </div>
        )}
      </header>

      <ol className="pa-steps" aria-label="Round progress">
        {ROUND_STEPS.map((s, i) => (
          <li key={s} className={i < step ? "done" : i === step ? "now" : ""}>
            <span>{i < step ? <Check size={13} aria-hidden="true" /> : i + 1}</span>
            {s}
          </li>
        ))}
      </ol>

      {editing ? (
        <RoundForm
          round={round}
          onCancel={() => setEditing(false)}
          onSaved={(saved) => {
            setEditing(false);
            onChange({ ...round, ...saved });
          }}
        />
      ) : (
        <>
          <dl className="pa-facts">
            <div>
              <dt>Opens</dt>
              <dd>{formatDate(round.opensAt)}</dd>
            </div>
            <div>
              <dt>Closes</dt>
              <dd>{formatDate(round.closesAt)}</dd>
            </div>
            <div>
              <dt>Choices per student</dt>
              <dd>{round.maxChoices}</dd>
            </div>
            <div>
              <dt>How students are placed</dt>
              <dd>GPA-weighted best match</dd>
            </div>
            <div>
              <dt>Open topics</dt>
              <dd>{round.openTopics ?? 0}</dd>
            </div>
            <div>
              <dt>Who takes part</dt>
              <dd>
                {round.eligibility.programs.join(" and ")}
                {round.eligibility.requireBachelorEligible ? ", bachelor-eligible" : ""}
              </dd>
            </div>
          </dl>

          <ol className="pa-method" aria-label="How the allocation works">
            {METHOD.map(([title, text], i) => (
              <li key={title}>
                <span>{i + 1}</span>
                <div>
                  <strong>{title}</strong>
                  <small>{text}</small>
                </div>
              </li>
            ))}
          </ol>

          {round.status === "Draft" && round.openTopics === 0 && canEdit && <p className="pa-hint">Open at least one topic below, then open the round to students.</p>}
        </>
      )}
    </section>
  );
}

/* --------------------------------------------------------------------------------------- eligibility */

function EligibilityModal({ topic, onClose, onSaved }) {
  const toast = useToast();
  const [courses, setCourses] = useState(topic.requiredCourses.map((c) => ({ ...c })));
  const [code, setCode] = useState("");
  const [minGpa, setMinGpa] = useState(topic.minGpa);
  const [programs, setPrograms] = useState(topic.programs);
  const [busy, setBusy] = useState(false);

  const addCourse = () => {
    const clean = code.trim().toUpperCase();
    if (!clean || courses.some((c) => c.courseCode === clean)) return;
    setCourses((cur) => [...cur, { courseCode: clean, minGrade: "C" }]);
    setCode("");
  };

  async function save() {
    setBusy(true);
    try {
      const saved = await updateTopic(topic.id, { requiredCourses: courses, minGpa: Number(minGpa), programs });
      toast.success("Eligibility saved.");
      onSaved(saved);
    } catch (err) {
      toast.error(message(err, "The rule could not be saved."), "Not saved");
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="pa-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pa-modal" role="dialog" aria-modal="true" aria-label={`Eligibility for ${topic.title}`}>
        <header>
          <div>
            <p className="pa-kicker">Eligibility rule</p>
            <h3>{topic.title}</h3>
          </div>
          <button type="button" className="icon-action" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </header>

        <h4>Courses a student must have passed</h4>
        <ul className="pa-reqlist">
          {courses.length === 0 && <li className="pa-none">No course is required.</li>}
          {courses.map((c) => (
            <li key={c.courseCode}>
              <strong>{c.courseCode}</strong>
              <label>
                minimum grade
                <select value={c.minGrade} onChange={(e) => setCourses((cur) => cur.map((x) => (x.courseCode === c.courseCode ? { ...x, minGrade: e.target.value } : x)))}>
                  {GRADES.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </label>
              <button type="button" className="icon-action" aria-label={`Remove ${c.courseCode}`} onClick={() => setCourses((cur) => cur.filter((x) => x.courseCode !== c.courseCode))}>
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>

        <div className="pa-addcourse">
          <input value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCourse())} placeholder="Course code, for example CSEN 703" aria-label="Course code" />
          <button type="button" className="button secondary" onClick={addCourse}>
            <Plus size={15} aria-hidden="true" /> Add course
          </button>
        </div>

        <div className="pa-twocol">
          <label>
            <span>Minimum GPA</span>
            <input type="number" min="0" max="4" step="0.1" value={minGpa} onChange={(e) => setMinGpa(e.target.value)} />
          </label>
          <div>
            <span>Programs</span>
            <div className="pa-who">
              {PROGRAMS.map((p) => (
                <button key={p} type="button" className={`pa-chip${programs.includes(p) ? " on" : ""}`} onClick={() => setPrograms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]))}>
                  {programs.includes(p) && <Check size={13} aria-hidden="true" />} {p}
                </button>
              ))}
            </div>
          </div>
        </div>

        <footer>
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="button primary" disabled={busy || programs.length === 0} onClick={save}>
            {busy ? "Saving..." : "Save rule"}
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}

/* ------------------------------------------------------------------------------------------ topics */

function TopicCard({ topic, hue, canEdit, roundOpenable, roundLocked, onChanged, onEditRule }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const open = topic.status === "Open";

  async function run(work, success) {
    setBusy(true);
    try {
      const saved = await work();
      if (success) toast.success(success);
      onChanged(saved);
    } catch (err) {
      toast.error(message(err, "That could not be done."), "Not done");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`pa-topic${open ? " open" : ""}`} style={{ "--area": `${hue}` }}>
      <div className="pa-topic-top">
        <span className="pa-area">{topic.area}</span>
        <span className={`pa-level level-${topic.difficulty.toLowerCase()}`}>{topic.difficulty}</span>
      </div>

      <h3>{topic.title}</h3>
      <p className="pa-sup">
        {topic.supervisor?.name} <small>{topic.supervisor?.department}</small>
      </p>

      <p className={`pa-desc${expanded ? " full" : ""}`}>{topic.description}</p>
      <button type="button" className="pa-more" onClick={() => setExpanded((v) => !v)}>
        {expanded ? "Show less" : "Read more"}
      </button>

      <ul className="pa-tags">
        {topic.tags.slice(1).map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>

      <div className="pa-rule">
        <span className="pa-rulehead">Eligibility</span>
        <ul>
          {topic.requiredCourses.map((c) => (
            <li key={c.courseCode}>
              {c.courseCode} <b>{c.minGrade}</b>
            </li>
          ))}
          {topic.minGpa > 0 && <li>GPA {topic.minGpa.toFixed(1)}+</li>}
          <li>{topic.programs.join(" / ")}</li>
          {topic.requiredCourses.length === 0 && topic.minGpa === 0 && <li className="pa-none">No extra requirement</li>}
        </ul>
        {canEdit && !roundLocked && (
          <button type="button" className="pa-linkbtn" onClick={() => onEditRule(topic)}>
            Edit rule
          </button>
        )}
      </div>

      <footer>
        <div className="pa-stepper" aria-label={`Capacity of ${topic.title}`}>
          <button type="button" aria-label="Fewer seats" disabled={!canEdit || roundLocked || busy || topic.capacity <= 1} onClick={() => run(() => updateTopic(topic.id, { capacity: topic.capacity - 1 }))}>
            <Minus size={14} />
          </button>
          <span>
            <b>{topic.capacity}</b> {topic.capacity === 1 ? "seat" : "seats"}
          </span>
          <button type="button" aria-label="More seats" disabled={!canEdit || roundLocked || busy || topic.capacity >= 10} onClick={() => run(() => updateTopic(topic.id, { capacity: topic.capacity + 1 }))}>
            <Plus size={14} />
          </button>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={open}
          className={`pa-switch${open ? " on" : ""}`}
          disabled={!canEdit || busy || (!open && !roundOpenable) || (open && roundLocked)}
          title={!open && !roundOpenable ? "Create a round first" : undefined}
          onClick={() => run(() => setTopicStatus(topic.id, open ? "Closed" : "Open"), open ? `"${topic.title}" is closed.` : `"${topic.title}" is open for students.`)}
        >
          <i />
          {open ? (roundLocked ? <Lock size={13} aria-hidden="true" /> : null) : null}
          {open ? "Open" : "Closed"}
        </button>
      </footer>
    </article>
  );
}

function TopicsTab({ canEdit, round, reloadRound }) {
  const [data, setData] = useState({ topics: [], areas: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [area, setArea] = useState("");
  const [supervisor, setSupervisor] = useState("");
  const [status, setStatus] = useState("");
  const [ruleFor, setRuleFor] = useState(null);

  const load = useCallback(async () => {
    try {
      setError("");
      setData(await getTopics());
    } catch (err) {
      setError(message(err, "The topics could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const supervisors = useMemo(() => {
    const map = new Map();
    data.topics.forEach((t) => t.supervisor && map.set(t.supervisor.id, t.supervisor.name));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data.topics]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();

    return data.topics.filter(
      (t) =>
        (!area || t.area === area) &&
        (!supervisor || t.supervisor?.id === supervisor) &&
        (!status || t.status === status) &&
        (!needle || `${t.title} ${t.description} ${t.tags.join(" ")} ${t.supervisor?.name ?? ""}`.toLowerCase().includes(needle))
    );
  }, [data.topics, q, area, supervisor, status]);

  const openSeats = data.topics.filter((t) => t.status === "Open").reduce((sum, t) => sum + t.capacity, 0);
  const openCount = data.topics.filter((t) => t.status === "Open").length;
  const roundLocked = Boolean(round && !["Draft", "Open"].includes(round.status));

  function replace(saved) {
    setData((cur) => ({ ...cur, topics: cur.topics.map((t) => (t.id === saved.id ? { ...t, ...saved } : t)) }));
    reloadRound();
  }

  return (
    <>
      <div className="pa-toolbar">
        <div className="search-field">
          <Search size={17} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search topics, supervisors or tags..." aria-label="Search topics" />
        </div>

        <select value={supervisor} onChange={(e) => setSupervisor(e.target.value)} aria-label="Supervisor">
          <option value="">All supervisors</option>
          {supervisors.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>

        <div className="sh-segment" role="group" aria-label="Status">
          {[["", "All"], ["Open", "Open"], ["Closed", "Closed"]].map(([value, label]) => (
            <button key={label} type="button" className={status === value ? "on" : ""} aria-pressed={status === value} onClick={() => setStatus(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="pa-areas" role="group" aria-label="Area">
        <button type="button" className={!area ? "on" : ""} aria-pressed={!area} onClick={() => setArea("")}>
          All areas
        </button>
        {data.areas.map((a) => (
          <button key={a} type="button" className={area === a ? "on" : ""} aria-pressed={area === a} style={{ "--area": areaHue(a, data.areas) }} onClick={() => setArea(area === a ? "" : a)}>
            <i /> {a}
          </button>
        ))}
      </div>

      <p className="pa-count">
        {shown.length} of {data.topics.length} topics · <b>{openCount}</b> open for the round · <b>{openSeats}</b> seats open
      </p>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {loading && <p className="pa-state">Loading the catalogue...</p>}
      {!loading && !error && shown.length === 0 && <p className="pa-state">No topic matches these filters.</p>}

      <div className="pa-grid">
        {shown.map((t) => (
          <TopicCard
            key={t.id}
            topic={t}
            hue={areaHue(t.area, data.areas)}
            canEdit={canEdit}
            roundOpenable={Boolean(round && ["Draft", "Open"].includes(round.status))}
            roundLocked={roundLocked}
            onChanged={replace}
            onEditRule={setRuleFor}
          />
        ))}
      </div>

      {ruleFor && (
        <EligibilityModal
          topic={ruleFor}
          onClose={() => setRuleFor(null)}
          onSaved={(saved) => {
            replace(saved);
            setRuleFor(null);
          }}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------------- supervisors and activity */

function SupervisorsTab({ version }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getSupervisors().then(setData).catch((err) => setError(message(err, "The supervisors could not be loaded.")));
  }, [version]);

  if (error) return <p className="error-message">{error}</p>;
  if (!data) return <p className="pa-state">Loading the supervisors...</p>;

  return (
    <>
      <p className="pa-count">{data.round ? `Seats open in "${data.round.name}" against each supervisor's maximum.` : "Create a round to see how many seats each supervisor offers."}</p>
      <div className="pa-grid pa-supgrid">
        {data.supervisors.map((s) => {
          const share = Math.min(s.openSeats / s.maxStudents, 1);

          return (
            <article key={s.id} className="pa-sup-card">
              <div className="pa-avatar" aria-hidden="true">
                {s.name.replace(/^(Dr\.|Prof\.)\s*/, "").slice(0, 1)}
              </div>
              <h3>{s.name}</h3>
              <p className="pa-sup">
                <small>{s.department}</small>
              </p>
              <ul className="pa-tags">
                {s.researchAreas.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
              <p className="pa-office">
                <Clock3 size={14} aria-hidden="true" /> {s.officeHours || "By appointment"}
              </p>

              <div className="pa-load">
                <div className="pa-loadbar" role="img" aria-label={`${s.openSeats} of ${s.maxStudents} seats open`}>
                  <i className={share >= 1 ? "full" : share >= 0.75 ? "high" : ""} style={{ width: `${share * 100}%` }} />
                </div>
                <span>
                  <b>{s.openSeats}</b> of {s.maxStudents} seats · {s.openTopics} of {s.topicCount} topics open
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

function ActivityTab({ version }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getAudit().then(setEntries).catch((err) => setError(message(err, "The activity could not be loaded.")));
  }, [version]);

  if (error) return <p className="error-message">{error}</p>;
  if (!entries) return <p className="pa-state">Loading the activity...</p>;
  if (entries.length === 0) return <p className="pa-state">Nothing has changed yet. Every change to a round or a topic appears here.</p>;

  return (
    <ol className="pa-timeline">
      {entries.map((e) => (
        <li key={e.id}>
          <span className="pa-dot" aria-hidden="true" />
          <div>
            <strong>{e.summary}</strong>
            <small>
              {e.actor?.name ?? "Someone"} · {formatDate(e.at)}
            </small>
          </div>
        </li>
      ))}
    </ol>
  );
}

/* -------------------------------------------------------------------------------------------- page */

function ProjectAllocation() {
  const { user } = useAuth();
  const canEdit = user?.role === "coordinator";

  const [round, setRound] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("topics");
  const [version, setVersion] = useState(0); // bumps when something changed, so the other tabs refresh

  const reloadRound = useCallback(async () => {
    try {
      setRound(await getCurrentRound());
      setVersion((v) => v + 1);
    } catch (err) {
      setError(message(err, "The round could not be loaded."));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    reloadRound();
  }, [reloadRound]);

  return (
    <div className="pa-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{canEdit ? "COORDINATOR" : "ADMINISTRATOR"} · BACHELOR PROJECTS</p>
          <h1>Project allocation</h1>
          <p className="page-description">Set up a round, open topics from the catalogue and let students rank them.</p>
        </div>
      </div>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}

      {loaded && <RoundPanel round={round} canEdit={canEdit} onChange={() => reloadRound()} />}

      <div className="template-tabs" role="tablist">
        {[["topics", "Topics"], ["supervisors", "Supervisors"], ["activity", "Activity"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "topics" && <TopicsTab canEdit={canEdit} round={round} reloadRound={reloadRound} />}
      {tab === "supervisors" && <SupervisorsTab version={version} />}
      {tab === "activity" && <ActivityTab version={version} />}
    </div>
  );
}

export default ProjectAllocation;
