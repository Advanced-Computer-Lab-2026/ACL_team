import { AuthError, loginUser } from "../services/authService.js";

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
