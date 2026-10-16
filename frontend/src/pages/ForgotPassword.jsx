import { useState } from "react";
import { Link } from "react-router-dom";

import { useToast } from "../components/feedbackContext.js";

import {
  requestPasswordReset,
  resetPassword,
} from "../services/authService.js";

function errorMessage(err) {
  return (
    err.response?.data?.message ||
    "Could not reach the server. Please try again."
  );
}

// Requirement 2: reset a forgotten password with a one-time password sent to
// the user's GUC email. Step 1 asks for the email, step 2 for the code and
// the new password.
function ForgotPassword() {
  const toast = useToast();
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [info, setInfo] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleRequestCode(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const data = await requestPasswordReset(email);
      setInfo(data.message);
      setStep("reset");
      toast.success(data.message, "Code sent");
    } catch (err) {
      setError(errorMessage(err));
      toast.error(errorMessage(err), "Could not send the code");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReset(event) {
    event.preventDefault();
    setError("");

    if (newPassword !== confirmPassword) {
      setError("The two passwords do not match.");
      toast.error("The two passwords do not match.", "Check your passwords");
      return;
    }

    setSubmitting(true);

    try {
      const data = await resetPassword(email, code, newPassword);
      setInfo(data.message);
      setStep("done");
      toast.success(data.message, "Password updated");
    } catch (err) {
      setError(errorMessage(err));
      toast.error(errorMessage(err), "Could not reset the password");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page">
      <form
        className="login-card"
        onSubmit={step === "email" ? handleRequestCode : handleReset}
      >
        <div className="login-brand">
          <div className="university-logo">GUC</div>
          <div>
            <h1>Reset your password</h1>
            <p>German University in Cairo</p>
          </div>
        </div>

        {step === "email" && (
          <>
            <p className="login-hint">
              Enter your GUC email and we will send you a one-time code.
            </p>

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
          </>
        )}

        {step === "reset" && (
          <>
            <p className="login-success">{info}</p>

            <label htmlFor="code">One-time code</label>
            <input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="6-digit code"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              required
            />

            <label htmlFor="new-password">New password</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
            />

            <label htmlFor="confirm-password">Confirm new password</label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
          </>
        )}

        {step === "done" && <p className="login-success">{info}</p>}

        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}

        {step !== "done" && (
          <button className="button primary" type="submit" disabled={submitting}>
            {step === "email"
              ? submitting
                ? "Sending..."
                : "Send code"
              : submitting
                ? "Resetting..."
                : "Reset password"}
          </button>
        )}

        <div className="login-links">
          {step === "reset" && (
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setStep("email");
                setCode("");
                setError("");
              }}
            >
              Send a new code
            </button>
          )}
          <Link to="/login">Back to log in</Link>
        </div>
      </form>
    </div>
  );
}

export default ForgotPassword;
