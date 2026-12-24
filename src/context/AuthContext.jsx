import { createContext, useContext, useEffect, useState } from "react";
import { supabase } from "../lib/supabase.js";
import { USER_KEY, cachedUser, readCache, notify } from "../lib/offline.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // open straight away for whoever was last here; check with the server after
  const [session, setSession] = useState(() => (cachedUser() ? { user: cachedUser() } : null));
  const [loading, setLoading] = useState(() => !cachedUser());

  useEffect(() => {
    // Offline, the saved login can't refresh, so fall back to who was last here
    const remembered = () => (cachedUser() ? { user: cachedUser() } : null);
    const remember = (next) => {
      localStorage.setItem(USER_KEY, JSON.stringify(next.user));
      setSession(next);
      notify();
    };
    supabase.auth.getSession().then(({ data, error }) => {
      if (data.session) remember(data.session);
      else setSession(error || !navigator.onLine ? remembered() : null);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (next) remember(next);
      else if (event === "SIGNED_OUT") {
        localStorage.removeItem(USER_KEY);
        setSession(null);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const signUp = (email, password, name) =>
    supabase.auth.signUp({ email, password, options: { data: { name } } });
  const signIn = (email, password) => supabase.auth.signInWithPassword({ email, password });
  const signOut = async () => {
    const waiting = session && readCache(session.user.id)?.pending.length;
    if (waiting && !window.confirm(`${waiting} record(s) aren't uploaded yet. Log out anyway? They stay on this phone.`)) return;
    await supabase.auth.signOut({ scope: "local" });
    localStorage.removeItem(USER_KEY);
    setSession(null);
  };

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, loading, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
