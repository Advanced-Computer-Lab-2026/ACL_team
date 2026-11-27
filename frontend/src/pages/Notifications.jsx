// Req 5 - full page to view notifications and mark them as read
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
// If your service file has a different name, change only this path:
import {
  getNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} from "../services/notificationService.js";

function errorText(err) {
  return err.response?.data?.error?.message || err.response?.data?.message || err.message || "Something went wrong. Try again.";
}

function timeAgo(iso) {
  const seconds = Math.round((new Date(iso) - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const units = [["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

export default function Notifications() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState("all"); // all | unread
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ totalPages: 1, unreadCount: 0 });
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const data = await getNotifications({ page, limit: 15, unreadOnly: filter === "unread" });
      setItems(data.notifications);
      setMeta({ totalPages: Math.max(data.totalPages, 1), unreadCount: data.unreadCount });
      setStatus("ready");
    } catch (err) {
      setError(errorText(err));
      setStatus("error");
    }
  }, [filter, page]);

  useEffect(() => { load(); }, [load]);

  const changeFilter = (value) => { setFilter(value); setPage(1); };
  const syncBell = () => window.dispatchEvent(new Event("notifications:changed"));

  async function open(n) {
    if (!n.read) {
      try {
        await markNotificationAsRead(n._id);
        setItems((list) =>
          filter === "unread"
            ? list.filter((x) => x._id !== n._id)
            : list.map((x) => (x._id === n._id ? { ...x, read: true } : x))
        );
        setMeta((m) => ({ ...m, unreadCount: Math.max(m.unreadCount - 1, 0) }));
        syncBell();
      } catch (err) {
        return setError(errorText(err));
      }
    }
    if (n.link) navigate(n.link);
  }

  async function markAll() {
    setBusy(true);
    try {
      await markAllNotificationsAsRead();
      syncBell();
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ACCOUNT</p>
          <h1>Notifications</h1>
          <p className="page-description">
            {meta.unreadCount > 0 ? `${meta.unreadCount} unread` : "You're all caught up."}
          </p>
        </div>
        <button type="button" className="button secondary" onClick={markAll} disabled={busy || meta.unreadCount === 0}>
          {busy ? "Working…" : "Mark all as read"}
        </button>
      </div>

      <section className="courses-panel">
        <div className="notif-tabs" role="tablist" aria-label="Filter notifications">
          {[["all", "All"], ["unread", "Unread"]].map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={filter === value}
              className={filter === value ? "active" : ""} onClick={() => changeFilter(value)}>
              {label}
            </button>
          ))}
        </div>

        {status === "error" && (
          <p className="courses-message courses-error" role="alert">
            {error} <button type="button" className="notif-retry" onClick={load}>Try again</button>
          </p>
        )}
        {status === "loading" && <p className="courses-message">Loading notifications...</p>}

        {status === "ready" && items.length === 0 && (
          <p className="notif-empty">
            {filter === "unread" ? "No unread notifications." : "You have no notifications yet."}
          </p>
        )}

        {status === "ready" && items.length > 0 && (
          <ul className="notif-list">
            {items.map((n) => (
              <li key={n._id} className={n.read ? "" : "unread"}>
                <button type="button" onClick={() => open(n)}>
                  <span className="notif-dot" aria-hidden="true" />
                  <span className="notif-body">
                    <strong>{n.title}{!n.read && <span className="sr-only"> (unread)</span>}</strong>
                    <span>{n.message}</span>
                    <small>{timeAgo(n.createdAt)}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {meta.totalPages > 1 && (
          <nav className="pager" aria-label="Pages of notifications">
            <span>
              Page {page} of {meta.totalPages}
            </span>

            <div>
              <button type="button" className="button secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                <ChevronLeft size={16} aria-hidden="true" /> Previous
              </button>
              <button type="button" className="button primary" disabled={page >= meta.totalPages} onClick={() => setPage(page + 1)}>
                Next <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          </nav>
        )}
      </section>
    </div>
  );
}