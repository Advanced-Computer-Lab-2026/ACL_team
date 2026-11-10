// frontend/src/services/calendarService.js
import api from "./api"; // ADJUST if api.js uses a named export: import { api } from "./api"

// ASSUMES api.js sets baseURL to ".../api" and attaches the login token. If baseURL has no "/api", change "/calendar" to "/api/calendar".
export const getCalendarStatus = () => api.get("/calendar/status").then((r) => r.data);
export const getConnectUrl = () => api.get("/calendar/connect").then((r) => r.data.url);
export const syncCalendar = () => api.post("/calendar/sync").then((r) => r.data);
export const disconnectCalendar = () => api.delete("/calendar/disconnect").then((r) => r.data);