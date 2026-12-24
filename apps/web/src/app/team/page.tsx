"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Store = { id: string; name: string; code: string };
type TeamMember = {
  membershipId: string; userId: string; email: string; displayName: string | null;
  roleKey: string; roleName: string; status: string; storeAccessMode: string;
  stores: Array<{ storeId: string; storeName: string; storeCode: string }>;
};

export default function TeamPage() {
  const { businessId, storeId, permissions } = useBusinessContext();
  const canManage = permissions.includes("members.manage");
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [email, setEmail] = useState("");
  const [roleKey, setRoleKey] = useState("cashier");
  const [storeAccessMode, setStoreAccessMode] = useState("selected_stores");
  const [selectedStoreIds, setSelectedStoreIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId || !canManage) return;
    const [memberResult, storeResult] = await Promise.all([
      apiRequest<{ members: TeamMember[] }>("/team/members", { businessId }),
      apiRequest<{ stores: Store[] }>(`/businesses/${businessId}/stores`)
    ]);
    setMembers(memberResult.members); setStores(storeResult.stores);
    setSelectedStoreIds((current) => current.length ? current.filter((id) => storeResult.stores.some((store) => store.id === id)) : storeId ? [storeId] : storeResult.stores.slice(0, 1).map((store) => store.id));
  }, [businessId, storeId, canManage]);
  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load team.")); }, [refresh]);

  async function addMember(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setMessage("");
    try {
      const result = await apiRequest<{ invitationSent?: boolean }>("/team/invitations", {
        method: "POST", businessId,
        body: { email, roleKey, storeAccessMode, storeIds: storeAccessMode === "selected_stores" ? selectedStoreIds : [] }
      });
      setEmail(""); setMessage(result.invitationSent ? "Invitation email sent. Access activates after the employee verifies their account and signs in." : "Existing verified user added to the business."); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to add team member."); }
    finally { setLoading(false); }
  }

  async function removeMember(membershipId: string) {
    setLoading(true); setError(""); setMessage("");
    try {
      await apiRequest(`/team/members/${membershipId}`, { method: "DELETE", businessId });
      setMessage("Team access removed."); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to remove team member."); }
    finally { setLoading(false); }
  }

  function toggleStore(id: string, checked: boolean) {
    setSelectedStoreIds((current) => checked ? [...new Set([...current, id])] : current.filter((value) => value !== id));
  }

  return <DashboardShell title="Team & access" description="Invite employees, assign roles and restrict them to selected stores.">
    {!canManage ? <div className="panel"><p className="helper-text">Your role does not have team membership management access.</p></div> : <>
    {error && <div className="inline-error">{error}</div>}{message && <div className="success-notice">{message}</div>}
    <div className="module-layout">
      <section className="panel form-panel"><div className="eyebrow">INVITE TEAM MEMBER</div><h2>Send an access invitation</h2>
        <div className="setup-note">New employees receive a Supabase invitation email. Their membership becomes active only after they verify the account and sign in. Existing verified users can be added directly.</div>
        <form onSubmit={addMember}>
          <label className="field"><span>Employee email</span><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="field"><span>Role</span><select value={roleKey} onChange={(e) => setRoleKey(e.target.value)}><option value="manager">Manager</option><option value="cashier">Cashier</option><option value="inventory">Inventory staff</option><option value="admin">Administrator</option></select></label>
          <label className="field"><span>Store access</span><select value={storeAccessMode} onChange={(e) => setStoreAccessMode(e.target.value)}><option value="selected_stores">Selected stores only</option><option value="all_stores">All stores</option></select></label>
          {storeAccessMode === "selected_stores" && <div className="store-access-list"><span className="field-label">Allowed stores</span>{stores.map((store) => <label className="check-field" key={store.id}><input type="checkbox" checked={selectedStoreIds.includes(store.id)} onChange={(e) => toggleStore(store.id, e.target.checked)} />{store.name} <small>{store.code}</small></label>)}</div>}
          <button className="primary-button" disabled={loading || !email.trim() || (storeAccessMode === "selected_stores" && selectedStoreIds.length === 0)}>{loading ? "Sending invitation…" : "Invite team member"}</button>
        </form>
      </section>
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">BUSINESS MEMBERSHIPS</div><h2>Team members</h2></div><span className="count-chip">{members.filter((member) => member.status === "active").length} active</span></div>
        {members.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Employee</th><th>Role</th><th>Store access</th><th>Status</th><th></th></tr></thead><tbody>{members.map((member) => <tr key={member.membershipId}><td><strong>{member.displayName || member.email}</strong><small>{member.email}</small></td><td><span className="tag">{member.roleKey}</span></td><td>{member.storeAccessMode === "all_stores" ? "All stores" : member.stores.map((store) => store.storeName).join(", ") || "No stores"}</td><td>{member.status}</td><td>{member.roleKey !== "owner" && member.status !== "removed" && <button className="link-button danger-link" disabled={loading} onClick={() => removeMember(member.membershipId)}>Remove</button>}</td></tr>)}</tbody></table></div> : <div className="empty-state"><h3>No team members</h3><p>Add verified employees to grant access to this business.</p></div>}
      </section>
    </div>
    </>}
  </DashboardShell>;
}
