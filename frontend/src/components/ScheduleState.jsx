import {
  AlertCircle,
  CalendarX,
  Info,
  LoaderCircle,
  Lock,
} from "lucide-react";

const ICONS = {
  loading: LoaderCircle,
  error: AlertCircle,
  empty: CalendarX,
  locked: Lock,
  info: Info,
};

// Loading, error and empty message used by schedule screens
function ScheduleState({ tone = "info", title, message, action, children }) {
  const Icon = ICONS[tone] ?? Info;
  const isLoading = tone === "loading";

  return (
    <div
      className={`schedule-state ${tone}`}
      role={tone === "error" ? "alert" : "status"}
      aria-busy={isLoading || undefined}
    >
      <Icon
        className={isLoading ? "schedule-state-icon spinning" : "schedule-state-icon"}
        size={26}
        aria-hidden="true"
      />

      <div>
        <h2>{title}</h2>
        {message && <p>{message}</p>}
        {children}

        {action && (
          <button type="button" className="button secondary" onClick={action.onClick}>
            {action.label}
          </button>
        )}
      </div>
    </div>
  );
}

export default ScheduleState;
