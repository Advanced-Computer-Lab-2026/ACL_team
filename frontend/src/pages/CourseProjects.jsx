import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { createPortal } from "react-dom";
import { CalendarClock, Lock, LockOpen, Mail, Pencil, Plus, ShieldCheck, Timer, Users, X } from "lucide-react";

import {
  closeProject,
  createProject,
  getMyProjects,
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
| The Coordinator sets a project up with its group size limits, opening date and formation deadline. The system
| does the rest: the project appears to its students on the opening date and closes by itself at the deadline.
| Students see the projects of the courses they take; the Administrator can look.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;

const pad = (n) => String(n).padStart(2, "0");
function toLocalInput(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const inDays = (days, hour = 23, minute = 59) => {
  const d = new Date(Date.now() + days * 864e5);
  d.setHours(hour, minute, 0, 0);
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
function Countdown({ deadline, onExpire, label = "closes in" }) {
  const [now, setNow] = useState(Date.now());
  const left = new Date(deadline).getTime() - now;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (left <= 0) onExpire();
  }, [left, onExpire]);

  const urgent = label === "closes in" && left < 24 * 3600 * 1000;
  return (
    <span className={`cp-count${urgent ? " urgent" : ""}${label === "opens in" ? " soon" : ""}`} title={formatDate(deadline)}>
      <Timer size={14} aria-hidden="true" /> {label} {countdown(left)}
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
  const [opensAt, setOpensAt] = useState(project ? toLocalInput(project.formationOpensAt) : inDays(1, 8, 0));
  const [deadline, setDeadline] = useState(project ? toLocalInput(project.formationDeadline) : inDays(15));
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
    if (!open) Object.assign(data, { formationOpensAt: new Date(opensAt).toISOString(), minTeamSize: Number(minTeamSize), maxTeamSize: Number(maxTeamSize) });

    try {
      const saved = editing ? await updateProject(project.id, data) : await createProject({ ...data, courseCode });
      toast.success(editing ? "Project updated." : "Project created. It appears to students on its own on the opening date.");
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

        <div className="cp-two">
          <label>
            <span>Appears to students on</span>
            <input type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} disabled={open} required />
          </label>
          <label>
            <span>Closes by itself at</span>
            <input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} required />
          </label>
        </div>

        <label className="cp-check">
          <input type="checkbox" checked={approval} onChange={(e) => setApproval(e.target.checked)} />
          <span>The group leader must approve students who ask to join</span>
        </label>

        {open && <p className="cp-note">While formation is open the group sizes and opening date are locked; the deadline, title and approval rule can change.</p>}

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

function ProjectCard({ project, canEdit, student, onChange, onExpire }) {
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
      title: reopening ? "Reopen team formation?" : "Open before the opening date?",
      message: reopening
        ? `Students will be able to change groups again until the new deadline (${formatDate(inDays(7))}, the default). You can change the deadline afterwards.`
        : `This project would normally appear on ${formatDate(project.formationOpensAt)}. Students taking ${project.courseCode} will see it now. It still closes by itself on ${formatDate(project.formationDeadline)}.`,
      confirmLabel: reopening ? "Reopen" : "Open now",
    });
    if (ok) run(() => openProject(project.id, reopening ? { formationDeadline: new Date(inDays(7)).toISOString() } : {}), reopening ? "Team formation reopened." : "Team formation is open now.");
  }

  async function close() {
    const ok = await confirm({ title: "Close team formation now?", message: "Nobody will be able to change a group until you reopen it.", confirmLabel: "Close now", tone: "danger" });
    if (ok) run(() => closeProject(project.id), "Team formation closed.");
  }

  return (
    <article className={`cp-card ${project.status.toLowerCase()}${student && project.pendingInvitations > 0 ? " invited" : ""}`}>
      <header>
        <span className="cp-code">{project.courseCode}</span>
        <span className={`cp-status ${project.status.toLowerCase()}`}>{project.status === "Open" ? "Open" : project.status === "Scheduled" ? "Opens soon" : "Closed"}</span>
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
          <span>
            {project.status === "Closed"
              ? `Closed ${project.closedAt ? formatDate(project.closedAt) : ""}`
              : project.status === "Scheduled"
                ? `Opens ${formatDate(project.formationOpensAt)}`
                : `Closes ${formatDate(project.formationDeadline)}`}
          </span>
        </div>
        <div>
          <ShieldCheck size={15} aria-hidden="true" />
          <span>{project.requireLeaderApproval ? "Leader approves requests" : "Anyone can join a free seat"}</span>
        </div>
      </div>

      {project.status === "Scheduled" && <Countdown deadline={project.formationOpensAt} label="opens in" onExpire={onExpire} />}
      {project.status === "Open" && <Countdown deadline={project.formationDeadline} onExpire={onExpire} />}
      {student && project.pendingInvitations > 0 && (
        <p className="cp-invited">
          <Mail size={14} aria-hidden="true" /> {project.pendingInvitations === 1 ? (project.myGroup ? "You also have an invitation from another group" : "A classmate invited you to join a group") : `${project.pendingInvitations} classmates invited you to join their groups`}
        </p>
      )}
      {student && project.myRequestTo && !project.myGroup && (
        <p className="cp-mygroup">
          <Users size={14} aria-hidden="true" /> Your request to {project.myRequestTo} is waiting
        </p>
      )}
      {student && project.myGroup && (
        <p className="cp-mygroup">
          <Users size={14} aria-hidden="true" /> {project.myGroup.name} · {project.myGroup.memberCount} of {project.maxTeamSize} · {project.myGroup.role === "leader" ? "you lead" : "member"}
        </p>
      )}
      {student && project.status === "Open" && (
        <footer>
          <Link to={`/course-projects/${project.id}`} className="button primary">
            {project.myGroup ? "Open my group" : project.pendingInvitations > 0 ? "See my invitations" : "Form a group"}
            {project.pendingInvitations > 0 && <span className="cp-badge">{project.pendingInvitations}</span>}
            {project.myGroup?.pendingRequests > 0 && <span className="cp-badge">{project.myGroup.pendingRequests} request{project.myGroup.pendingRequests === 1 ? "" : "s"}</span>}
          </Link>
        </footer>
      )}
      {project.status === "Closed" && (
        <p className="cp-closed">
          <Lock size={14} aria-hidden="true" /> {project.closedBy === "deadline" ? "Closed by itself at the deadline" : "Closed by the Coordinator"}
        </p>
      )}
      {project.status !== "Scheduled" && !student && project.stats && (
        <p className="cp-closed">
          <Users size={14} aria-hidden="true" /> {project.stats.groups} group{project.stats.groups === 1 ? "" : "s"} · {project.stats.placed} of {project.stats.eligible} students placed
          {project.stats.unmatched > 0 ? ` · ${project.stats.unmatched} without a group` : ""}
          {project.finalization ? ` · formed automatically at close: ${project.finalization.mergedGroups} merged, ${project.finalization.studentsAdded} placed, ${project.finalization.leftoverGroups} leftover group${project.finalization.leftoverGroups === 1 ? "" : "s"}` : ""}
        </p>
      )}
      {student && project.myGroup?.members?.length > 0 && (
        <ul className="cp-team">
          {project.myGroup.members.map((m) => (
            <li key={m.studentId + m.name}>
              <strong>{m.name}</strong> <small>{m.studentId}{m.role === "leader" ? " · leader" : ""}</small>
            </li>
          ))}
        </ul>
      )}
      {student && project.myGroup && project.myGroup.origin && project.myGroup.origin !== "students" && (
        <p className="cp-closed">
          <Users size={14} aria-hidden="true" /> Your group was arranged automatically when team formation closed.
        </p>
      )}

      {canEdit && (
        <footer>
          {project.status !== "Closed" && (
            <button type="button" className="button secondary" onClick={() => setEditing(true)} disabled={busy}>
              <Pencil size={14} aria-hidden="true" /> Edit
            </button>
          )}
          {project.status === "Scheduled" && (
            <button type="button" className="button secondary" onClick={open} disabled={busy}>
              <LockOpen size={14} aria-hidden="true" /> Open now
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
  const student = user?.role === "student";

  const [projects, setProjects] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("projects");
  const [creating, setCreating] = useState(false);
  const [version, setVersion] = useState(0);

  const reload = useCallback(async () => {
    try {
      setProjects(await (student ? getMyProjects() : getProjects()));
      setVersion((v) => v + 1);
      setError("");
    } catch (err) {
      setError(message(err, "The projects could not be loaded."));
    }
  }, [student]);

  useEffect(() => {
    reload();
    // Another tab or the deadline may have changed things
    const timer = setInterval(reload, 30000);
    return () => clearInterval(timer);
  }, [reload]);

  const count = (status) => projects?.filter((p) => p.status === status).length ?? 0;
  const invitations = projects?.reduce((sum, p) => sum + (p.pendingInvitations ?? 0), 0) ?? 0;
  // for a student, the projects with an invitation waiting come first
  const shown = student && projects ? [...projects].sort((a, b) => Number(b.pendingInvitations > 0) - Number(a.pendingInvitations > 0)) : projects;

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{student ? "STUDENT" : canEdit ? "COORDINATOR" : "ADMINISTRATOR"} · TEAM PROJECTS</p>
          <h1>{student ? "My team projects" : "Team projects"}</h1>
          <p className="page-description">
            {student
              ? "The team projects of the courses you take appear here on their opening date, and team formation closes by itself at the deadline."
              : "Set the group size, the opening date and the deadline of each course project. Projects appear to students and close on their own."}
          </p>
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
          {student && (
            <div className={`cp-sum-invite${invitations > 0 ? " on" : ""}`}>
              <Mail size={15} aria-hidden="true" /> <b>{invitations}</b> invitation{invitations === 1 ? "" : "s"}
            </div>
          )}
          <div><b>{count("Open")}</b> open</div>
          <div><b>{count("Scheduled")}</b> opening soon</div>
          <div><b>{count("Closed")}</b> closed</div>
        </div>
      )}

      <div className="template-tabs" role="tablist">
        {[["projects", "Projects"], ...(student ? [] : [["activity", "Activity"]])].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "projects" && (
        <>
          {projects?.length === 0 && <p className="cp-note">{student ? "None of your courses has a team project right now." : `There are no projects yet.${canEdit ? " Create the first one." : ""}`}</p>}
          <div className="cp-grid">
            {shown?.map((p) => (
              <ProjectCard key={p.id} project={p} canEdit={canEdit} student={student} onChange={reload} onExpire={reload} />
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
