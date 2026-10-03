import { useState } from "react";

import { loginRequest } from "../services/authService.js";
import { clearSession, getStoredUser, saveSession } from "../utils/session.js";
import { AuthContext } from "./useAuth.js";

// Holds the logged-in user for the whole app. Read it with useAuth().
export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());

  async function login(email, password) {
    const { token, user: loggedInUser } = await loginRequest(email, password);
    saveSession(token, loggedInUser);
    setUser(loggedInUser);
    return loggedInUser;
  }

  // Requirement 3: logging out discards the token on this device
  function logout() {
    clearSession();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
