import { AuthError, loginUser } from "../services/authService.js";
import { getOwnProfile } from "../services/profileService.js";
import {
  requestPasswordReset,
  resetPassword,
} from "../services/passwordResetService.js";

export async function login(req, res) {
  try {
    const { email, password } = req.body ?? {};
    const session = await loginUser(email, password);

    return res.json(session);
  } catch (error) {
    if (error instanceof AuthError) {
      return res
        .status(error.status)
        .json({ code: error.code, message: error.message });
    }

    console.error(error);
    return res.status(500).json({
      code: "LOGIN_FAILED",
      message: "Login failed. Please try again.",
    });
  }
}

// Requirement 4: the logged-in user's own profile. There is no way to ask for
// someone else's profile here; the user always comes from the login token.
export async function me(req, res) {
  try {
    const result = await getOwnProfile(req.user._id);

    if (!result) {
      return res.status(401).json({
        code: "ACCOUNT_UNAVAILABLE",
        message: "This account can no longer log in.",
      });
    }

    return res.json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      code: "PROFILE_FAILED",
      message: "Your profile could not be loaded.",
    });
  }
}

function sendAuthError(res, error, fallbackCode, fallbackMessage) {
  if (error instanceof AuthError) {
    return res
      .status(error.status)
      .json({ code: error.code, message: error.message });
  }

  console.error(error);
  return res.status(500).json({ code: fallbackCode, message: fallbackMessage });
}

// Requirement 2, step 1
export async function forgotPassword(req, res) {
  try {
    await requestPasswordReset(req.body?.email);

    return res.json({
      message:
        "If this email has an active account, a code has been sent to it.",
    });
  } catch (error) {
    return sendAuthError(
      res,
      error,
      "RESET_EMAIL_FAILED",
      "The code could not be sent. Please try again later."
    );
  }
}

// Requirement 2, step 2
export async function resetPasswordWithCode(req, res) {
  try {
    const { email, code, newPassword } = req.body ?? {};
    await resetPassword(email, code, newPassword);

    return res.json({
      message: "Your password has been reset. You can now log in.",
    });
  } catch (error) {
    return sendAuthError(
      res,
      error,
      "RESET_FAILED",
      "Your password could not be reset. Please try again."
    );
  }
}
