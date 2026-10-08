import { Navigate, useLocation } from "react-router-dom";

import { useAuth } from "../context/useAuth.js";
import { canAccessPath, homePathFor } from "../navigation.js";

// Shows its children only to logged-in users; everyone else goes to /login
// and comes back to the page they asked for after logging in.
// A logged-in user who opens a page their role cannot use (e.g. by typing
// its address) is sent to their own home page instead.
function ProtectedRoute({ children }) {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (!canAccessPath(user, location.pathname)) {
    return <Navigate to={homePathFor(user)} replace />;
  }

  return children;
}

export default ProtectedRoute;
