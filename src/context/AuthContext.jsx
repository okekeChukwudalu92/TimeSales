import { createContext, useContext, useEffect, useState } from "react";
import * as db from "../lib/localDb.js";

const { getSession } = db;

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(getSession);

  // keep tabs in step when one logs in or out
  useEffect(() => {
    const sync = () => setSession(getSession());
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const start = async (action) => {
    try {
      const next = await action();
      setSession(next);
      return { data: { session: next }, error: null };
    } catch (error) {
      return { data: { session: null }, error };
    }
  };

  const signUp = (email, password, name) => start(() => db.signUp(email, password, name));
  const signIn = (email, password) => start(() => db.signIn(email, password));

  const signOut = async () => {
    db.signOut();
    setSession(null);
  };

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, loading: false, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
