import { createContext, useContext } from "react";

export const AuthContext = createContext(null);

// The logged-in user plus login() and logout(). Provided by AuthProvider.
export function useAuth() {
  return useContext(AuthContext);
}
