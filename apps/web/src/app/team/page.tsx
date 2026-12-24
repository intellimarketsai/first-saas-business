"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Store = { id: string; name: string; code: string };
type TeamMember = {
  membershipId: string; userId: string; email: string; displayName: string | null;
  roleKey: string; roleName: string; status: string; storeAccessMode: string;
  employeeCode?: string | null; phone?: string | null; jobTitle?: string | null;
  employmentType?: string | null; startDate?: string | null; staffNotes?: string | null;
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
  const [editingId, setEditingId] = useState("");
  const [editRole, setEditRole] = useState("cashier");
  const [editMode, setEditMode] = useState("selected_stores");
  const [editStoreIds, setEditStoreIds] = useState<string[]>([]);
  const [employeeCode, setEmployeeCode] = useState("");
  const [phone, setPhone] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [employmentType, setEmploymentType] = useState("full_time");
  const [startDate, setStartDate] = useState("");
  const [staffNotes, setStaffNotes] = useState("");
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

  function beginEdit(member: TeamMember) {
    setEditingId(member.membershipId); setEditRole(member.roleKey);
    setEditMode(member.storeAccessMode);
    setEditStoreIds(member.stores.map((store) => store.storeId));
    setEmployeeCode(member.employeeCode ?? ""); setPhone(member.phone ?? "");
    setJobTitle(member.jobTitle ?? ""); setEmploymentType(member.employmentType ?? "full_time");
    setStartDate(member.startDate ?? ""); setStaffNotes(member.staffNotes ?? "");
    setError(""); setMessage("");
  }

  async function saveMember(event: FormEvent) {
    event.preventDefault(); if (!editingId) return;
    setLoading(true); setError(""); setMessage("");
    try {
      await apiRequest(`/team/members/${editingId}`, {
        method: "PATCH", businessId,
        body: {
          roleKey: editRole, storeAccessMode: editMode,
          storeIds: editMode === "selected_stores" ? editStoreIds : [],
          profile: { employeeCode, phone, jobTitle, employmentType: employmentType || null, startDate: startDate || null, notes: staffNotes }
        }
      });
      setEditingId(""); setMessage("Staff profile, role and store access updated."); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to update staff member."); }
    finally { setLoading(false); }
  }

  async function memberAction(membershipId: string, action: "suspend" | "reactivate" | "remove") {
    setLoading(true); setError(""); setMessage("");
    try {
      if (action === "remove") await apiRequest(`/team/members/${membershipId}`, { method: "DELETE", businessId });
      else await apiRequest(`/team/members/${membershipId}/${action}`, { method: "POST", businessId });
      setMessage(action === "remove" ? "Team access removed." : action === "suspend" ? "Staff access suspended." : "Staff access reactivated.");
      if (editingId === membershipId) setEditingId("");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to update team access."); }
    finally { setLoading(false); }
  }

  function toggle(setter: (value: string[]) => void, current: string[], id: string, checked: boolean) {
    setter(checked ? [...new Set([...current, id])] : current.filter((value) => value !== id));
  }

  return <DashboardShell title="Staff & team" description="Manage employee records, roles, store access and membership status.">
    {!canManage ? <div className="panel"><p className="helper-text">Your role does not have team membership management access.</p></div> : <>
    {error && <div className="inline-error">{error}</div>}{message && <div className="success-notice">{message}</div>}
    <div className="module-layout">
      <section className="panel form-panel"><div className="eyebrow">ADD STAFF</div><h2>Invite a team member</h2>
        <div className="setup-note">New employees receive a Supabase invitation. Membership activates after email verification and sign-in. Existing verified users can be added directly.</div>
        <form onSubmit={addMember}>
          <label className="field"><span>Employee email</span><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="field"><span>Initial role</span><select value={roleKey} onChange={(e) => setRoleKey(e.target.value)}><option value="manager">Manager</option><option value="cashier">Cashier</option><option value="inventory">Inventory staff</option><option value="admin">Administrator</option></select></label>
          <label className="field"><span>Store access</span><select value={storeAccessMode} onChange={(e) => setStoreAccessMode(e.target.value)}><option value="selected_stores">Selected stores only</option><option value="all_stores">All stores</option></select></label>
          {storeAccessMode === "selected_stores" && <div className="store-access-list"><span className="field-label">Allowed stores</span>{stores.map((store) => <label className="check-field" key={store.id}><input type="checkbox" checked={selectedStoreIds.includes(store.id)} onChange={(e) => toggle(setSelectedStoreIds, selectedStoreIds, store.id, e.target.checked)} />{store.name} <small>{store.code}</small></label>)}</div>}
          <button className="primary-button" disabled={loading || !email.trim() || (storeAccessMode === "selected_stores" && selectedStoreIds.length === 0)}>{loading ? "Sending invitation…" : "Invite team member"}</button>
        </form>
      </section>
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">STAFF DIRECTORY</div><h2>Employees & memberships</h2></div><span className="count-chip">{members.filter((member) => member.status === "active").length} active</span></div>
        {members.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Employee</th><th>Role</th><th>Staff details</th><th>Store access</th><th>Status</th><th>Actions</th></tr></thead><tbody>{members.map((member) => <tr key={member.membershipId}>
          <td><strong>{member.displayName || member.email}</strong><small>{member.email}</small>{member.employeeCode && <small>Code: {member.employeeCode}</small>}</td>
          <td><span className="tag">{member.roleKey}</span></td>
          <td>{member.jobTitle || "—"}<small>{member.employmentType?.replace("_", " ") || ""}{member.phone ? ` · ${member.phone}` : ""}</small></td>
          <td>{member.storeAccessMode === "all_stores" ? "All stores" : member.stores.map((store) => store.storeName).join(", ") || "No stores"}</td>
          <td>{member.status}</td>
          <td><div className="action-row">{member.roleKey !== "owner" && member.status !== "removed" && <button className="link-button" disabled={loading} onClick={() => beginEdit(member)}>Edit</button>}
          {member.roleKey !== "owner" && member.status === "active" && <button className="link-button" disabled={loading} onClick={() => memberAction(member.membershipId, "suspend")}>Suspend</button>}
          {member.roleKey !== "owner" && member.status === "suspended" && <button className="link-button" disabled={loading} onClick={() => memberAction(member.membershipId, "reactivate")}>Reactivate</button>}
          {member.roleKey !== "owner" && member.status !== "removed" && <button className="link-button danger-link" disabled={loading} onClick={() => memberAction(member.membershipId, "remove")}>Remove</button>}</div></td>
        </tr>)}</tbody></table></div> : <div className="empty-state"><h3>No team members</h3><p>Invite employees to grant access to this business.</p></div>}
      </section>
    </div>
    {editingId && <section className="panel form-panel"><div className="panel-heading"><div><div className="eyebrow">EMPLOYEE RECORD</div><h2>Edit staff details & access</h2></div><button className="link-button" type="button" onClick={() => setEditingId("")}>Close</button></div>
      <form onSubmit={saveMember}>
        <div className="form-grid">
          <label className="field"><span>Employee code</span><input value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value)} maxLength={40} /></label>
          <label className="field"><span>Phone</span><input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} /></label>
          <label className="field"><span>Job title</span><input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} maxLength={80} /></label>
          <label className="field"><span>Employment type</span><select value={employmentType} onChange={(e) => setEmploymentType(e.target.value)}><option value="full_time">Full time</option><option value="part_time">Part time</option><option value="contract">Contract</option><option value="temporary">Temporary</option></select></label>
          <label className="field"><span>Start date</span><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
          <label className="field"><span>Role</span><select value={editRole} onChange={(e) => setEditRole(e.target.value)}><option value="admin">Administrator</option><option value="manager">Manager</option><option value="cashier">Cashier</option><option value="inventory">Inventory staff</option></select></label>
          <label className="field"><span>Store access</span><select value={editMode} onChange={(e) => setEditMode(e.target.value)}><option value="selected_stores">Selected stores only</option><option value="all_stores">All stores</option></select></label>
        </div>
        {editMode === "selected_stores" && <div className="store-access-list"><span className="field-label">Assigned stores</span>{stores.map((store) => <label className="check-field" key={store.id}><input type="checkbox" checked={editStoreIds.includes(store.id)} onChange={(e) => toggle(setEditStoreIds, editStoreIds, store.id, e.target.checked)} />{store.name} <small>{store.code}</small></label>)}</div>}
        <label className="field"><span>Internal staff notes</span><textarea value={staffNotes} onChange={(e) => setStaffNotes(e.target.value)} maxLength={1000} rows={3} /></label>
        <button className="primary-button" disabled={loading || (editMode === "selected_stores" && editStoreIds.length === 0)}>{loading ? "Saving…" : "Save staff record"}</button>
      </form>
    </section>}
    </>}
  </DashboardShell>;
}
