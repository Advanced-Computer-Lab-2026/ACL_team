import { useState } from "react";
import { markNotificationAsRead } from "../../services/notificationService";

function formatNotificationTime(dateString) {
  const date = new Date(dateString);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function NotificationItem({
  notification,
  onRead,
  onNavigate,
}) {
  const [markingAsRead, setMarkingAsRead] = useState(false);

  const handleClick = async () => {
    try {
      if (!notification.read) {
        setMarkingAsRead(true);

        await markNotificationAsRead(notification._id);

        onRead(notification._id);
      }

      if (notification.link) {
        onNavigate(notification.link);
      }
    } catch (error) {
      console.error("Failed to mark notification as read:", error);
    } finally {
      setMarkingAsRead(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={markingAsRead}
      className={`notification-item ${
        notification.read ? "notification-item--read" : "notification-item--unread"
      }`}
    >
      <div className="notification-item__indicator">
        {!notification.read && <span />}
      </div>

      <div className="notification-item__content">
        <div className="notification-item__title">
          {notification.title}
        </div>

        <div className="notification-item__message">
          {notification.message}
        </div>

        <div className="notification-item__time">
          {formatNotificationTime(notification.createdAt)}
        </div>
      </div>
    </button>
  );
}