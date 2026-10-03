import jwt from "jsonwebtoken";

import User from "../models/User.js";
import { SESSION_USER_FIELDS } from "../services/authService.js";

/*
| Runs before every API route (see server.js). When the request has a login
| token, it loads that user from the database and sets req.user.
|
| - No token: continues without req.user. Protected routes then answer 401
|   through requireRole / requireUser.
| - Invalid or expired token: 401, so the frontend sends the user to login.
| - Deactivated or deleted account: 401, even if the token is still valid.
*/
export default async function authenticate(req, res, next) {
  const header = req.get("Authorization") ?? "";

  if (!header.startsWith("Bearer ")) {
    return next();
  }

  let payload;

  try {
    payload = jwt.verify(header.slice("Bearer ".length), process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({
      code: "SESSION_EXPIRED",
      message: "Your session has expired. Please log in again.",
    });
  }

  try {
    const user = await User.findById(payload.sub)
      .select(SESSION_USER_FIELDS)
      .lean();

    if (!user || !user.active) {
      return res.status(401).json({
        code: "ACCOUNT_UNAVAILABLE",
        message: "This account can no longer log in.",
      });
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}
