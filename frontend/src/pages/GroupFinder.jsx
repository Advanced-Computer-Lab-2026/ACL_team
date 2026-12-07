import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { GitMerge, Sparkles } from "lucide-react";

import {
  answerMerge,
  getFinder,
  proposeMerge,
  requestToJoin,
  withdrawMerge,
  withdrawRequest,
} from "../services/courseProjectService.js";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import "../styles/course-projects.css";

/*
| The Group Finder (feature 3, step 3): groups with a free seat in the projects of the student's courses, with the
| names of their members. A student whose own group is below the minimum also sees the groups it could merge
| with to become a valid size.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
const names = (members) => members.map((m) => m.fullName).join(", ");

/* ------------------------------------------------------------------------------------ one group */

function GroupCard({ group, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      const result = await requestToJoin(group.id, note);
      toast.success(result.joined ? `You joined ${group.name}.` : "Request sent. You will be told when the leader answers.");
      setAsking(false);
    } catch (err) {
      toast.error(message(err, "That did not work."), "Not done");
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  async function joinNow() {
    const ok = await confirm({ title: `Join ${group.name}?`, message: "Anyone can take a free seat in this project, so you will be in the group straight away.", confirmLabel: "Join now" });
    if (ok) send();
  }

  async function withdraw() {
    setBusy(true);
    try {
      await withdrawRequest(group.myRequestId);
      toast.success("Request withdrawn.");
    } catch (err) {
      toast.error(message(err, "That did not work."), "Not done");
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  return (
    <article className={`gf-group${group.full ? " full" : ""}${group.recentlyOpened ? " fresh" : ""}`}>
      <div className="gf-top">
        <h3>{group.name}</h3>
        <span className={`gf-seats${group.full ? " none" : ""}`}>{group.full ? "Full" : `${group.seatsLeft} free`}</span>
      </div>
      <p className="gf-meta">
        {group.courseCode} · {group.memberCount} of {group.maxTeamSize} · {group.requireLeaderApproval ? "leader approves" : "join instantly"}
        {group.recentlyOpened && (
          <span className="gf-new">
            <Sparkles size={12} aria-hidden="true" /> seat just opened
          </span>
        )}
      </p>
      <ul className="gf-people">
        {group.members.map((m) => (
          <li key={m.studentId ?? m.fullName}>
            {m.fullName} <small>{m.studentId}</small>
            {m.role === "leader" && <em>leader</em>}
          </li>
        ))}
      </ul>

      {asking && <textarea className="gf-text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={2} placeholder="A short note to the leader (optional)" aria-label="Note to the leader" />}

      <div className="gf-actions">
        {group.myRequestId ? (
          <>
            <span className="gf-sent">Request sent</span>
            <button type="button" className="button secondary" onClick={withdraw} disabled={busy}>
              Withdraw
            </button>
          </>
        ) : group.full ? null : group.blockedByOtherRequest ? (
          <button type="button" className="button secondary" disabled title="Withdraw your other request for this project first">
            Waiting on another group
          </button>
        ) : group.requireLeaderApproval ? (
          asking ? (
            <>
              <button type="button" className="button primary" onClick={send} disabled={busy}>
                Send request
              </button>
              <button type="button" className="button secondary" onClick={() => setAsking(false)} disabled={busy}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className="button primary" onClick={() => setAsking(true)}>
              Ask to join
            </button>
          )
        ) : (
          <button type="button" className="button primary" onClick={joinNow} disabled={busy}>
            Join now
          </button>
        )}
      </div>
    </article>
  );
}

/* ---------------------------------------------------------------------------------- completing a group */

// Only for a group below the minimum: the groups it could join to reach a valid size, and proposals it received
function CompletePanel({ merge, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  async function run(work, done) {
    setBusy(true);
    try {
      await work();
      toast.success(done);
    } catch (err) {
      toast.error(message(err, "That did not work."), "Not done");
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  async function propose(s) {
    const ok = await confirm({
      title: `Merge into ${s.group.name}?`,
      message: `If their leader agrees, your ${merge.myGroup.memberCount} member${merge.myGroup.memberCount === 1 ? "" : "s"} move into ${s.group.name} and you become a group of ${s.combined}.`,
      confirmLabel: "Send proposal",
    });
    if (ok) run(() => proposeMerge(s.group.id), "Proposal sent.");
  }

  async function accept(i) {
    const ok = await confirm({ title: `Accept ${i.from.name}?`, message: `${names(i.from.members)} join your group and you become a group of ${i.combined}.`, confirmLabel: "Accept" });
    if (ok) run(() => answerMerge(i.id, "accept"), "Groups merged.");
  }

  if (merge.suggestions.length === 0 && merge.incoming.length === 0) return null;

  return (
    <section className="gf-complete">
      <h2>
        <GitMerge size={17} aria-hidden="true" />{" "}
        {merge.myGroup.incomplete ? `${merge.myGroup.name} needs ${merge.myGroup.needs} more member${merge.myGroup.needs === 1 ? "" : "s"}` : `Merge proposals for ${merge.myGroup.name}`}
      </h2>
      {merge.myGroup.incomplete && <p>These groups would make yours a valid size.</p>}

      {merge.incoming.map((i) => (
        <div key={i.id} className="gf-row">
          <div>
            <strong>{i.from.name}</strong> asks to join you
            <small>
              {names(i.from.members)} · together {i.combined}
            </small>
          </div>
          <div className="gf-actions">
            <button type="button" className="button primary" disabled={busy || !i.fits} onClick={() => accept(i)}>
              Accept
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => run(() => answerMerge(i.id, "decline"), "Declined.")}>
              Decline
            </button>
          </div>
        </div>
      ))}

      {merge.suggestions.map((s) => (
        <div key={s.group.id} className="gf-row">
          <div>
            <strong>{s.group.name}</strong>
            <small>
              {names(s.group.members)} · together {s.combined}
            </small>
          </div>
          {(s.proposalId ? (
              <div className="gf-actions">
                <span className="gf-sent">Proposal sent</span>
                <button type="button" className="button secondary" disabled={busy} onClick={() => run(() => withdrawMerge(s.proposalId), "Withdrawn.")}>
                  Withdraw
                </button>
              </div>
            ) : (
              <button type="button" className="button secondary" disabled={busy} onClick={() => propose(s)}>
                Merge
              </button>
            ))}
        </div>
      ))}
    </section>
  );
}

/* --------------------------------------------------------------------------------------------- page */

function GroupFinder() {
  const [data, setData] = useState(null);
  const [project, setProject] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await getFinder(project));
      setError("");
    } catch (err) {
      setError(message(err, "The groups could not be loaded."));
    }
  }, [project]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  const placed = data?.projects.filter((p) => p.inGroup) ?? [];

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · TEAM PROJECTS</p>
          <h1>Group Finder</h1>
          <p className="page-description">Groups with a free seat in the projects of your courses.</p>
        </div>
      </div>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}

      {data && (
        <>
          {data.projects.length > 1 && (
            <div className="gf-pills" role="group" aria-label="Project">
              <button type="button" className={`pa-chip${project === "" ? " on" : ""}`} onClick={() => setProject("")}>
                All
              </button>
              {data.projects.map((p) => (
                <button key={p.id} type="button" className={`pa-chip${project === p.id ? " on" : ""}`} onClick={() => setProject(p.id)}>
                  {p.courseCode}
                </button>
              ))}
            </div>
          )}

          {data.merges.filter((m) => m.myGroup.incomplete || m.incoming.length > 0).map((m) => (
            <CompletePanel key={m.projectId} merge={m} onChanged={load} />
          ))}

          {placed.length > 0 && (
            <p className="cp-note">
              You are in a group for {placed.map((p) => p.courseCode).join(", ")}. <Link to="/course-projects">Open my team projects</Link>
            </p>
          )}
          {data.projects.length === 0 && <p className="cp-note">None of your courses has a team project open for groups right now.</p>}
          {data.projects.some((p) => !p.inGroup) && data.groups.length === 0 && (
            <p className="cp-note">
              No group has been formed yet. <Link to="/course-projects">Create the first one.</Link>
            </p>
          )}

          <div className="gf-grid">
            {data.groups.map((g) => (
              <GroupCard key={g.id} group={g} onChanged={load} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default GroupFinder;
