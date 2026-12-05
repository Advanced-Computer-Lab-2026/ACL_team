import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, Search, ShieldCheck, Sparkles, Users, Zap } from "lucide-react";

import { getFinder, requestToJoin, withdrawRequest } from "../services/courseProjectService.js";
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
