import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, logUserActivity, isLiveSupabase, localStore } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { Profile, CreateUserSchema } from '@buttercup/shared';
import { formatFriendlyError } from '../lib/security';
import { ShieldCheck, UserPlus, Trash2, AlertCircle, X, ShieldAlert, Database, RefreshCw, CheckCircle2, Lock } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { fetchBackupStatus, triggerManualBackup } from '../lib/backupClient';

export const UserManagementPage: React.FC = () => {
  const { isSuperAdmin, isAdmin } = useAuth();
  const queryClient = useQueryClient();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'ADMIN' | 'STAFF'>('STAFF');
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<Profile | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const {
    data: backupStatus,
    isFetching: isBackupStatusLoading,
    refetch: refetchBackupStatus
  } = useQuery({
    queryKey: ['super-admin-backup-status'],
    queryFn: fetchBackupStatus,
    enabled: isAdmin && isSuperAdmin && isLiveSupabase,
    retry: false
  });

  const triggerBackupMutation = useMutation({
    mutationFn: async () => {
      if (!isLiveSupabase) {
        throw new Error('Manual GitHub backup trigger requires live Supabase mode.');
      }
      return triggerManualBackup();
    },
    onSuccess: (result) => {
      setBackupFeedback({ type: 'success', text: result.message });
      queryClient.invalidateQueries({ queryKey: ['activity-logs'] });
      setTimeout(() => {
        refetchBackupStatus();
      }, 2500);
    },
    onError: (err: any) => {
      setBackupFeedback({ type: 'error', text: formatFriendlyError(err) });
    }
  });

  // Fetch all profiles - If standard Admin, filter out Super Admin so Admin is unaware of Super Admin existence
  const { data: rawProfiles = [], isLoading } = useQuery({
    queryKey: ['admin-profiles'],
    enabled: isAdmin,
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getProfiles();
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as Profile[];
    }
  });

  // Filter profiles: Super Admin sees all; Admin sees only other Admins & Staff (Super Admin is completely hidden)
  const profiles = rawProfiles.filter((p) => {
    if (isSuperAdmin) return true;
    return p.role !== 'SUPER_ADMIN';
  });

  // Fetch Activity Logs - ONLY for Super Admin
  const { data: logs = [] } = useQuery({
    queryKey: ['admin-activity-logs'],
    enabled: isAdmin && isSuperAdmin,
    queryFn: async () => {
      if (!isSuperAdmin) return [];
      if (!isLiveSupabase) {
        return [
          {
            id: 'l1',
            user_id: '00000000-0000-0000-0000-000000000001',
            user_email: 'buttercup.bms@gmail.com',
            action_type: 'LOGIN',
            module_name: 'AUTH',
            created_at: new Date().toISOString()
          }
        ];
      }
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(25);
      if (error) throw error;
      return data || [];
    }
  });

  const createUserMutation = useMutation({
    mutationFn: async () => {
      // Security rule: Admin can only create STAFF; Super Admin can create ADMIN or STAFF
      const targetRole = isSuperAdmin ? role : 'STAFF';

      const validated = CreateUserSchema.parse({
        email,
        password,
        full_name: fullName,
        role: targetRole
      });

      if (!isLiveSupabase) {
        localStore.saveProfile({
          email: validated.email,
          full_name: validated.full_name,
          role: validated.role as any
        });
        return { success: true };
      }

      // Call secure server-side RPC admin_create_user
      const { data, error } = await supabase.rpc('admin_create_user', {
        new_email: validated.email,
        new_password: validated.password,
        new_full_name: validated.full_name,
        new_role: validated.role
      });

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-profiles'] });
      queryClient.invalidateQueries({ queryKey: ['admin-activity-logs'] });
      setIsModalOpen(false);
      setEmail('');
      setPassword('');
      setFullName('');
      setRole('STAFF');
    },
    onError: (err: any) => {
      setFormError(formatFriendlyError(err, 'Failed to create user account'));
    }
  });

  const deleteUserMutation = useMutation({
    mutationFn: async (userId: string) => {
      if (!isLiveSupabase) {
        localStore.deleteProfile(userId);
        return { success: true };
      }
      const { data, error } = await supabase.rpc('admin_delete_user', {
        target_user_id: userId
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_, deletedUserId) => {
      queryClient.setQueryData(['admin-profiles'], (old: Profile[] = []) =>
        old.filter((p) => p.id !== deletedUserId)
      );
      queryClient.invalidateQueries({ queryKey: ['admin-profiles'] });
      queryClient.invalidateQueries({ queryKey: ['admin-activity-logs'] });
      setDeleteConfirmUser(null);
    },
    onError: (err: any) => {
      alert(formatFriendlyError(err, 'Failed to delete user'));
    }
  });

  // If non-admin tries to view, strictly protect the route
  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-[#222222]">User & Access Control</h1>
            <span
              className={`px-2 py-0.5 rounded-xs text-[10px] font-bold ${
                isSuperAdmin ? 'bg-purple-50 text-purple-700 border border-purple-200' : 'bg-[#FEF2F2] text-[#C62828]'
              }`}
            >
              {isSuperAdmin ? 'SUPER ADMIN ACCESS' : 'ADMIN ACCESS'}
            </span>
          </div>
          <p className="text-xs text-[#6B7280]">
            {isSuperAdmin
              ? 'Full system governance: manage administrators, staff accounts, and monitor audit trails.'
              : 'Manage and coordinate authorized staff accounts.'}
          </p>
        </div>
        <button
          onClick={() => {
            setFormError(null);
            setRole('STAFF');
            setIsModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
        >
          <UserPlus className="w-4 h-4" />
          <span>{isSuperAdmin ? 'Create User Account' : 'Create Staff Account'}</span>
        </button>
      </div>

      {/* Profiles Table */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#222222]">Authorized Operators</h2>
        <div className="bg-white border border-[#E5E7EB] rounded-sm overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F8F8F8] text-[#6B7280]">
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Full Name</th>
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Email Address</th>
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Role</th>
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Registered</th>
                <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {profiles.map((p) => {
                const isSuperAdminAccount = p.role === 'SUPER_ADMIN';
                const canDelete = isSuperAdmin
                  ? !isSuperAdminAccount // Super Admin cannot delete Super Admin accounts
                  : p.role === 'STAFF' || p.role === 'NORMAL_USER'; // Admin can only delete Staff

                return (
                  <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                    <td className="py-2 px-3 font-semibold text-[#222222]">
                      <div className="flex items-center gap-1.5">
                        <span>{p.full_name}</span>
                        {isSuperAdminAccount && (
                          <span className="px-1.5 py-0.2 bg-purple-100 text-purple-800 text-[9px] font-bold rounded-xs">
                            Protected
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-[#4B5563]">{p.email}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-xs font-bold text-[10px] ${
                          p.role === 'SUPER_ADMIN'
                            ? 'bg-purple-100 text-purple-800'
                            : p.role === 'ADMIN'
                            ? 'bg-[#FEF2F2] text-[#C62828]'
                            : 'bg-gray-100 text-[#4B5563]'
                        }`}
                      >
                        {p.role === 'NORMAL_USER' ? 'STAFF' : p.role}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-[#4B5563]">
                      {new Date(p.created_at).toLocaleDateString()}
                    </td>
                    <td className="py-2 px-3 text-right">
                      {canDelete ? (
                        <button
                          onClick={() => setDeleteConfirmUser(p)}
                          className="p-1 text-gray-400 hover:text-[#C62828]"
                          title="Delete User"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <span className="text-[10px] text-gray-400 italic">Protected</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Encrypted Backup Vault - STRICTLY SUPER ADMIN ONLY */}
      {isSuperAdmin && (
        <div className="bg-white border border-[#E5E7EB] rounded-sm p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#C62828]" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#222222]">
                  Encrypted Daily Backup Vault (AES-256)
                </h2>
                <span className="inline-flex items-center gap-1 text-[10px] text-purple-700 bg-purple-50 px-2 py-0.5 rounded-xs border border-purple-200 font-semibold">
                  <Lock className="w-2.5 h-2.5" />
                  Super Admin Only
                </span>
              </div>
              <p className="text-[11px] text-[#6B7280]">
                Automated incremental backup runs daily at 11:59 PM IST into your private Git repository (Venues, Artists, Events, BCE Finance, Feedback, Tasks, Users &amp; Audit Logs — excluding Drive photos/PDF binaries). Triggering manually runs in the background without interrupting users.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => refetchBackupStatus()}
                disabled={!isLiveSupabase || isBackupStatusLoading}
                className="px-2.5 py-1.5 text-xs font-medium border border-[#E5E7EB] text-[#4B5563] rounded-sm hover:bg-gray-50 disabled:opacity-50 inline-flex items-center gap-1.5"
                title="Refresh backup workflow status"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isBackupStatusLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => {
                  setBackupFeedback(null);
                  triggerBackupMutation.mutate();
                }}
                disabled={!isLiveSupabase || triggerBackupMutation.isPending}
                className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-semibold rounded-sm hover:bg-[#B71C1C] disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
              >
                <Database className="w-3.5 h-3.5" />
                {triggerBackupMutation.isPending ? 'Starting...' : 'Backup Now'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#4B5563] bg-[#F8F8F8] border border-[#E5E7EB] rounded-sm px-3 py-2">
            <span>
              <strong className="text-[#222222]">Latest Run:</strong>{' '}
              {!isLiveSupabase
                ? 'Offline Demo Mode'
                : backupStatus?.latestRun
                  ? `${backupStatus.latestRun.status || 'unknown'}${
                      backupStatus.latestRun.conclusion ? ` (${backupStatus.latestRun.conclusion})` : ''
                    } — ${
                      backupStatus.latestRun.createdAt
                        ? new Date(backupStatus.latestRun.createdAt).toLocaleString()
                        : ''
                    }`
                  : backupStatus?.configured === false
                    ? 'Manual trigger not configured on server yet'
                    : 'No runs recorded yet'}
            </span>
            {backupStatus?.repo && (
              <span className="font-mono text-[10px] text-[#6B7280]">
                Workflow Repo: {backupStatus.repo}
              </span>
            )}
          </div>

          {backupFeedback && (
            <div
              className={`p-2.5 text-xs rounded-sm flex items-center gap-2 border ${
                backupFeedback.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-red-50 text-[#C62828] border-red-200'
              }`}
            >
              {backupFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{backupFeedback.text}</span>
            </div>
          )}
        </div>
      )}

      {/* Activity Logs Audit Trail - STRICTLY SUPER ADMIN ONLY */}
      {isSuperAdmin && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#222222]">
              System Activity Audit Trail
            </h2>
            <span className="text-[10px] text-purple-700 bg-purple-50 px-2 py-0.5 rounded-xs border border-purple-200 font-semibold">
              Super Admin Confidential
            </span>
          </div>
          <div className="bg-white border border-[#E5E7EB] rounded-sm overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F8F8] text-[#6B7280]">
                  <th className="py-2 px-3 font-semibold uppercase tracking-wider">Timestamp</th>
                  <th className="py-2 px-3 font-semibold uppercase tracking-wider">Operator</th>
                  <th className="py-2 px-3 font-semibold uppercase tracking-wider">Action</th>
                  <th className="py-2 px-3 font-semibold uppercase tracking-wider">Module</th>
                  <th className="py-2 px-3 font-semibold uppercase tracking-wider">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#6B7280]">
                      No activity logs recorded yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((log: any) => (
                    <tr key={log.id} className="hover:bg-gray-50 text-[11px]">
                      <td className="py-1.5 px-3 text-[#4B5563]">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="py-1.5 px-3 font-medium text-[#222222]">
                        {log.user_email || log.user_id}
                      </td>
                      <td className="py-1.5 px-3">
                        <span className="font-bold text-[#222222]">{log.action_type}</span>
                      </td>
                      <td className="py-1.5 px-3 text-[#4B5563]">{log.module_name}</td>
                      <td className="py-1.5 px-3 text-[#6B7280] font-mono text-[10px]">
                        {log.details ? JSON.stringify(log.details) : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create User Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-sm max-w-sm w-full p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h2 className="text-sm font-bold text-[#222222]">
                {isSuperAdmin ? 'Create Authorized User' : 'Create Staff Account'}
              </h2>
              <button onClick={() => setIsModalOpen(false)}>
                <X className="w-4 h-4 text-gray-400" />
              </button>
            </div>

            {formError && (
              <div className="p-2 bg-red-50 text-[#C62828] text-xs rounded-sm flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                createUserMutation.mutate();
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block font-medium mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Rahul Sharma"
                  className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">Email Address *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="rahul@buttercupevents.com"
                  className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">Temporary Password (min 8 chars) *</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                />
              </div>

              {isSuperAdmin ? (
                <div>
                  <label className="block font-medium mb-1">Role *</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as 'ADMIN' | 'STAFF')}
                    className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                  >
                    <option value="STAFF">STAFF (Operational Module Access)</option>
                    <option value="ADMIN">ADMIN (Full Operations & Staff Management)</option>
                  </select>
                </div>
              ) : (
                <div className="p-2 bg-gray-50 border border-gray-200 rounded-sm">
                  <span className="text-[11px] text-[#6B7280]">
                    Role: <strong>STAFF</strong> (Administrators are authorized to provision Staff accounts only).
                  </span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 border border-[#E5E7EB] rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createUserMutation.isPending}
                  className="px-3 py-1.5 bg-[#C62828] text-white rounded-sm font-medium hover:bg-[#B71C1C]"
                >
                  {createUserMutation.isPending ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Confirm Modal */}
      {deleteConfirmUser && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white p-5 border border-[#E5E7EB] rounded-sm max-w-sm w-full space-y-3">
            <h3 className="text-sm font-bold text-[#222222]">Revoke User Access</h3>
            <p className="text-xs text-[#6B7280]">
              Are you sure you want to delete <strong>{deleteConfirmUser.email}</strong>? They will immediately lose access to the system.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmUser(null)}
                className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => deleteUserMutation.mutate(deleteConfirmUser.id)}
                className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-medium rounded-sm hover:bg-[#B71C1C]"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
