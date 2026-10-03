import { Navigate, useLocation } from "react-router-dom";

import { useAuth } from "../context/useAuth.js";

// Shows its children only to logged-in users; everyone else goes to /login
// and comes back to the page they asked for after logging in.
function ProtectedRoute({ children }) {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}

export default ProtectedRoute;
