import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../context/useAuth.js";
import { useToast } from "./feedbackContext.js";

/*
| Member 7 - explains a refused page.
|
| ProtectedRoute sends a logged-in user who opens a page their role cannot use
| (e.g. by typing its address) back to their home page, and passes the refused
| path in the navigation state. This shows a warning popup saying why, once,
| and then clears that state so a refresh does not show it again.
*/

const ROLE_NAMES = {
  student: "students",
  advisor: "advisors",
  coordinator: "the coordinator",
  administrator: "administrators",
};

function audienceFor(user) {
  if (user?.role === "student" && user.studentType) {
    return `${user.studentType} students`;
  }

  return ROLE_NAMES[user?.role] ?? "your account";
}

function AccessDeniedNotice() {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const refusedPath = location.state?.accessDenied;
  // One popup per redirect, even when React runs the effect twice in development
  const shownFor = useRef(null);

  useEffect(() => {
    if (!refusedPath || shownFor.current === location.key) return;

    shownFor.current = location.key;

    toast.warning(
      `The page ${refusedPath} isn't available for ${audienceFor(user)}, so you were taken to your dashboard.`,
      "Page not available"
    );

    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [refusedPath, toast, user, navigate, location.key, location.pathname, location.search]);

  return null;
}

export default AccessDeniedNotice;
