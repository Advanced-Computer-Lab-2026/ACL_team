import { Navigate, useLocation } from "react-router-dom";

import { useAuth } from "../context/useAuth.js";
import { canAccessPath, homePathFor } from "../navigation.js";

// Shows its children only to logged-in users. A visitor opening the site
// itself sees the public home page; one opening a specific page goes to
// /login and comes back to that page after logging in.
// A logged-in user who opens a page their role cannot use (e.g. by typing
// its address) is sent to their own home page instead.
function ProtectedRoute({ children }) {
  const { user } = useAuth();
  const location = useLocation();

  if (!user && location.pathname === "/") {
    return <Navigate to="/welcome" replace />;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (!canAccessPath(user, location.pathname)) {
    // The refused path is shown in a popup by AccessDeniedNotice (App.jsx)
    return <Navigate to={homePathFor(user)} replace state={{ accessDenied: location.pathname }} />;
  }

  return children;
}

export default ProtectedRoute;
