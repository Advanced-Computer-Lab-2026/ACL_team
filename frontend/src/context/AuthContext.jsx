import { useEffect, useState } from "react";

import { fetchMe, loginRequest } from "../services/authService.js";
import {
  clearSession,
  getStoredUser,
  getToken,
  saveSession,
} from "../utils/session.js";
import { AuthContext } from "./useAuth.js";

// Holds the logged-in user for the whole app. Read it with useAuth().
export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [currentTerm, setCurrentTerm] = useState(null);

  // Refresh the stored user from the server, so a changed role or name shows
  // up on the next visit. A deactivated account gets a 401 here, and api.js
  // then logs it out. Network errors keep the stored session.
  function refreshUser() {
    const token = getToken();

    if (!token) {
      return;
    }

    fetchMe()
      .then((data) => {
        saveSession(token, data.user);
        setUser(data.user);
        setCurrentTerm(data.currentTerm);
      })
      .catch(() => {});
  }

  useEffect(refreshUser, []);

  async function login(email, password) {
    const { token, user: loggedInUser } = await loginRequest(email, password);
    saveSession(token, loggedInUser);
    setUser(loggedInUser);
    refreshUser();
    return loggedInUser;
  }

  // Requirement 3: logging out discards the token on this device
  function logout() {
    clearSession();
    setUser(null);
    setCurrentTerm(null);
  }

  return (
    <AuthContext.Provider value={{ user, currentTerm, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
