import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import User from "../models/User.js";

const STAFF_EMAIL_DOMAIN = "@guc.edu.eg";
const STUDENT_EMAIL_DOMAIN = "@student.guc.edu.eg";

// The user fields every route can rely on in req.user
export const SESSION_USER_FIELDS =
  "fullName email role studentType studentId inAdvisingSystem active";

export class AuthError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isGucEmail(email) {
  return (
    email.endsWith(STAFF_EMAIL_DOMAIN) || email.endsWith(STUDENT_EMAIL_DOMAIN)
  );
}

// Students use @student.guc.edu.eg; Advisors, Coordinators and Administrators use @guc.edu.eg
function emailMatchesRole(email, role) {
  return role === "student"
    ? email.endsWith(STUDENT_EMAIL_DOMAIN)
    : email.endsWith(STAFF_EMAIL_DOMAIN);
}

export function toSessionUser(user) {
  return {
    _id: user._id,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    studentType: user.studentType,
    studentId: user.studentId,
  };
}

// The token only carries the user id. Role and account status are read from
// the database on every request, so changes take effect immediately.
export function signToken(user) {
  return jwt.sign({ sub: user._id.toString() }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "1d",
  });
}

export async function loginUser(rawEmail, password) {
  const email = String(rawEmail ?? "").trim().toLowerCase();

  if (!email || !password) {
    throw new AuthError(
      400,
      "VALIDATION_ERROR",
      "Enter your GUC email and password."
    );
  }

  if (!isGucEmail(email)) {
    throw new AuthError(
      400,
      "NOT_GUC_EMAIL",
      "Use your GUC email (@guc.edu.eg or @student.guc.edu.eg)."
    );
  }

  const user = await User.findOne({ email });
  const passwordMatches =
    user && (await bcrypt.compare(String(password), user.password));

  // Same message for an unknown email and a wrong password, so the login
  // form cannot be used to find out which emails have accounts
  if (!passwordMatches || !emailMatchesRole(email, user.role)) {
    throw new AuthError(
      401,
      "INVALID_CREDENTIALS",
      "Incorrect email or password."
    );
  }

  if (!user.active) {
    throw new AuthError(
      403,
      "ACCOUNT_DEACTIVATED",
      "This account is deactivated. Contact the administrator."
    );
  }

  return { token: signToken(user), user: toSessionUser(user) };
}
