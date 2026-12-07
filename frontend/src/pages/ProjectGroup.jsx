import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Crown, Hourglass, LogOut, Mail, Search, UserPlus, X } from "lucide-react";

import {
  answerInvitation,
  createGroup,
  decideRequest,
  withdrawRequest,
  getClassmates,
  getWorkspace,
  inviteStudent,
  leaveGroup,
} from "../services/courseProjectService.js";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import "../styles/course-projects.css";

/*
| One student's page for one course project (feature 3, step 2): create a group, answer invitations, and as leader
| invite classmates. Everything is checked again on the server, so a stale screen can never overfill a group.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;

// One dot per seat: filled when taken, with a marker after the minimum a group needs
function Seats({ group }) {
  return (
    <div className="gw-seats" aria-label={`${group.memberCount} of ${group.maxTeamSize} seats taken`}>
      {Array.from({ length: group.maxTeamSize }, (_, i) => (
        <span key={i} className={`gw-seat${i < group.memberCount ? " taken" : ""}${i + 1 === group.minTeamSize ? " min" : ""}`} />
      ))}
      <small>
        {group.memberCount} of {group.maxTeamSize} seats taken
        {group.complete ? " · big enough" : ` · needs ${group.minTeamSize - group.memberCount} more to reach the minimum`}
      </small>
    </div>
  );
}

function Finder({ projectId, groupId, onInvited }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => getClassmates(projectId, q).then(setFound).catch(() => setFound([])), 250);
    return () => clearTimeout(timer);
  }, [projectId, q]);

  async function invite(student) {
    setBusy(student.id);
    try {
      const next = await inviteStudent(groupId, student.id);
      toast.success(`Invitation sent to ${student.fullName}.`);
      setFound((list) => list.filter((s) => s.id !== student.id));
      onInvited(next);
    } catch (err) {
      toast.error(message(err, "The invitation could not be sent."), "Not sent");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="gw-finder">
      <label className="gw-search">
        <Search size={16} aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a classmate by name or ID" aria-label="Find a classmate" />
      </label>
      <ul>
        {found.map((s) => (
          <li key={s.id}>
            <span>
              {s.fullName} <small>{s.studentId}</small>
            </span>
            <button type="button" className="button secondary" onClick={() => invite(s)} disabled={busy === s.id}>
              <UserPlus size={14} aria-hidden="true" /> Invite
            </button>
          </li>
        ))}
        {found.length === 0 && <li className="gw-none">No classmates without a group match.</li>}
      </ul>
    </div>
  );
}

function ProjectGroup() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState("");
  const [reason, setReason] = useState("");

  // Keeping the latest helpers in a ref stops the load below from re-running on every render
  const latest = useRef({ toast, navigate });
  latest.current = { toast, navigate };

  const load = useCallback(async () => {
    try {
      setData(await getWorkspace(projectId));
    } catch (err) {
      latest.current.toast.error(message(err, "Your group could not be loaded."), "Not loaded");
      latest.current.navigate("/course-projects");
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  // Runs one action, shows the new state it returns, and tells the page so its card updates too
  async function run(work, done) {
    setBusy(true);
    try {
      const next = await work();
      if (done) toast.success(done);
      setData(next);
    } catch (err) {
      toast.error(message(err, "That did not work."), "Not done");
      load();
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    const ok = await confirm({
      title: "Leave this group?",
      message: data.group.memberCount === 1 ? "You are the only member, so the group will be disbanded." : data.myRole === "leader" ? "The member who has been here longest becomes the leader." : "You can join another group while team formation is open.",
      confirmLabel: "Leave",
      tone: "danger",
    });
    if (ok) run(() => leaveGroup(data.group.id), "You left the group.");
  }

  const project = data?.project;
  const group = data?.group;
  const isLeader = data?.myRole === "leader";

  return (
    <div className="cp-page gw">
      <Link to="/course-projects" className="gw-back">
        <ArrowLeft size={16} aria-hidden="true" /> Back to my team projects
      </Link>

      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · {project?.courseCode ?? "TEAM PROJECT"}</p>
          <h1>{project ? project.title : "My group"}</h1>
          <p className="page-description">
            {project
              ? `Groups have ${project.minTeamSize === project.maxTeamSize ? project.maxTeamSize : `${project.minTeamSize} to ${project.maxTeamSize}`} members. Team formation closes by itself on ${new Date(project.formationDeadline).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}.`
              : "Loading your group..."}
          </p>
        </div>
      </div>

      <div className="gw-layout">
        {!data && <p className="cp-note">Loading...</p>}

        {data && data.invitationsForMe.length > 0 && (
          <section className="gw-card">
            <h4>
              <Mail size={15} aria-hidden="true" /> Invitations for you
            </h4>
            {data.invitationsForMe.map((i) => (
              <div key={i.id} className="gw-invite">
                <div>
                  <strong>{i.groupName}</strong>
                  <small>
                    {i.leaderName} invited you · {i.seatsLeft} seat{i.seatsLeft === 1 ? "" : "s"} left
                  </small>
                  {group && (
                    <small className="gw-hint">
                      {group.memberCount > 1 ? "Leave your group first to accept this, or propose a merge in the Group Finder." : "You are alone in your own group, so accepting replaces it."}
                    </small>
                  )}
                </div>
                <div className="gw-btns">
                  <button type="button" className="button primary" disabled={busy || (group && group.memberCount > 1)} title={group && group.memberCount > 1 ? "Leave your group first" : undefined} onClick={() => run(() => answerInvitation(i.id, "accept"), "You joined the group.")}>
                    Accept
                  </button>
                  <button type="button" className="button secondary" disabled={busy} onClick={() => run(() => answerInvitation(i.id, "decline"))}>
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {data && !group && (
          <>
            {data.myRequest && (
              <section className="gw-card">
                <h4>
                  <Hourglass size={15} aria-hidden="true" /> Your request is waiting
                </h4>
                <p className="cp-note">
                  You asked to join <strong>{data.myRequest.groupName}</strong>. You will be told when the leader answers.
                </p>
                <button type="button" className="button secondary" disabled={busy} onClick={() => run(async () => { await withdrawRequest(data.myRequest.id); return getWorkspace(projectId); }, "Request withdrawn.")}>
                  Withdraw request
                </button>
              </section>
            )}

            <section className="gw-card">
              <h4>Start your own group</h4>
              <p className="cp-note">
                You become its leader and can invite classmates. A group has {project.minTeamSize === project.maxTeamSize ? project.maxTeamSize : `${project.minTeamSize} to ${project.maxTeamSize}`} members.
              </p>
              <div className="gw-create">
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Group name (optional)" aria-label="Group name" />
                <button type="button" className="button primary" disabled={busy} onClick={() => run(() => createGroup(projectId, name), "Group created. Now invite your classmates.")}>
                  Create group
                </button>
              </div>
            </section>
          </>
        )}

        {group && (
          <>
            <section className="gw-card">
              <div className="gw-title">
                <h4>{group.name}</h4>
                <span className="cp-code">{isLeader ? "You lead this group" : "Member"}</span>
              </div>
              <Seats group={group} />
              <ul className="gw-members">
                {group.members.map((m) => (
                  <li key={m.id}>
                    <span className="gw-avatar">{m.fullName.slice(0, 1)}</span>
                    <span>
                      {m.fullName} <small>{m.studentId}</small>
                    </span>
                    {m.role === "leader" && <Crown size={15} aria-label="Leader" />}
                  </li>
                ))}
              </ul>
            </section>

            {isLeader && group.seatsLeft > 0 && (
              <section className="gw-card">
                <h4>Invite classmates</h4>
                <Finder projectId={projectId} groupId={group.id} onInvited={setData} />
              </section>
            )}
            {isLeader && group.seatsLeft === 0 && <p className="cp-note">Your group is full.</p>}

            {isLeader && data.joinRequests.length > 0 && (
              <section className="gw-card gw-requests">
                <h4>
                  <Mail size={15} aria-hidden="true" /> Requests to join ({data.joinRequests.length})
                </h4>
                {data.joinRequests.map((r) => (
                  <div key={r.id} className="gw-request">
                    <div>
                      <strong>{r.student.fullName}</strong> <small>{r.student.studentId}</small>
                      {r.message && <p className="gw-msg">“{r.message}”</p>}
                    </div>
                    {rejecting === r.id ? (
                      <div className="gw-reject">
                        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Reason (optional)" aria-label="Reason for rejecting" />
                        <button type="button" className="button secondary" disabled={busy} onClick={() => run(() => decideRequest(r.id, "reject", reason), "Request rejected.").then(() => { setRejecting(""); setReason(""); })}>
                          Reject
                        </button>
                        <button type="button" className="button secondary" onClick={() => setRejecting("")}>
                          Back
                        </button>
                      </div>
                    ) : (
                      <div className="gw-btns">
                        <button type="button" className="button primary" disabled={busy || group.seatsLeft === 0} onClick={() => run(() => decideRequest(r.id, "accept"), "Student added to your group.")}>
                          <Check size={14} aria-hidden="true" /> Accept
                        </button>
                        <button type="button" className="button secondary" disabled={busy} onClick={() => { setRejecting(r.id); setReason(""); }}>
                          <X size={14} aria-hidden="true" /> Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {group.seatsLeft === 0 && <p className="cp-note">Your group is full, so requests can only be rejected.</p>}
              </section>
            )}

            {isLeader && data.sentInvitations.length > 0 && (
              <section className="gw-card">
                <h4>Waiting for an answer</h4>
                <ul className="gw-sent">
                  {data.sentInvitations.map((i) => (
                    <li key={i.id}>
                      <span>
                        {i.student.fullName} <small>{i.student.studentId}</small>
                      </span>
                      <button type="button" className="button secondary" disabled={busy} onClick={() => run(() => answerInvitation(i.id, "cancel"), "Invitation cancelled.")}>
                        Cancel
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="cp-actions">
              <button type="button" className="button secondary gw-leave" onClick={leave} disabled={busy}>
                <LogOut size={14} aria-hidden="true" /> Leave group
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default ProjectGroup;
