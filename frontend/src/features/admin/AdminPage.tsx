import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, RefreshCw, ShieldCheck, UserPlus } from "lucide-react";
import { apiRequest, ApiError, formatUtcDate, type User, type UserRole } from "../../lib/api";
import { ErrorState, LoadingState } from "../../components/DataState";

interface ModelVersionItem {
  id: number;
  version_tag: string;
  status: string;
  classifier_name: string;
  regressor_name: string;
  timeseries_name: string;
  schema_version: string;
  activated_at: string | null;
  created_at: string;
}

interface AuditEventsResponse {
  items: Array<{
    id: number;
    actor_email: string | null;
    action: string;
    entity_type: string;
    entity_id: string;
    details_json: Record<string, unknown>;
    created_at: string;
  }>;
  total: number;
}

export function AdminPage() {
  const queryClient = useQueryClient();
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("inspector");
  const [adminMsg, setAdminMsg] = useState<string | null>(null);
  const [adminErr, setAdminErr] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => apiRequest<User[]>("/admin/users"),
  });

  const modelsQuery = useQuery({
    queryKey: ["admin-models"],
    queryFn: () => apiRequest<ModelVersionItem[]>("/admin/model-versions"),
  });

  const auditQuery = useQuery({
    queryKey: ["admin-audit"],
    queryFn: () => apiRequest<AuditEventsResponse>("/admin/audit-events?page=1&page_size=25"),
  });

  const createUserMutation = useMutation({
    mutationFn: () =>
      apiRequest<User>("/admin/users", {
        method: "POST",
        body: JSON.stringify({
          email: newEmail,
          full_name: newName,
          password: newPassword,
          role: newRole,
        }),
      }),
    onSuccess: () => {
      setAdminErr(null);
      setAdminMsg("User account created.");
      setNewEmail("");
      setNewName("");
      setNewPassword("");
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
    },
    onError: (err) => setAdminErr(err instanceof ApiError ? err.message : "Failed to create user"),
  });

  const activateModelMutation = useMutation({
    mutationFn: (modelId: number) =>
      apiRequest<ModelVersionItem>(`/admin/model-versions/${modelId}/activate`, {
        method: "POST",
      }),
    onSuccess: (mv) => {
      setAdminErr(null);
      setAdminMsg(`Activated model ${mv.version_tag} and enqueued segment reassessments.`);
      queryClient.invalidateQueries({ queryKey: ["admin-models"] });
      queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
      queryClient.invalidateQueries({ queryKey: ["active-model-metrics"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) => setAdminErr(err instanceof ApiError ? err.message : "Activation failed"),
  });

  const retrainMutation = useMutation({
    mutationFn: () => apiRequest<ModelVersionItem>("/admin/retrain", { method: "POST" }),
    onSuccess: (mv) => {
      setAdminErr(null);
      setAdminMsg(`Trained candidate model ${mv.version_tag}. Review and activate below when ready.`);
      queryClient.invalidateQueries({ queryKey: ["admin-models"] });
      queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
    },
    onError: (err) => setAdminErr(err instanceof ApiError ? err.message : "Retraining failed"),
  });

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    createUserMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">System Administration</h1>
          <p className="mt-0.5 text-xs text-slate-600">
            Manage role-based user accounts, model version activation/rollback, offline retraining, and audit events.
          </p>
        </div>
        <button
          type="button"
          onClick={() => retrainMutation.mutate()}
          disabled={retrainMutation.isPending}
          className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${retrainMutation.isPending ? "animate-spin" : ""}`} />
          <span>{retrainMutation.isPending ? "Retraining..." : "Trigger Offline Retrain"}</span>
        </button>
      </div>

      {adminMsg ? (
        <div className="flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <span>{adminMsg}</span>
        </div>
      ) : null}
      {adminErr ? <ErrorState message={adminErr} /> : null}

      {/* Model Versions */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
          <ShieldCheck className="h-4 w-4 text-blue-600" />
          <h2 className="text-sm font-semibold text-slate-900">Model Versions &amp; Rollback Control</h2>
        </div>
        {modelsQuery.isLoading ? <LoadingState label="Loading model registry..." /> : null}
        {modelsQuery.data ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Version Tag</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Classifier</th>
                  <th className="px-3 py-2.5">Regressor</th>
                  <th className="px-3 py-2.5">Time-Series</th>
                  <th className="px-3 py-2.5">Created (UTC)</th>
                  <th className="px-3 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {modelsQuery.data.map((mv) => (
                  <tr key={mv.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{mv.version_tag}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                          mv.status === "active"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-slate-200 bg-slate-100 text-slate-700"
                        }`}
                      >
                        {mv.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">{mv.classifier_name}</td>
                    <td className="px-3 py-2.5">{mv.regressor_name}</td>
                    <td className="px-3 py-2.5">{mv.timeseries_name}</td>
                    <td className="px-3 py-2.5 tabular-nums text-slate-600">{formatUtcDate(mv.created_at, true)}</td>
                    <td className="px-3 py-2.5">
                      {mv.status !== "active" ? (
                        <button
                          type="button"
                          disabled={activateModelMutation.isPending}
                          onClick={() => activateModelMutation.mutate(mv.id)}
                          className="rounded border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
                        >
                          Activate / Rollback
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-emerald-700">Active in production</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {/* Users Management */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-slate-700" />
          <h2 className="text-sm font-semibold text-slate-900">Users &amp; Roles</h2>
        </div>

        <form onSubmit={handleCreateUser} className="mt-3 grid gap-2 sm:grid-cols-5">
          <input
            type="email"
            required
            placeholder="Email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Full name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <input
            type="password"
            required
            placeholder="Password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="inspector">inspector</option>
            <option value="planner">planner</option>
            <option value="admin">admin</option>
          </select>
          <button
            type="submit"
            disabled={createUserMutation.isPending}
            className="rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Add User
          </button>
        </form>

        {usersQuery.data ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Email</th>
                  <th className="px-3 py-2">Role</th>
                  <th className="px-3 py-2">Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usersQuery.data.map((u) => (
                  <tr key={u.id}>
                    <td className="px-3 py-2 font-medium text-slate-900">{u.full_name}</td>
                    <td className="px-3 py-2 text-slate-600">{u.email}</td>
                    <td className="px-3 py-2 uppercase">{u.role}</td>
                    <td className="px-3 py-2">{u.is_active ? "Active" : "Disabled"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {/* Audit History */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Audit Event Log</h2>
        </div>
        {auditQuery.data ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2">Timestamp (UTC)</th>
                  <th className="px-3 py-2">Actor</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Entity</th>
                  <th className="px-3 py-2">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditQuery.data.items.map((ev) => (
                  <tr key={ev.id}>
                    <td className="px-4 py-2 tabular-nums text-slate-600">{formatUtcDate(ev.created_at, true)}</td>
                    <td className="px-3 py-2 text-slate-700">{ev.actor_email || "system"}</td>
                    <td className="px-3 py-2 font-mono text-[11px] font-semibold text-slate-900">{ev.action}</td>
                    <td className="px-3 py-2 tabular-nums text-slate-600">
                      {ev.entity_type} #{ev.entity_id}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                      {JSON.stringify(ev.details_json)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}
