"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { getSupabaseClient } from "@/lib/supabase";

type BusinessContextValue = {
  businessId: string | null;
  storeId: string | null;
  ready: boolean;
  permissions: string[];
  setPermissions: (permissions: string[]) => void;
  setSelection: (businessId: string | null, storeId: string | null) => void;
  clearSelection: () => void;
};

const BusinessContext = createContext<BusinessContextValue | null>(null);
const BUSINESS_KEY = "ai-bos-business-id";
const STORE_KEY = "ai-bos-store-id";
const USER_KEY = "ai-bos-user-id";

export function BusinessContextProvider({ children }: { children: ReactNode }) {
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let currentUserId: string | null = null;
    const supabaseClient = getSupabaseClient()!;
    if (!supabaseClient) { setReady(true); return; }

    async function initialize() {
      const { data } = await supabaseClient.auth.getUser();
      if (!active) return;
      currentUserId = data.user?.id ?? null;
      const storedUserId = window.localStorage.getItem(USER_KEY);
      if (currentUserId && currentUserId === storedUserId) {
        setBusinessId(window.localStorage.getItem(BUSINESS_KEY));
        setStoreId(window.localStorage.getItem(STORE_KEY));
      } else {
        window.localStorage.removeItem(BUSINESS_KEY);
        window.localStorage.removeItem(STORE_KEY);
        if (currentUserId) window.localStorage.setItem(USER_KEY, currentUserId);
        else window.localStorage.removeItem(USER_KEY);
        setBusinessId(null); setStoreId(null);
      }
      setUserId(currentUserId);
      setReady(true);
      const { data: listener } = supabaseClient.auth.onAuthStateChange((_event, session) => {
        const nextUserId = session?.user.id ?? null;
        if (nextUserId !== currentUserId) {
          currentUserId = nextUserId;
          window.localStorage.removeItem(BUSINESS_KEY);
          window.localStorage.removeItem(STORE_KEY);
          if (nextUserId) window.localStorage.setItem(USER_KEY, nextUserId);
          else window.localStorage.removeItem(USER_KEY);
          setBusinessId(null); setStoreId(null); setPermissions([]);
          setUserId(nextUserId);
        }
      });
      if (!active) listener.subscription.unsubscribe();
      else cleanupListener = () => listener.subscription.unsubscribe();
    }
    let cleanupListener = () => {};
    void initialize().catch(() => { if (active) setReady(true); });
    return () => { active = false; cleanupListener(); };
  }, []);

  const setSelection = useCallback((nextBusinessId: string | null, nextStoreId: string | null) => {
    if (nextBusinessId !== businessId) setPermissions([]);
    setBusinessId(nextBusinessId);
    setStoreId(nextStoreId);
    if (nextBusinessId) window.localStorage.setItem(BUSINESS_KEY, nextBusinessId);
    else window.localStorage.removeItem(BUSINESS_KEY);
    if (nextStoreId) window.localStorage.setItem(STORE_KEY, nextStoreId);
    else window.localStorage.removeItem(STORE_KEY);
    if (userId) window.localStorage.setItem(USER_KEY, userId);
  }, [businessId, userId]);

  const clearSelection = useCallback(() => { setSelection(null, null); setPermissions([]); }, [setSelection]);

  return (
    <BusinessContext.Provider value={{ businessId, storeId, ready, permissions, setPermissions, setSelection, clearSelection }}>
      {children}
    </BusinessContext.Provider>
  );
}

export function useBusinessContext() {
  const value = useContext(BusinessContext);
  if (!value) throw new Error("useBusinessContext must be used inside BusinessContextProvider.");
  return value;
}
