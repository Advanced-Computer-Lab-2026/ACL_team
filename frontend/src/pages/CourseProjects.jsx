import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarClock, Lock, LockOpen, Pencil, Plus, ShieldCheck, Timer, Users, X } from "lucide-react";

import {
  closeProject,
  createProject,
  getProjectAudit,
  getProjectCourses,
  getProjects,
  openProject,
  updateProject,
} from "../services/courseProjectService.js";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import { useAuth } from "../context/useAuth.js";
import "../styles/course-projects.css";

/*
| Team projects of a course (Milestone 3, feature 3), step 1.
| The Coordinator sets a project up with its group size limits and formation deadline; when the deadline passes
| the form closes by itself. The Administrator can look.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;

const pad = (n) => String(n).padStart(2, "0");
function toLocalInput(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const inDays = (days) => {
  const d = new Date(Date.now() + days * 864e5);
  d.setHours(23, 59, 0, 0);
  return toLocalInput(d);
};
const formatDate = (iso) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// "3d 4h", "2h 05m", "45s": what is left until the form closes
function countdown(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${pad(m)}m`;
  if (m > 0) return `${m}m ${pad(s % 60)}s`;
  return `${s}s`;
}

// Counts down to the deadline and tells the page the moment it passes, so the card flips to Closed on its own
function Countdown({ deadline, onExpire }) {
  const [now, setNow] = useState(Date.now());
  const left = new Date(deadline).getTime() - now;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (left <= 0) onExpire();
  }, [left, onExpire]);

  const urgent = left < 24 * 3600 * 1000;
  return (
    <span className={`cp-count${urgent ? " urgent" : ""}`} title={`Closes ${formatDate(deadline)}`}>
      <Timer size={14} aria-hidden="true" /> closes in {countdown(left)}
    </span>
  );
}

// A row of person icons: filled up to the minimum, outlined up to the maximum
function SizeDots({ min, max }) {
  return (
    <span className="cp-dots" aria-label={`${min} to ${max} members`}>
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < min ? "req" : "opt"} />
      ))}
    </span>
  );
}

/* ----------------------------------------------------------------------------------- the form */

function ProjectForm({ project, onClose, onSaved }) {
  const toast = useToast();
  const editing = Boolean(project);
  const open = project?.status === "Open";

  const [courses, setCourses] = useState([]);
  const [courseCode, setCourseCode] = useState("");
  const [title, setTitle] = useState(project?.title ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [minTeamSize, setMin] = useState(project?.minTeamSize ?? 3);
  const [maxTeamSize, setMax] = useState(project?.maxTeamSize ?? 5);
  const [deadline, setDeadline] = useState(project ? toLocalInput(project.formationDeadline) : inDays(14));
  const [approval, setApproval] = useState(project?.requireLeaderApproval ?? true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (editing) return;
    getProjectCourses().then((list) => {
      setCourses(list);
      setCourseCode(list.find((c) => !c.hasProject)?.code ?? "");
    }).catch(() => {});
  }, [editing]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    const data = { title, description, formationDeadline: new Date(deadline).toISOString(), requireLeaderApproval: approval };
    if (!open) Object.assign(data, { minTeamSize: Number(minTeamSize), maxTeamSize: Number(maxTeamSize) });

    try {
      const saved = editing ? await updateProject(project.id, data) : await createProject({ ...data, courseCode });
      toast.success(editing ? "Project updated." : "Project created. Open it when students should start forming groups.");
      onSaved(saved);
    } catch (err) {
      toast.error(message(err, "The project could not be saved."), "Not saved");
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="cp-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="cp-modal" onSubmit={submit} role="dialog" aria-modal="true" aria-label={editing ? "Edit project" : "New project"}>
        <header>
          <h3>{editing ? `Edit ${project.courseCode}` : "New course project"}</h3>
          <button type="button" className="cp-x" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        {!editing && (
          <label>
            <span>Course</span>
            <select value={courseCode} onChange={(e) => setCourseCode(e.target.value)} required>
              {courses.map((c) => (
                <option key={c.code} value={c.code} disabled={c.hasProject}>
                  {c.code} · {c.name}
                  {c.hasProject ? " (already has a project)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}

        <label>
          <span>Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Leave empty for the course name" />
        </label>
        <label>
          <span>What the project is about</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={3} />
        </label>

        <div className="cp-two">
          <label>
            <span>Smallest group</span>
            <input type="number" min="1" max="10" value={minTeamSize} onChange={(e) => setMin(e.target.value)} disabled={open} required />
          </label>
          <label>
            <span>Largest group</span>
            <input type="number" min="2" max="10" value={maxTeamSize} onChange={(e) => setMax(e.target.value)} disabled={open} required />
          </label>
        </div>

        <label>
          <span>Team formation closes by itself at</span>
          <input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} required />
        </label>

        <label className="cp-check">
          <input type="checkbox" checked={approval} onChange={(e) => setApproval(e.target.checked)} />
          <span>The group leader must approve students who ask to join</span>
        </label>

        {open && <p className="cp-note">While formation is open the group sizes are locked; the deadline, title and approval rule can change.</p>}

        <div className="cp-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy || (!editing && !courseCode)}>
            {busy ? "Saving..." : editing ? "Save changes" : "Create project"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------------------------- a card */

function ProjectCard({ project, canEdit, onChange, onExpire }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  async function run(work, done) {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      onChange();
    } catch (err) {
      toast.error(message(err, "That did not work."), "Not done");
    } finally {
      setBusy(false);
    }
  }

  async function open() {
    const reopening = project.status === "Closed";
    const ok = await confirm({
      title: reopening ? "Reopen team formation?" : "Open team formation?",
      message: reopening
        ? `Students will be able to change groups again until the new deadline (${formatDate(inDays(7))}, the default). You can change the deadline afterwards.`
        : `Students taking ${project.courseCode} can start forming groups now. It closes by itself on ${formatDate(project.formationDeadline)}.`,
      confirmLabel: reopening ? "Reopen" : "Open",
    });
    if (ok) run(() => openProject(project.id, reopening ? { formationDeadline: new Date(inDays(7)).toISOString() } : {}), reopening ? "Team formation reopened." : "Team formation is open.");
  }

  async function close() {
    const ok = await confirm({ title: "Close team formation now?", message: "Nobody will be able to change a group until you reopen it.", confirmLabel: "Close now", tone: "danger" });
    if (ok) run(() => closeProject(project.id), "Team formation closed.");
  }

  return (
    <article className={`cp-card ${project.status.toLowerCase()}`}>
      <header>
        <span className="cp-code">{project.courseCode}</span>
        <span className={`cp-status ${project.status.toLowerCase()}`}>{project.status === "Open" ? "Open" : project.status === "Draft" ? "Not open yet" : "Closed"}</span>
      </header>

      <h3>{project.title}</h3>
      {project.description && <p className="cp-desc">{project.description}</p>}

      <div className="cp-facts">
        <div>
          <Users size={15} aria-hidden="true" />
          <span>
            {project.minTeamSize === project.maxTeamSize ? `${project.maxTeamSize} members` : `${project.minTeamSize}-${project.maxTeamSize} members`}
          </span>
          <SizeDots min={project.minTeamSize} max={project.maxTeamSize} />
        </div>
        <div>
          <CalendarClock size={15} aria-hidden="true" />
          <span>{project.status === "Closed" ? `Closed ${project.closedAt ? formatDate(project.closedAt) : ""}` : `Deadline ${formatDate(project.formationDeadline)}`}</span>
        </div>
        <div>
          <ShieldCheck size={15} aria-hidden="true" />
          <span>{project.requireLeaderApproval ? "Leader approves requests" : "Anyone can join a free seat"}</span>
        </div>
      </div>

      {project.status === "Open" && <Countdown deadline={project.formationDeadline} onExpire={onExpire} />}
      {project.status === "Closed" && (
        <p className="cp-closed">
          <Lock size={14} aria-hidden="true" /> {project.closedBy === "deadline" ? "Closed by itself at the deadline" : "Closed by the Coordinator"}
        </p>
      )}

      {canEdit && (
        <footer>
          {project.status !== "Closed" && (
            <button type="button" className="button secondary" onClick={() => setEditing(true)} disabled={busy}>
              <Pencil size={14} aria-hidden="true" /> Edit
            </button>
          )}
          {project.status === "Draft" && (
            <button type="button" className="button primary" onClick={open} disabled={busy}>
              <LockOpen size={14} aria-hidden="true" /> Open for groups
            </button>
          )}
          {project.status === "Open" && (
            <button type="button" className="button secondary" onClick={close} disabled={busy}>
              <Lock size={14} aria-hidden="true" /> Close now
            </button>
          )}
          {project.status === "Closed" && (
            <button type="button" className="button secondary" onClick={open} disabled={busy}>
              <LockOpen size={14} aria-hidden="true" /> Reopen
            </button>
          )}
        </footer>
      )}

      {editing && (
        <ProjectForm
          project={project}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChange();
          }}
        />
      )}
    </article>
  );
}

/* ------------------------------------------------------------------------------------ activity */

function Activity({ version }) {
  const [entries, setEntries] = useState(null);
  useEffect(() => {
    getProjectAudit().then(setEntries).catch(() => setEntries([]));
  }, [version]);

  if (!entries) return <p className="cp-note">Loading...</p>;
  if (entries.length === 0) return <p className="cp-note">Nothing has happened yet.</p>;

  return (
    <ol className="cp-timeline">
      {entries.map((e) => (
        <li key={e.id} className={e.actor.role === "system" ? "system" : ""}>
          <strong>{e.action}</strong>
          <span>{e.summary}</span>
          <small>
            {e.actor.name} · {formatDate(e.createdAt)}
          </small>
        </li>
      ))}
    </ol>
  );
}

/* --------------------------------------------------------------------------------------- page */

function CourseProjects() {
  const { user } = useAuth();
  const canEdit = user?.role === "coordinator";

  const [projects, setProjects] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("projects");
  const [creating, setCreating] = useState(false);
  const [version, setVersion] = useState(0);

  const reload = useCallback(async () => {
    try {
      setProjects(await getProjects());
      setVersion((v) => v + 1);
      setError("");
    } catch (err) {
      setError(message(err, "The projects could not be loaded."));
    }
  }, []);

  useEffect(() => {
    reload();
    // Another tab or the deadline may have changed things
    const timer = setInterval(reload, 30000);
    return () => clearInterval(timer);
  }, [reload]);

  const count = (status) => projects?.filter((p) => p.status === status).length ?? 0;

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{canEdit ? "COORDINATOR" : "ADMINISTRATOR"} · TEAM PROJECTS</p>
          <h1>Team projects</h1>
          <p className="page-description">Set the group size and the formation deadline of each course project. Team formation closes by itself when the deadline passes.</p>
        </div>
        {canEdit && (
          <button type="button" className="button primary" onClick={() => setCreating(true)}>
            <Plus size={16} aria-hidden="true" /> New project
          </button>
        )}
      </div>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}

      {projects && (
        <div className="cp-summary">
          <div><b>{count("Open")}</b> open</div>
          <div><b>{count("Draft")}</b> not open yet</div>
          <div><b>{count("Closed")}</b> closed</div>
        </div>
      )}

      <div className="template-tabs" role="tablist">
        {[["projects", "Projects"], ["activity", "Activity"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "projects" && (
        <>
          {projects?.length === 0 && <p className="cp-note">There are no projects yet.{canEdit ? " Create the first one." : ""}</p>}
          <div className="cp-grid">
            {projects?.map((p) => (
              <ProjectCard key={p.id} project={p} canEdit={canEdit} onChange={reload} onExpire={reload} />
            ))}
          </div>
        </>
      )}
      {tab === "activity" && <Activity version={version} />}

      {creating && (
        <ProjectForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

export default CourseProjects;
