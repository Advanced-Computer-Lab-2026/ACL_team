import { useState } from "react";
import { useToast } from "../components/feedbackContext.js";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { CalendarCheck, GraduationCap, Layers, ShieldCheck, Users } from "lucide-react";

import { useAuth } from "../context/useAuth.js";
import { canAccessPath, homePathFor } from "../navigation.js";

// Where to go after login: back to the page that sent the user here if their
// role may open it, otherwise their own home page. This stops a new user from
// landing on the previous user's page (e.g. an admin on a student page).
function pathAfterLogin(user, from) {
  return from && from !== "/" && canAccessPath(user, from) ? from : homePathFor(user);
}

function Login() {
  const { user, login } = useAuth();
  const toast = useToast();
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
      toast.success(`Signed in as ${loggedInUser.fullName}.`, "Welcome back");
      navigate(pathAfterLogin(loggedInUser, from), { replace: true });
    } catch (err) {
      const message =
        err.response?.data?.message ||
        "Could not reach the server. Please try again.";

      setError(message);
      toast.error(message, "Could not log in");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page login-split">
      <section className="login-showcase" aria-hidden="true">
        <div className="login-showcase-brand">
          <div className="university-logo">GUC</div>
          <span>German University in Cairo</span>
        </div>

        <h2>
          Your semester,
          <br />
          <em>beautifully organised.</em>
        </h2>

        <p>Timetables, groups, advising and course offerings in one calm place.</p>

        <div className="login-floaters">
          <div className="floater floater-a">
            <CalendarCheck size={18} />
            <div>
              <strong>Your timetable</strong>
              <span>Lectures, tutorials and labs</span>
            </div>
          </div>

          <div className="floater floater-b">
            <Layers size={18} />
            <div>
              <strong>Live seat capacity</strong>
              <span>Every group, always up to date</span>
            </div>
            <i className="floater-bar"><b /></i>
          </div>

          <div className="floater floater-c">
            <GraduationCap size={18} />
            <div>
              <strong>Advising &amp; groups</strong>
              <span>Preferences, swaps and approvals</span>
            </div>
          </div>

          <div className="login-role-icons">
            <span title="Students" aria-label="Students"><GraduationCap size={22} /></span>
            <span title="Advisors" aria-label="Advisors"><Users size={22} /></span>
            <span title="Coordinators" aria-label="Coordinators"><Layers size={22} /></span>
            <span title="Administrators" aria-label="Administrators"><ShieldCheck size={22} /></span>
          </div>
        </div>
      </section>

      <form className="login-card" onSubmit={handleSubmit}>
        <div className="login-brand">
          <div className="university-logo">GUC</div>
          <div>
            <h1>Welcome back</h1>
            <p>Log in to your schedule management account</p>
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
