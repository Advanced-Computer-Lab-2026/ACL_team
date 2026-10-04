import crypto from "node:crypto";
import bcrypt from "bcryptjs";

import User from "../models/User.js";
import { AuthError } from "./authService.js";
import { sendPasswordResetEmail } from "./emailService.js";

const CODE_LIFETIME_MINUTES = 10;
// A new code can be requested at most once a minute
const RESEND_COOLDOWN_MS = 60 * 1000;
// After this many wrong codes the current code stops working
const MAX_ATTEMPTS = 5;
const MIN_PASSWORD_LENGTH = 8;

function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

function clearResetFields(user) {
  user.passwordResetOtp = undefined;
  user.passwordResetOtpExpires = undefined;
  user.passwordResetAttempts = 0;
}

/*
| Requirement 2, step 1: email a one-time password to an active account.
| The caller always gets the same answer, whether or not the email has an
| account, so this cannot be used to find out which emails exist.
*/
export async function requestPasswordReset(rawEmail) {
  const email = normalizeEmail(rawEmail);

  if (!email) {
    throw new AuthError(400, "VALIDATION_ERROR", "Enter your GUC email.");
  }

  const user = await User.findOne({ email, active: true });

  if (!user) {
    return;
  }

  // Ignore repeated requests within a minute of the last code
  const lastSentAt = user.passwordResetOtpExpires
    ? user.passwordResetOtpExpires.getTime() - CODE_LIFETIME_MINUTES * 60 * 1000
    : 0;

  if (Date.now() - lastSentAt < RESEND_COOLDOWN_MS) {
    return;
  }

  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");

  // Stored hashed like the password, so the database never holds a usable code
  user.passwordResetOtp = await bcrypt.hash(code, 10);
  user.passwordResetOtpExpires = new Date(
    Date.now() + CODE_LIFETIME_MINUTES * 60 * 1000
  );
  user.passwordResetAttempts = 0;
  await user.save();

  try {
    await sendPasswordResetEmail({
      to: user.email,
      fullName: user.fullName,
      code,
      expiresInMinutes: CODE_LIFETIME_MINUTES,
    });
  } catch (error) {
    // The email never arrived, so cancel the code and let the user try again
    // straight away instead of waiting for the one-minute cooldown
    clearResetFields(user);
    await user.save();
    throw error;
  }
}

/*
| Requirement 2, step 2: set a new password using the emailed code.
| Every failure gives the same message, so it does not reveal whether the
| email exists or which part was wrong.
*/
export async function resetPassword(rawEmail, rawCode, newPassword) {
  const email = normalizeEmail(rawEmail);
  const code = String(rawCode ?? "").trim();

  if (!email || !code || !newPassword) {
    throw new AuthError(
      400,
      "VALIDATION_ERROR",
      "Enter your email, the code and a new password."
    );
  }

  if (String(newPassword).length < MIN_PASSWORD_LENGTH) {
    throw new AuthError(
      400,
      "WEAK_PASSWORD",
      `The new password must be at least ${MIN_PASSWORD_LENGTH} characters.`
    );
  }

  const invalidCode = new AuthError(
    400,
    "INVALID_CODE",
    "The code is invalid or has expired. Request a new one."
  );

  const user = await User.findOne({ email, active: true });

  if (
    !user ||
    !user.passwordResetOtp ||
    !user.passwordResetOtpExpires ||
    user.passwordResetOtpExpires.getTime() < Date.now() ||
    user.passwordResetAttempts >= MAX_ATTEMPTS
  ) {
    throw invalidCode;
  }

  const codeMatches = await bcrypt.compare(code, user.passwordResetOtp);

  if (!codeMatches) {
    user.passwordResetAttempts += 1;

    if (user.passwordResetAttempts >= MAX_ATTEMPTS) {
      clearResetFields(user);
    }

    await user.save();
    throw invalidCode;
  }

  user.password = await bcrypt.hash(String(newPassword), 10);
  // A code works only once
  clearResetFields(user);
  await user.save();
}
