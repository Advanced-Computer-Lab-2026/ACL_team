import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";

import Timetable from "../components/Timetable";
import ScheduleState from "../components/ScheduleState";
import { getEligibleSwapGroups } from "../services/eligibleSwapGroupsService";

const ERROR_STATES = {
  UNAUTHENTICATED: { tone: "locked", title: "You're not signed in" },
  FORBIDDEN: { tone: "locked", title: "Normal students only" },
  NO_CURRENT_TERM: { tone: "empty", title: "No term in progress" },
  NO_SCHEDULE: { tone: "empty", title: "No assigned schedule group" },
  SERVER_ERROR: { tone: "error", title: "Couldn't load swap groups", retry: true },
  NETWORK_ERROR: { tone: "error", title: "Couldn't reach the server", retry: true },
};

function useEligibleSwapGroups() {
  const [result, setResult] = useState({ key: null, data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const requestKey = String(attempt);

  useEffect(() => {
    let ignore = false;

    getEligibleSwapGroups()
      .then((data) => !ignore && setResult({ key: requestKey, data, error: null }))
      .catch((error) => !ignore && setResult({ key: requestKey, data: null, error }));

    return () => {
      ignore = true;
    };
  }, [requestKey]);

  const isCurrent = result.key === requestKey;

  return {
    loading: !isCurrent,
    data: isCurrent ? result.data : null,
    error: isCurrent ? result.error : null,
    retry: () => setAttempt((count) => count + 1),
  };
}

function groupTitle(group) {
  return `Group ${group.groupNumber} · ${group.major} · Semester ${group.semester}`;
}

function EligibleSwapGroups() {
  const { loading, data, error, retry } = useEligibleSwapGroups();
  const groupKey = data?.groups.map((group) => group.templateId).join(",") ?? "";
  const [openState, setOpenState] = useState({ key: "", id: null });
  const selectedId =
    openState.key === groupKey ? openState.id : (data?.groups[0]?.templateId ?? null);
  const selected = data?.groups.find((group) => group.templateId === selectedId) ?? null;

  function selectGroup(templateId) {
    setOpenState({ key: groupKey, id: templateId });
  }

  let body;

  if (loading) {
    body = <ScheduleState tone="loading" title="Loading eligible groups…" />;
  } else if (error) {
    const state = ERROR_STATES[error.code] ?? ERROR_STATES.SERVER_ERROR;
    const showDevHint = error.code === "UNAUTHENTICATED" && import.meta.env.DEV;

    body = (
      <ScheduleState
        tone={state.tone}
        title={state.title}
        message={error.message}
        action={state.retry ? { label: "Try again", onClick: retry } : undefined}
      >
        {showDevHint && (
          <p className="dev-hint">
            Development: set <code>DEV_USER_EMAIL</code> in <code>backend/.env</code> to a
            seeded normal student and restart the backend.
          </p>
        )}
      </ScheduleState>
    );
  } else if (data.groups.length === 0) {
    body = (
      <ScheduleState
        tone="empty"
        title="No eligible destination groups"
        message="No other published standard group in this term has exactly the same registered courses."
      />
    );
  } else {
    body = (
      <div className="swap-group-list">
        {data.groups.map((group) => {
          const isOpen = group.templateId === selected?.templateId;
          const classCount = group.meetings.length;

          return (
            <section
              key={group.templateId}
              className={`swap-group ${isOpen ? "is-open" : ""}`}
            >
              <button
                type="button"
                className="swap-group-toggle"
                aria-expanded={isOpen}
                onClick={() => selectGroup(isOpen ? null : group.templateId)}
              >
                <span>
                  <strong>{groupTitle(group)}</strong>
                  <span className="swap-group-meta">
                    {classCount} {classCount === 1 ? "class" : "classes"} per week
                    {group.daysOff.length > 0 ? ` · Days off: ${group.daysOff.join(", ")}` : ""}
                  </span>
                </span>
                <ChevronDown
                  size={18}
                  aria-hidden="true"
                  className={isOpen ? "swap-chevron is-open" : "swap-chevron"}
                />
              </button>

              {isOpen && (
                <div className="swap-group-body">
                  <Timetable
                    meetings={group.meetings}
                    days={group.days}
                    daysOff={group.daysOff}
                  />
                </div>
              )}
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {data ? data.term.label.toUpperCase() : "WHOLE-SCHEDULE SWAP"}
          </p>
          <h1>Eligible swap groups</h1>
          <p className="page-description">
            Destination groups with the same registered courses. Choosing a group only
            shows its week. It does not submit a swap.
          </p>
        </div>
      </div>

      {data && (
        <dl className="schedule-summary">
          <div>
            <dt>Current group</dt>
            <dd>{groupTitle(data.currentGroup)}</dd>
          </div>
          <div>
            <dt>Registered courses</dt>
            <dd>{data.courseCodes.join(", ")}</dd>
          </div>
        </dl>
      )}

      {body}
    </div>
  );
}

export default EligibleSwapGroups;
