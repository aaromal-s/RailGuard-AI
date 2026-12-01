import React, { createContext, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest, setCsrfToken, type SessionInfo, type User } from "../lib/api";

interface AuthContextValue {
  user: User | null;
  demoMode: boolean;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  demoLogin: (role: "inspector" | "planner" | "admin") => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [demoMode, setDemoMode] = useState(true);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  const refreshSession = async () => {
    if (!document.cookie.includes("rail_csrf=")) {
      setUser(null);
      setCsrfToken(null);
      setLoading(false);
      return;
    }
    try {
      const sess = await apiRequest<SessionInfo>("/auth/me");
      setUser(sess.user);
      setDemoMode(sess.demo_mode);
      setCsrfToken(sess.csrf_token);
    } catch {
      setUser(null);
      setCsrfToken(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshSession();
  }, []);

  const login = async (email: string, password: string) => {
    const sess = await apiRequest<SessionInfo>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setUser(sess.user);
    setDemoMode(sess.demo_mode);
    setCsrfToken(sess.csrf_token);
    queryClient.clear();
  };

  const demoLogin = async (role: "inspector" | "planner" | "admin") => {
    const sess = await apiRequest<SessionInfo>("/auth/demo-login", {
      method: "POST",
      body: JSON.stringify({ role }),
    });
    setUser(sess.user);
    setDemoMode(sess.demo_mode);
    setCsrfToken(sess.csrf_token);
    queryClient.clear();
  };

  const logout = async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      setCsrfToken(null);
      queryClient.clear();
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, demoMode, loading, login, demoLogin, logout, refreshSession }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
