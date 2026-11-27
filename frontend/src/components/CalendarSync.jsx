// frontend/src/components/CalendarSync.jsx
// Uses only classes that already exist in your CSS (glass layer, consistency layer),
// so it follows the light/dark coffee theme with no new styles.
import { useCallback, useEffect, useState } from "react";
import { CalendarPlus, RefreshCw, Unlink } from "lucide-react";

import ScheduleState from "./ScheduleState";
import { useConfirm } from "./feedbackContext.js";
import {
  getCalendarStatus,
  getConnectUrl,
  syncCalendar,
  disconnectCalendar,
} from "../services/calendarService";

const errText = (e) => e?.response?.data?.message || e?.message || "Something went wrong";

export default function CalendarSync() {
  const confirm = useConfirm();
  const [status, setStatus] = useState(null); // null = loading
  const [busy, setBusy] = useState(null); // null | "connect" | "sync" | "disconnect"
  const [message, setMessage] = useState(null); // { type: "success" | "error", text }

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await getCalendarStatus());
    } catch (e) {
      setStatus({ connected: false, hasProcessedSchedule: false, syncedEvents: 0 });
      setMessage({ type: "error", text: errText(e) });
    }
  }, []);

  // Read the ?calendar=connected|failed flag Google's redirect leaves, then load status.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("calendar");
    if (flag === "connected") setMessage({ type: "success", text: "Google Calendar connected." });
    if (flag === "failed")
      setMessage({
        type: "error",
        text: "We couldn’t connect your calendar. Try again and make sure you click Allow.",
      });
    if (flag) {
      params.delete("calendar");
      const qs = params.toString();
      window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
    }
    loadStatus();
  }, [loadStatus]);

  const run = async (name, fn) => {
    setBusy(name);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setMessage({ type: "error", text: errText(e) });
    } finally {
      setBusy(null);
    }
  };

  const connect = () =>
    run("connect", async () => {
      window.location.href = await getConnectUrl(); // leaves the app; Google sends the student back
    });

  const sync = () =>
    run("sync", async () => {
      const { synced } = await syncCalendar();
      setMessage({
        type: "success",
        text: `Synced ${synced} weekly event${synced === 1 ? "" : "s"} to your calendar.`,
      });
      await loadStatus();
    });

  const disconnect = async () => {
    const confirmed = await confirm({
      title: "Disconnect Google Calendar?",
      message: "Events already created stay in your calendar.",
      confirmLabel: "Disconnect",
      tone: "danger",
    });
    if (!confirmed) return;
    return run("disconnect", async () => {
      await disconnectCalendar();
      setMessage({ type: "success", text: "Google Calendar disconnected." });
      await loadStatus();
    });
  };

  if (!status) {
    return (
      <section className="schedule-section calendar-card">
        <ScheduleState tone="loading" title="Loading calendar settings..." />
      </section>
    );
  }

  const canSync = status.connected && status.hasProcessedSchedule;

  return (
    <section className="schedule-section calendar-card">
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="section-heading" style={{ marginBottom: 0 }}>
          <h2>Calendar sync</h2>
          <p>
            Add your processed schedule to Google Calendar as weekly events for the teaching
            period. We never see or store your Google password.
          </p>
        </div>

        {message && (
          <p className={`assign-feedback ${message.type}`} role="status" aria-live="polite">
            {message.text}
          </p>
        )}

        <div className="schedule-badges">
          <span className={`status-badge ${status.connected ? "active" : ""}`}>
            {status.connected ? "Connected" : "Not connected"}
          </span>
          {status.connected && status.connectedAt && (
            <span className="status-badge">
              Since {new Date(status.connectedAt).toLocaleDateString()}
            </span>
          )}
          {status.syncedEvents > 0 && (
            <span className="status-badge">
              {status.syncedEvents} event{status.syncedEvents === 1 ? "" : "s"} synced
            </span>
          )}
        </div>

        <div className="schedule-export">
          {!status.connected && (
            <button type="button" className="button primary" onClick={connect} disabled={Boolean(busy)}>
              <CalendarPlus size={16} aria-hidden="true" />
              {busy === "connect" ? "Opening Google…" : "Connect Google Calendar"}
            </button>
          )}

          {status.connected && (
            <>
              <button
                type="button"
                className="button primary"
                onClick={sync}
                disabled={Boolean(busy) || !canSync}
              >
                <RefreshCw size={16} className={busy === "sync" ? "spinning" : ""} aria-hidden="true" />
                {busy === "sync"
                  ? "Syncing…"
                  : status.syncedEvents
                    ? "Sync again"
                    : "Sync my schedule"}
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={disconnect}
                disabled={Boolean(busy)}
              >
                <Unlink size={16} aria-hidden="true" />
                Disconnect
              </button>
            </>
          )}
        </div>

        {status.connected && !status.hasProcessedSchedule && (
          <p className="page-description">
            {status.syncBlockedReason || "Your schedule must be processed before you can sync it."}
          </p>
        )}
        {status.connected && status.syncedEvents > 0 && (
          <p className="page-description">
            Syncing again replaces the events from the last sync, so nothing is duplicated.
          </p>
        )}
      </div>
    </section>
  );
}