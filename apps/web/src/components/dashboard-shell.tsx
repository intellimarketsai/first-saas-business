"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { apiRequest } from "@/lib/api";
import { getSupabaseClient } from "@/lib/supabase";
import { AuthGate } from "./auth-gate";
import { useBusinessContext } from "./business-context";

type Business = { id: string; name: string; roleKey: string; currencyCode: string; timeZone: string };
type Store = { id: string; name: string; code: string; timeZone: string };
type PromoState = { active: boolean; endAt: string; remainingDays: number };

const navigation = [
  { href: "/dashboard", label: "Overview", icon: "◫" },
  { href: "/setup", label: "Store setup", icon: "✓" },
  { href: "/billing", label: "Subscription & billing", icon: "₹", permission: "billing.manage" },
  { href: "/integrations", label: "Hardware & integrations", icon: "⌘", permission: "integrations.manage" },
  { href: "/pos", label: "Point of sale", icon: "▣", permission: "pos.sell" },
  { href: "/products", label: "Products", icon: "▤", permission: "products.read" },
  { href: "/customers", label: "Customers", icon: "♙", permission: "sales.read" },
  { href: "/team", label: "Team & access", icon: "♧", permission: "members.manage" },
  { href: "/inventory", label: "Inventory", icon: "▥", permission: "inventory.read" },
  { href: "/purchasing", label: "Purchasing", icon: "↙", permission: "purchasing.manage" },
  { href: "/sales", label: "Sales & returns", icon: "↗", permission: "sales.read" },
  { href: "/reports", label: "Reports & BI", icon: "▥", permission: "reports.read" },
  { href: "/ai-agents", label: "AI intelligence", icon: "✧", permission: "reports.read" },
  { href: "/expenses", label: "Expenses", icon: "−", permission: "finance.manage" },
  { href: "/accounting", label: "Accounting", icon: "∑", permission: "finance.manage" },
  { href: "/operations", label: "Store operations", icon: "◷", permission: "stores.manage" },
  { href: "/stores", label: "Store management", icon: "⌂", permission: "stores.manage" }
];

export function DashboardShell({ children, title, description }: {
  children: ReactNode; title: string; description?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { businessId, storeId, ready: contextReady, permissions, setPermissions, setSelection, clearSelection } = useBusinessContext();
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [promo, setPromo] = useState<PromoState | null>(null);

  useEffect(() => {
    if (!contextReady) return;
    let active = true;
    apiRequest<{ businesses: Business[] }>("/businesses").then(({ businesses: rows }) => {
      if (!active) return;
      setBusinesses(rows);
      if (!rows.length) {
        router.replace("/onboarding");
        return;
      }
      const selected = rows.find((row) => row.id === businessId) ?? rows[0];
      if (selected.id !== businessId) setSelection(selected.id, null);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Unable to load businesses.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [businessId, contextReady, router, setSelection]);

  useEffect(() => {
    if (!contextReady || !businessId) return;
    let active = true;
    apiRequest<{ stores: Store[] }>(`/businesses/${businessId}/stores`).then(({ stores: rows }) => {
      if (!active) return;
      setStores(rows);
      const selected = rows.find((row) => row.id === storeId) ?? rows[0];
      setSelection(businessId, selected?.id ?? null);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Unable to load stores.");
    });
    return () => { active = false; };
  }, [businessId, contextReady, setSelection, storeId]);

  useEffect(() => {
    if (!contextReady || !businessId) { setPromo(null); return; }
    let mounted = true;
    const refreshPromo = () => {
      apiRequest<PromoState>("/saas/promo", { businessId })
        .then((result) => { if (mounted) setPromo(result); })
        .catch(() => { if (mounted) setPromo(null); });
    };
    refreshPromo();
    const timer = window.setInterval(refreshPromo, 60000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [businessId, contextReady]);

  useEffect(() => {
    if (!contextReady || !businessId) return;
    let active = true;
    apiRequest<{ context: { permissions: string[] } }>("/business-context", { businessId, storeId })
      .then(({ context }) => { if (active) setPermissions(context.permissions); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load access permissions."); });
    return () => { active = false; };
  }, [businessId, contextReady, setPermissions, storeId]);

  const selectedBusiness = useMemo(() => businesses.find((row) => row.id === businessId) ?? null, [businesses, businessId]);
  const selectedStore = useMemo(() => stores.find((row) => row.id === storeId) ?? null, [stores, storeId]);

  async function signOut() {
    const supabase = getSupabaseClient();
    await supabase?.auth.signOut();
    clearSelection();
    router.replace("/login");
  }

  return (
    <AuthGate>
      <div className="app-shell">
        <aside className="app-sidebar">
          <Link href="/dashboard" className="app-brand"><span className="app-brand-mark">K</span><span>Kinbu — Business OS</span></Link>
          <div className="sidebar-caption">WORKSPACE</div>
          <nav className="app-nav">
            {navigation.filter((item) => !("permission" in item) || !item.permission || permissions.includes(item.permission)).map((item) => (
              <Link key={item.href} href={item.href} className={pathname === item.href ? "app-nav-link active" : "app-nav-link"}>
                <span className="nav-icon">{item.icon}</span>{item.label}
              </Link>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="environment-label"><span className="environment-dot" />Kinbu workspace</div>
            <button className="text-button" onClick={signOut}>Sign out</button>
          </div>
        </aside>
        <main className="app-main">
          <header className="app-topbar">
            <div><div className="eyebrow">RETAIL OPERATIONS</div><h1>{title}</h1>{description && <p className="page-description">{description}</p>}</div>
            <div className="context-selectors">
              <label><span>Business</span><select value={businessId ?? ""} onChange={(event) => setSelection(event.target.value, null)} disabled={loading}>
                {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
              </select></label>
              <label><span>Store</span><select value={storeId ?? ""} onChange={(event) => setSelection(businessId, event.target.value)} disabled={loading || !stores.length}>
                {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
              </select></label>
            </div>
          </header>
          {promo?.active && <div className="app-promo-banner" role="status"><strong>✦ New Year Launch Offer Active:</strong> Free Scale (Unlimited) access until 1 Feb 2027 <span>{promo.remainingDays} days remaining</span></div>}
          {error && <div className="inline-error">{error}</div>}
          {loading || !selectedBusiness ? <div className="panel loading-panel">Loading workspace…</div> :
            !selectedStore ? <div className="panel empty-state"><h2>No accessible store</h2><p>Ask a business administrator to assign store access.</p></div> :
            <div className="page-content">{children}</div>}
        </main>
      </div>
    </AuthGate>
  );
}
