import { AuthError, loginUser } from "../services/authService.js";
import { getOwnProfile } from "../services/profileService.js";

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
