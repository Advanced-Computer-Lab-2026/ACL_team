import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, Crown, GitMerge, Search, ShieldCheck, Sparkles, Users, Zap } from "lucide-react";

import { answerMerge, getFinder, proposeMerge, requestToJoin, withdrawMerge as withdrawMergeProposal, withdrawRequest } from "../services/courseProjectService.js";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import "../styles/course-projects.css";

/*
| The Group Finder (feature 3, step 3): groups with free seats in the projects the student can join. A group shows
| its name, size, seats and join rule, never who is in it. Everything is checked again on the server.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
const formatDate = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function SeatDots({ group }) {
  return (
    <span className="gw-seats">
      {Array.from({ length: group.maxTeamSize }, (_, i) => (
        <span key={i} className={`gw-seat${i < group.memberCount ? " taken" : ""}${i + 1 === group.minTeamSize ? " min" : ""}`} />
      ))}
    </span>
  );
}

// The people in a group: name and student ID, the leader marked
function Members({ members }) {
  return (
    <ul className="gf-members" aria-label="Members">
      {members.map((m) => (
        <li key={m.studentId ?? m.fullName}>
          <span className="gw-avatar">{m.fullName.slice(0, 1)}</span>
          <span>
            {m.fullName} <small>{m.studentId}</small>
          </span>
          {m.role === "leader" && <Crown size={14} aria-label="Leader" />}
        </li>
      ))}
    </ul>
  );
}

// Groups of the student's project that fit with theirs, and merge proposals other groups sent
function MergePanel({ merge, onChanged }) {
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
      title: `Propose a merge with ${s.group.name}?`,
      message: `If their leader accepts, your group (${merge.myGroup.memberCount}) moves into ${s.group.name} (${s.group.memberCount}) and you become a group of ${s.combined}.`,
      confirmLabel: "Propose merge",
    });
    if (ok) run(() => proposeMerge(s.group.id), "Merge proposal sent.");
  }

  async function accept(i) {
    const ok = await confirm({
      title: `Accept ${i.from.name}?`,
      message: `${i.from.name} (${i.from.memberCount}) moves into your group and you become a group of ${i.combined}. Their members are told.`,
      confirmLabel: "Accept merge",
    });
    if (ok) run(() => answerMerge(i.id, "accept"), "Groups merged.");
  }

  return (
    <section className="gf-merge">
      <h2>
        <GitMerge size={18} aria-hidden="true" /> {merge.courseCode}: groups you could merge with
      </h2>
      <p className="cp-note">
        Your group <strong>{merge.myGroup.name}</strong> has {merge.myGroup.memberCount} member{merge.myGroup.memberCount === 1 ? "" : "s"}. A group can have {merge.minTeamSize} to {merge.maxTeamSize}.
        {!merge.myGroup.isLeader && " Only your group leader can propose or answer a merge."}
      </p>

      {merge.incoming.map((i) => (
        <div key={i.id} className="gf-mergecard incoming">
          <div>
            <strong>{i.from.name} wants to merge into your group</strong>
            <small>
              {i.from.memberCount} member{i.from.memberCount === 1 ? "" : "s"} would join · you would be {i.combined}
            </small>
            <Members members={i.from.members} />
          </div>
          <div className="gw-btns">
            <button type="button" className="button primary" disabled={busy || !i.fits} onClick={() => accept(i)}>
              Accept
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => run(() => answerMerge(i.id, "decline"), "Merge declined.")}>
              Decline
            </button>
          </div>
        </div>
      ))}

      {merge.suggestions.length === 0 && merge.incoming.length === 0 && <p className="cp-note">No other group is small enough to merge with yours right now.</p>}
      {merge.suggestions.map((s) => (
        <div key={s.group.id} className={`gf-mergecard${s.helps ? " helps" : ""}`}>
          <div>
            <strong>
              {s.group.name} <span className="cp-code">{s.group.memberCount} member{s.group.memberCount === 1 ? "" : "s"}</span>
            </strong>
            <small>
              Together: a group of {s.combined}
              {s.combined >= merge.minTeamSize && (merge.myGroup.memberCount < merge.minTeamSize || s.group.memberCount < merge.minTeamSize) ? " · reaches the minimum" : ""}
            </small>
            <Members members={s.group.members} />
          </div>
          {merge.myGroup.isLeader &&
            (s.proposalId ? (
              <div className="gw-btns">
                <span className="gf-sent">Proposal sent</span>
                <button type="button" className="button secondary" disabled={busy} onClick={() => run(() => withdrawMergeProposal(s.proposalId), "Proposal withdrawn.")}>
                  Withdraw
                </button>
              </div>
            ) : (
              <button type="button" className="button primary" disabled={busy} onClick={() => propose(s)}>
                Propose merge
              </button>
            ))}
        </div>
      ))}
    </section>
  );
}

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
      toast.success(result.joined ? `You joined ${group.name}.` : `Request sent to ${group.name}. You will be told when the leader answers.`);
      setAsking(false);
      onChanged();
    } catch (err) {
      toast.error(message(err, "That did not work."), "Not done");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function joinNow() {
    const ok = await confirm({ title: `Join ${group.name}?`, message: "This project lets anyone take a free seat, so you will be in the group straight away.", confirmLabel: "Join now" });
    if (ok) send();
  }

  async function withdraw() {
    setBusy(true);
    try {
      await withdrawRequest(group.myRequestId);
      toast.success("Request withdrawn.");
      onChanged();
    } catch (err) {
      toast.error(message(err, "That did not work."), "Not done");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`cp-card gf-card${group.full ? " closed" : " open"}${group.recentlyOpened ? " fresh" : ""}`}>
      {group.recentlyOpened && (
        <span className="gf-ribbon">
          <Sparkles size={13} aria-hidden="true" /> A seat just opened
        </span>
      )}
      <header>
        <span className="cp-code">{group.courseCode}</span>
        <span className={`cp-status ${group.full ? "closed" : "open"}`}>{group.full ? "Full" : `${group.seatsLeft} seat${group.seatsLeft === 1 ? "" : "s"} left`}</span>
      </header>

      <h3>{group.name}</h3>
      <p className="cp-desc">{group.projectTitle}</p>
      <Members members={group.members} />

      <div className="cp-facts">
        <div>
          <Users size={15} aria-hidden="true" />
          <span>
            {group.memberCount} of {group.maxTeamSize} members
          </span>
          <SeatDots group={group} />
        </div>
        <div>
          {group.requireLeaderApproval ? <ShieldCheck size={15} aria-hidden="true" /> : <Zap size={15} aria-hidden="true" />}
          <span>{group.requireLeaderApproval ? "The leader approves requests" : "Join instantly"}</span>
        </div>
        <div>
          <CalendarClock size={15} aria-hidden="true" />
          <span>Team formation closes {formatDate(group.formationDeadline)}</span>
        </div>
      </div>

      {asking && (
        <label className="gf-note">
          <span>Tell the leader why you would fit (optional)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={2} />
        </label>
      )}

      <footer>
        {group.myRequestId ? (
          <>
            <span className="gf-sent">Request sent</span>
            <button type="button" className="button secondary" onClick={withdraw} disabled={busy}>
              Withdraw
            </button>
          </>
        ) : group.full ? (
          <button type="button" className="button secondary" disabled>
            Full
          </button>
        ) : group.blockedByOtherRequest ? (
          <button type="button" className="button secondary" disabled title="You already have a request waiting for this project. Withdraw it first.">
            Request waiting elsewhere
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
      </footer>
    </article>
  );
}

function GroupFinder() {
  const [data, setData] = useState(null);
  const [project, setProject] = useState("");
  const [q, setQ] = useState("");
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

  const text = q.trim().toLowerCase();
  const groups = data?.groups.filter((g) => !text || g.name.toLowerCase().includes(text)) ?? [];
  const withSeats = groups.filter((g) => !g.full).length;
  const placed = data?.projects.filter((p) => p.inGroup) ?? [];

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STUDENT · TEAM PROJECTS</p>
          <h1>Group Finder</h1>
          <p className="page-description">Groups that still have a seat in the projects of your courses. Ask to join one, and the leader decides.</p>
        </div>
      </div>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}

      {data && (
        <>
          <div className="gf-filters">
            <div className="gf-pills" role="group" aria-label="Project">
              <button type="button" className={`pa-chip${project === "" ? " on" : ""}`} onClick={() => setProject("")}>
                All projects
              </button>
              {data.projects.map((p) => (
                <button key={p.id} type="button" className={`pa-chip${project === p.id ? " on" : ""}`} onClick={() => setProject(p.id)}>
                  {p.courseCode}
                </button>
              ))}
            </div>
            <label className="search-field gf-search">
              <Search size={16} aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by group name" aria-label="Search by group name" />
            </label>
          </div>

          {data.merges.map((m) => (
            <MergePanel key={m.projectId} merge={m} onChanged={load} />
          ))}

          {placed.length > 0 && (
            <p className="cp-note">
              You are already in a group for {placed.map((p) => p.courseCode).join(", ")}, so those groups are not listed.{" "}
              <Link to="/course-projects">Open my team projects</Link>
            </p>
          )}

          {data.projects.length === 0 && <p className="cp-note">None of your courses has a team project open for groups right now.</p>}
          {data.projects.some((p) => !p.inGroup) && groups.length === 0 && (
            <p className="cp-note">
              No group matches. <Link to="/course-projects">Create your own group</Link> and invite classmates.
            </p>
          )}
          {groups.length > 0 && (
            <p className="cp-note">
              {withSeats} group{withSeats === 1 ? "" : "s"} with a free seat
            </p>
          )}

          <div className="cp-grid">
            {groups.map((g) => (
              <GroupCard key={g.id} group={g} onChanged={load} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default GroupFinder;
