import { useEffect, useRef, useState } from "react";
import NotificationItem from "./NotificationItem";
import { Bell } from "lucide-react";
import {
  getNotifications,
  getUnreadCount,
  markAllNotificationsAsRead,
} from "../../services/notificationService";

export default function NotificationBell() {
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const containerRef = useRef(null);

  // Load unread count when the component mounts.
  useEffect(() => {
    loadUnreadCount();
  }, []);

  // Close dropdown when clicking outside.
  useEffect(() => {
    function handleOutsideClick(event) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, []);

  async function loadUnreadCount() {
    try {
      const data = await getUnreadCount();

      setUnreadCount(data.unreadCount ?? 0);
    } catch (error) {
      console.error("Failed to load unread notification count:", error);
    }
  }

  async function loadNotifications() {
    setLoading(true);
    setError("");

    try {
      const data = await getNotifications({
        page: 1,
        limit: 20,
      });

      setNotifications(data.notifications ?? []);
      setUnreadCount(data.unreadCount ?? 0);
    } catch (error) {
      console.error("Failed to load notifications:", error);

      setError("Unable to load notifications.");
    } finally {
      setLoading(false);
    }
  }

  async function handleBellClick() {
    const nextOpen = !isOpen;

    setIsOpen(nextOpen);

    if (nextOpen) {
      await loadNotifications();
    }
  }

  function handleNotificationRead(id) {
    setNotifications((current) =>
      current.map((notification) =>
        notification._id === id
          ? {
              ...notification,
              read: true,
              readAt: new Date().toISOString(),
            }
          : notification
      )
    );

    setUnreadCount((current) => Math.max(current - 1, 0));
  }

  async function handleMarkAllAsRead() {
    try {
      await markAllNotificationsAsRead();

      setNotifications((current) =>
        current.map((notification) => ({
          ...notification,
          read: true,
          readAt: new Date().toISOString(),
        }))
      );

      setUnreadCount(0);
    } catch (error) {
      console.error("Failed to mark all notifications as read:", error);

      setError("Unable to mark notifications as read.");
    }
  }

  function handleNavigate(link) {
    setIsOpen(false);

    if (!link) {
      return;
    }

    // Internal frontend route
    if (link.startsWith("/")) {
      window.location.href = link;
      return;
    }

    // External URL
    window.location.href = link;
  }

  return (
    <div className="notification-container" ref={containerRef}>
      <button
        type="button"
        className="notification-bell"
        onClick={handleBellClick}
        aria-label={
          unreadCount > 0
            ? `${unreadCount} unread notifications`
            : "Notifications"
        }
        aria-expanded={isOpen}
      >
<Bell size={18} className="notification-bell__icon" />
        {unreadCount > 0 && (
          <span className="notification-bell__badge">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="notification-panel">
          <div className="notification-panel__header">
            <div>
              <h3>Notifications</h3>

              {unreadCount > 0 && (
                <span>
                  {unreadCount} unread
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                className="notification-panel__mark-all"
              >
                Mark all as read
              </button>
            )}
          </div>

          {loading && (
            <div className="notification-panel__state">
              Loading notifications...
            </div>
          )}

          {!loading && error && (
            <div className="notification-panel__state notification-panel__state--error">
              {error}
            </div>
          )}

          {!loading && !error && notifications.length === 0 && (
            <div className="notification-panel__state">
              <div>🔔</div>
              <p>No notifications</p>
            </div>
          )}

          {!loading && !error && notifications.length > 0 && (
            <div className="notification-panel__list">
              {notifications.map((notification) => (
                <NotificationItem
                  key={notification._id}
                  notification={notification}
                  onRead={handleNotificationRead}
                  onNavigate={handleNavigate}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}