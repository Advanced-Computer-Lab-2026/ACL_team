import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../context/useAuth.js";
import { canAccessPath, homePathFor } from "../navigation.js";

// Where to go after login: back to the page that sent the user here if their
// role may open it, otherwise their own home page. This stops a new user from
// landing on the previous user's page (e.g. an admin on a student page).
function pathAfterLogin(user, from) {
  return from && canAccessPath(user, from) ? from : homePathFor(user);
}

function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // The page the user tried to open before being sent to login
  const from = location.state?.from?.pathname;

  if (user) {
    return <Navigate to={pathAfterLogin(user, from)} replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const loggedInUser = await login(email, password);
      navigate(pathAfterLogin(loggedInUser, from), { replace: true });
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Could not reach the server. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={handleSubmit} noValidate>
        <div className="login-brand">
          <div className="university-logo">GUC</div>
          <div>
            <h1>Schedule Management</h1>
            <p>German University in Cairo</p>
          </div>
        </div>

        <label htmlFor="email">GUC email</label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          placeholder="name@guc.edu.eg"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-invalid={Boolean(error)}
          required
        />

        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={Boolean(error)}
          required
        />

        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}

        <button className="button primary" type="submit" disabled={submitting}>
          {submitting ? "Logging in..." : "Log in"}
        </button>

        <div className="login-links">
          <Link to="/welcome">← Back to home</Link>
          <Link to="/forgot-password">Forgot password?</Link>
        </div>
      </form>
    </div>
  );
}

export default Login;
