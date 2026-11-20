import { useEffect, useState } from "react";
import { Bell, UserRound } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";

import { useAuth } from "../context/useAuth.js";
import { getUnreadCount } from "../services/notificationService.js";
import PageBack from "./PageBack.jsx";

/*
| The strip at the top of every page: the Back button on the left, and on the right the
| Notifications and Profile icons for every kind of user (they are not in the sidebar).
| The bell shows how many notifications are unread.
*/
export default function TopBar() {
  const { user } = useAuth();
  const location = useLocation();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!user) return undefined;

    let alive = true;
    const load = () =>
      getUnreadCount()
        .then((data) => alive && setUnread(Number(data?.unreadCount) || 0))
        .catch(() => {});

    load();
    // The Notifications page announces when something was read; new ones are picked up now and then
    window.addEventListener("notifications:changed", load);
    const timer = window.setInterval(load, 60000);

    return () => {
      alive = false;
      window.removeEventListener("notifications:changed", load);
      window.clearInterval(timer);
    };
  }, [user, location.pathname]);

  if (!user) return null;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <PageBack />
      </div>

      <nav className="topbar-actions" aria-label="Notifications and profile">
        <NavLink
          to="/notifications"
          className={({ isActive }) => `topbar-icon${isActive ? " active" : ""}`}
          title="Notifications"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        >
          <Bell size={19} aria-hidden="true" />
          {unread > 0 && <span className="topbar-badge">{unread > 99 ? "99+" : unread}</span>}
        </NavLink>

        <NavLink
          to="/profile"
          className={({ isActive }) => `topbar-icon${isActive ? " active" : ""}`}
          title="Profile"
          aria-label="Profile"
        >
          <UserRound size={19} aria-hidden="true" />
        </NavLink>
      </nav>
    </header>
  );
}
