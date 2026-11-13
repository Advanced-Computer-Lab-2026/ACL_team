// backend/utils/googleCalendar.js
// Talks to Google. Nothing in here knows about Express or your models.
import { google } from "googleapis";
import { buildEvent } from "./scheduleToCalendar.js";

export const oauthClient = () =>
  new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );

// Deletes the events from the previous sync, then creates one recurring event per slot.
export async function syncSchedule(refreshToken, slots, term, oldEventIds = []) {
  const auth = oauthClient();
  auth.setCredentials({ refresh_token: refreshToken });
  const calendar = google.calendar({ version: "v3", auth });

  for (const id of oldEventIds) {
    try {
      await calendar.events.delete({ calendarId: "primary", eventId: id });
    } catch (_) {
      /* already deleted by the student, ignore */
    }
  }

  const ids = [];
  for (const slot of slots) {
    const res = await calendar.events.insert({
      calendarId: "primary",
      requestBody: buildEvent(slot, term),
    });
    ids.push(res.data.id);
  }
  return ids;
}