"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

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

export function BusinessContextProvider({ children }: { children: ReactNode }) {
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [permissions, setPermissions] = useState<string[]>([]);

  useEffect(() => {
    setBusinessId(window.localStorage.getItem(BUSINESS_KEY));
    setStoreId(window.localStorage.getItem(STORE_KEY));
    setReady(true);
  }, [businessId]);

  const setSelection = useCallback((nextBusinessId: string | null, nextStoreId: string | null) => {
    if (nextBusinessId !== businessId) setPermissions([]);
    setBusinessId(nextBusinessId);
    setStoreId(nextStoreId);
    if (nextBusinessId) window.localStorage.setItem(BUSINESS_KEY, nextBusinessId);
    else window.localStorage.removeItem(BUSINESS_KEY);
    if (nextStoreId) window.localStorage.setItem(STORE_KEY, nextStoreId);
    else window.localStorage.removeItem(STORE_KEY);
  }, []);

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
