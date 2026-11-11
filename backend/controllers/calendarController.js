// backend/controllers/calendarController.js
import jwt from "jsonwebtoken";
import User from "../models/User.js"; // ADJUST if your user model has a different file name
import { oauthClient, syncSchedule } from "../utils/googleCalendar.js";
import { normalizeMeetings, getTermDates } from "../utils/scheduleToCalendar.js";
import {
  findCurrentTerm,
  findStudentByStudentId,
  findStudentSchedule,
  toScheduleResponse,
} from "../services/weeklyScheduleService.js";
import { isScheduleVisibleTo } from "../utils/scheduleVisibility.js";

const getUserId = (req) => req.user.id || req.user._id;
export const isStudent = (req) => req.user?.role === "student";

/**
 * Reads the signed-in student's schedule the same way the timetable page does,
 * and returns either { slots, term } or { reason } explaining why it can't be synced.
 */
async function loadScheduleForCalendar(req) {
  const viewer = req.user;

  const student = await findStudentByStudentId(viewer.studentId);
  if (!student) return { reason: "We couldn’t find your student record." };

  const term = await findCurrentTerm();
  if (!term) return { reason: "There is no academic term in progress right now." };

  const schedule = await findStudentSchedule(student._id, term._id);
  if (!schedule) return { reason: "You don’t have a schedule for this term yet." };

  if (!isScheduleVisibleTo(viewer, schedule))
    return { reason: "Your schedule is still being prepared." };

  // Advising students only get a final timetable once it has been processed
  if (schedule.studentType === "advising" && schedule.status !== "Processed")
    return { reason: "Your advising schedule must be processed before you can sync it." };

  const response = toScheduleResponse({ student, term, schedule });
  const meetings = response.meetings ?? [];
  const slots = normalizeMeetings(meetings);

  if (meetings.length === 0) return { reason: "Your schedule has no classes to sync yet." };

  if (slots.length === 0) {
    console.warn(
      "[calendar] Could not read the meeting format. First meeting was:",
      JSON.stringify(meetings[0])
    );
    return { reason: "Calendar sync couldn’t read your schedule’s format. Please tell the developers." };
  }

  const termDates = getTermDates(term);
  if (!termDates.teachingStart)
    return { reason: "The current term has no start date, so events can’t be created." };
  if (termDates.endAssumed)
    console.warn("[calendar] Term has no end date field; using start + 16 weeks.");

  return { slots, term: termDates };
}

// GET /api/calendar/status
export const status = async (req, res) => {
  try {
    const user = await User.findById(getUserId(req));
    const result = await loadScheduleForCalendar(req);
    res.json({
      connected: !!user.calendar?.provider,
      connectedAt: user.calendar?.connectedAt,
      syncedEvents: user.calendar?.eventIds?.length || 0,
      hasProcessedSchedule: !!result.slots,
      syncBlockedReason: result.reason,
    });
  } catch (e) {
    console.error("Calendar status error:", e);
    res.status(500).json({ message: "Could not load calendar status" });
  }
};

// GET /api/calendar/connect  -> { url }
export const connect = (req, res) => {
  // The browser comes back from Google with no login, so we carry who it is in a signed "state".
  const state = jwt.sign({ id: String(getUserId(req)) }, process.env.JWT_SECRET, { expiresIn: "10m" });
  const url = oauthClient().generateAuthUrl({
    access_type: "offline", // gives us a refresh token
    prompt: "consent", // forces Google to return the refresh token every time
    scope: ["https://www.googleapis.com/auth/calendar.events"],
    state,
  });
  res.json({ url });
};

// GET /api/calendar/callback  (Google redirects the browser here; NO auth middleware on this route)
export const callback = async (req, res) => {
  // Falls back to the Vite dev address if FRONTEND_URL is missing, so the redirect is always absolute.
  const frontend = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");
  const back = (flag) => {
    const url = `${frontend}/?calendar=${flag}`;
    console.log("[calendar] redirecting to", url);
    res.redirect(url);
  };
  try {
    if (req.query.error) return back("failed"); // student clicked Cancel
    const { id } = jwt.verify(req.query.state, process.env.JWT_SECRET);
    const { tokens } = await oauthClient().getToken(req.query.code);
    if (!tokens.refresh_token) return back("failed");

    await User.findByIdAndUpdate(id, {
      "calendar.provider": "google",
      "calendar.refreshToken": tokens.refresh_token,
      "calendar.connectedAt": new Date(),
    });
    back("connected");
  } catch (e) {
    console.error("Calendar callback error:", e.message);
    back("failed");
  }
};

// POST /api/calendar/sync
export const sync = async (req, res) => {
  try {
    const user = await User.findById(getUserId(req)).select("+calendar.refreshToken");
    if (!user.calendar?.refreshToken)
      return res.status(400).json({ message: "Connect your Google Calendar first" });

    const result = await loadScheduleForCalendar(req);
    if (!result.slots) return res.status(400).json({ message: result.reason });

    const ids = await syncSchedule(
      user.calendar.refreshToken,
      result.slots,
      result.term,
      user.calendar.eventIds
    );
    user.calendar.eventIds = ids;
    await user.save();
    res.json({ synced: ids.length });
  } catch (e) {
    console.error("Calendar sync error:", e.message);
    res.status(500).json({ message: "Sync failed. Try disconnecting and connecting your calendar again." });
  }
};

// DELETE /api/calendar/disconnect
export const disconnect = async (req, res) => {
  await User.findByIdAndUpdate(getUserId(req), { $unset: { calendar: 1 } });
  res.json({ message: "Disconnected" });
};