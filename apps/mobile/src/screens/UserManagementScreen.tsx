import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert
} from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import { useMobileAuth } from '../context/MobileAuthContext';
import { Profile, CreateUserSchema } from '@buttercup/shared';
import {
  ShieldCheck,
  UserPlus,
  Trash2,
  X,
  History,
  Lock,
  Mail,
  User,
  Database,
  RefreshCw
} from 'lucide-react-native';
import { fetchMobileBackupStatus, triggerMobileManualBackup } from '../lib/backupClient';

export const UserManagementScreen: React.FC = () => {
  const { isSuperAdmin, isAdmin } = useMobileAuth();
  const queryClient = useQueryClient();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'ADMIN' | 'STAFF'>('STAFF');
  const [formError, setFormError] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // 1. Fetch Profiles
  const { data: rawProfiles = [], isLoading: isProfilesLoading } = useQuery({
    queryKey: ['mobile-profiles'],
    enabled: isAdmin,
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getProfiles();
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as Profile[];
    }
  });

  // Filter: Super Admin sees all; Admin sees non-super-admin
  const profiles = rawProfiles.filter((p) => {
    if (isSuperAdmin) return true;
    return p.role !== 'SUPER_ADMIN';
  });

  // 2. Fetch Audit Logs (Super Admin only)
  const { data: logs = [] } = useQuery({
    queryKey: ['mobile-activity-logs'],
    queryFn: async () => {
      if (!isSuperAdmin) return [];
      if (!isLiveSupabase) return mobileStore.getActivityLogs();
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20);
      if (error) throw error;
      return data || [];
    },
    enabled: isSuperAdmin
  });

  const {
    data: backupStatus,
    isFetching: isBackupStatusLoading,
    refetch: refetchBackupStatus
  } = useQuery({
    queryKey: ['mobile-super-admin-backup-status'],
    queryFn: fetchMobileBackupStatus,
    enabled: isSuperAdmin && isLiveSupabase,
    retry: false
  });

  const triggerBackupMutation = useMutation({
    mutationFn: async () => {
      if (!isLiveSupabase) {
        throw new Error('Manual backup trigger requires live Supabase mode.');
      }
      return triggerMobileManualBackup();
    },
    onSuccess: (result) => {
      setBackupNotice({ type: 'success', text: result.message });
      queryClient.invalidateQueries({ queryKey: ['mobile-activity-logs'] });
      setTimeout(() => {
        refetchBackupStatus();
      }, 2500);
    },
    onError: (err: any) => {
      setBackupNotice({ type: 'error', text: err?.message || 'Could not trigger backup.' });
    }
  });

  // Create User Mutation
  const createUserMutation = useMutation({
    mutationFn: async () => {
      const targetRole = isSuperAdmin ? role : 'STAFF';

      const validated = CreateUserSchema.parse({
        email,
        password,
        full_name: fullName,
        role: targetRole
      });

      if (!isLiveSupabase) {
        mobileStore.saveProfile({
          email: validated.email,
          full_name: validated.full_name,
          role: validated.role as any
        });
        mobileStore.logActivity('CREATE', 'USER_MANAGEMENT', {
          created_user_email: validated.email,
          role: validated.role
        });
        return { success: true };
      }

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
      queryClient.invalidateQueries({ queryKey: ['mobile-profiles'] });
      queryClient.invalidateQueries({ queryKey: ['mobile-activity-logs'] });
      closeModal();
    },
    onError: (err: any) => {
      setFormError(err.message || 'Failed to create user account');
    }
  });

  // Delete User Mutation
  const deleteUserMutation = useMutation({
    mutationFn: async (userId: string) => {
      if (!isLiveSupabase) {
        mobileStore.deleteProfile(userId);
        return { success: true };
      }
      const { data, error } = await supabase.rpc('admin_delete_user', {
        target_user_id: userId
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_, deletedId) => {
      queryClient.setQueryData(['mobile-profiles'], (old: Profile[] = []) =>
        old.filter((p) => p.id !== deletedId)
      );
      queryClient.invalidateQueries({ queryKey: ['mobile-profiles'] });
      queryClient.invalidateQueries({ queryKey: ['mobile-activity-logs'] });
    },
    onError: (err: any) => {
      Alert.alert('Access Control Error', err.message || 'Failed to delete user');
    }
  });

  const openCreateModal = () => {
    setFullName('');
    setEmail('');
    setPassword('');
    setRole('STAFF');
    setFormError(null);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setFormError(null);
  };

  if (!isAdmin) {
    return (
      <View style={styles.unauthorizedBox}>
        <ShieldCheck size={48} color={colors.textSecondary} />
        <Text style={styles.unauthorizedTitle}>Access Restricted</Text>
        <Text style={styles.unauthorizedText}>
          User & Access Control requires administrative credentials.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={styles.screenTitle}>User & Access</Text>
            <View
              style={[
                styles.accessBadge,
                { backgroundColor: isSuperAdmin ? '#F3E8FF' : colors.primaryLight }
              ]}
            >
              <Text
                style={[
                  styles.accessBadgeText,
                  { color: isSuperAdmin ? '#7E22CE' : colors.primary }
                ]}
              >
                {isSuperAdmin ? 'SUPER ADMIN' : 'ADMIN'}
              </Text>
            </View>
          </View>
          <Text style={styles.screenSubtitle}>
            {isSuperAdmin
              ? 'Govern administrative operators & audit trail'
              : 'Manage operational staff accounts'}
          </Text>
        </View>

        <TouchableOpacity style={styles.createBtn} onPress={openCreateModal}>
          <UserPlus size={15} color="#FFFFFF" />
          <Text style={styles.createBtnText}>New User</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Operators List Section */}
        <Text style={styles.sectionHeading}>AUTHORIZED OPERATORS ({profiles.length})</Text>

        {profiles.map((p) => {
          const isSuperAccount = p.role === 'SUPER_ADMIN';
          const canDelete = isSuperAdmin ? !isSuperAccount : p.role === 'STAFF';

          return (
            <View key={p.id} style={styles.profileCard}>
              <View style={styles.profileHeader}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.profileName}>{p.full_name}</Text>
                    {isSuperAccount ? (
                      <View style={styles.protectedBadge}>
                        <Text style={styles.protectedBadgeText}>Protected</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.profileEmail}>{p.email}</Text>
                </View>

                {/* Role Pill */}
                <View
                  style={[
                    styles.rolePill,
                    {
                      backgroundColor:
                        p.role === 'SUPER_ADMIN'
                          ? '#F3E8FF'
                          : p.role === 'ADMIN'
                          ? colors.primaryLight
                          : colors.surfaceSubtle
                    }
                  ]}
                >
                  <Text
                    style={[
                      styles.rolePillText,
                      {
                        color:
                          p.role === 'SUPER_ADMIN'
                            ? '#7E22CE'
                            : p.role === 'ADMIN'
                            ? colors.primary
                            : colors.textSecondary
                      }
                    ]}
                  >
                    {p.role}
                  </Text>
                </View>
              </View>

              <View style={styles.profileFooter}>
                <Text style={styles.profileDate}>
                  Registered: {new Date(p.created_at).toLocaleDateString()}
                </Text>

                {canDelete ? (
                  <TouchableOpacity
                    style={styles.deleteUserBtn}
                    onPress={() => {
                      Alert.alert(
                        'Revoke User Access',
                        `Are you sure you want to delete ${p.email}? They will immediately lose access.`,
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Delete',
                            style: 'destructive',
                            onPress: () => deleteUserMutation.mutate(p.id)
                          }
                        ]
                      );
                    }}
                  >
                    <Trash2 size={14} color={colors.primary} />
                    <Text style={styles.deleteUserText}>Revoke</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.protectedText}>Primary Account</Text>
                )}
              </View>
            </View>
          );
        })}

        {/* Encrypted Backup Vault (Super Admin Only) */}
        {isSuperAdmin && (
          <View style={styles.backupCard}>
            <View style={styles.backupHeader}>
              <View style={styles.backupTitleRow}>
                <Database size={16} color={colors.primary} />
                <Text style={styles.backupTitle}>ENCRYPTED BACKUP VAULT (AES-256)</Text>
              </View>
              <View style={styles.superAdminTag}>
                <Lock size={10} color="#7E22CE" />
                <Text style={styles.superAdminTagText}>SUPER ADMIN</Text>
              </View>
            </View>
            <Text style={styles.backupDesc}>
              Daily automatic incremental backup runs at 11:59 PM IST (metadata + all app records, excluding Drive photos/PDF binaries). Manual backup runs silently in the background.
            </Text>
            <View style={styles.backupStatusBox}>
              <Text style={styles.backupStatusLabel}>
                Latest Run:{' '}
                <Text style={styles.backupStatusValue}>
                  {!isLiveSupabase
                    ? 'Offline Demo Mode'
                    : backupStatus?.latestRun
                      ? `${backupStatus.latestRun.status || 'unknown'}${
                          backupStatus.latestRun.conclusion
                            ? ` (${backupStatus.latestRun.conclusion})`
                            : ''
                        }`
                      : backupStatus?.configured === false
                        ? 'Manual trigger not configured on server yet'
                        : 'Ready'}
                </Text>
              </Text>
            </View>
            {backupNotice && (
              <View
                style={[
                  styles.backupNoticeBox,
                  backupNotice.type === 'success'
                    ? styles.backupNoticeSuccess
                    : styles.backupNoticeError
                ]}
              >
                <Text
                  style={[
                    styles.backupNoticeText,
                    backupNotice.type === 'success'
                      ? styles.backupNoticeSuccessText
                      : styles.backupNoticeErrorText
                  ]}
                >
                  {backupNotice.text}
                </Text>
              </View>
            )}
            <View style={styles.backupActions}>
              <TouchableOpacity
                style={styles.backupRefreshBtn}
                onPress={() => refetchBackupStatus()}
                disabled={!isLiveSupabase || isBackupStatusLoading}
              >
                <RefreshCw size={13} color={colors.textSecondary} />
                <Text style={styles.backupRefreshText}>Refresh</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.backupTriggerBtn,
                  (!isLiveSupabase || triggerBackupMutation.isPending) && { opacity: 0.6 }
                ]}
                onPress={() => {
                  setBackupNotice(null);
                  triggerBackupMutation.mutate();
                }}
                disabled={!isLiveSupabase || triggerBackupMutation.isPending}
              >
                <Database size={13} color="#FFFFFF" />
                <Text style={styles.backupTriggerText}>
                  {triggerBackupMutation.isPending ? 'Starting...' : 'Backup Now'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Audit Trail Section (Super Admin Only) */}
        {isSuperAdmin && (
          <View style={styles.auditSection}>
            <View style={styles.auditHeader}>
              <History size={15} color="#7E22CE" />
              <Text style={styles.auditTitle}>SYSTEM ACTIVITY AUDIT TRAIL</Text>
            </View>

            {logs.length === 0 ? (
              <Text style={styles.emptyLogsText}>No recent audit activities recorded.</Text>
            ) : (
              logs.map((log: any, idx: number) => (
                <View key={log.id || idx} style={styles.logRow}>
                  <View style={styles.logTop}>
                    <Text style={styles.logAction}>{log.action_type}</Text>
                    <Text style={styles.logModule}>{log.module_name}</Text>
                    <Text style={styles.logDate}>
                      {new Date(log.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </Text>
                  </View>
                  <Text style={styles.logOperator}>{log.user_email}</Text>
                  {log.details ? (
                    <Text style={styles.logDetails} numberOfLines={2}>
                      {typeof log.details === 'string'
                        ? log.details
                        : JSON.stringify(log.details)}
                    </Text>
                  ) : null}
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      {/* Create User Modal */}
      <Modal visible={isModalOpen} transparent animationType="slide" onRequestClose={closeModal}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Create Authorized Operator</Text>
              <TouchableOpacity onPress={closeModal}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {formError ? (
              <View style={styles.errorAlert}>
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            ) : null}

            <ScrollView style={{ marginVertical: 12 }}>
              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Full Name *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g., Ananya Sharma"
                  value={fullName}
                  onChangeText={setFullName}
                />
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Email Address *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="operator@buttercupevents.com"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                />
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Temporary Password (min 8 chars) *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="••••••••••••"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                />
              </View>

              {/* Role Selection (Super Admin only can create ADMIN) */}
              {isSuperAdmin ? (
                <View style={styles.formField}>
                  <Text style={styles.fieldLabel}>Role *</Text>
                  <View style={styles.roleSelector}>
                    <TouchableOpacity
                      style={[
                        styles.roleSelectBtn,
                        role === 'STAFF' && styles.roleSelectBtnActive
                      ]}
                      onPress={() => setRole('STAFF')}
                    >
                      <Text
                        style={[
                          styles.roleSelectBtnText,
                          role === 'STAFF' && styles.roleSelectBtnTextActive
                        ]}
                      >
                        STAFF
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.roleSelectBtn,
                        role === 'ADMIN' && styles.roleSelectBtnActive
                      ]}
                      onPress={() => setRole('ADMIN')}
                    >
                      <Text
                        style={[
                          styles.roleSelectBtnText,
                          role === 'ADMIN' && styles.roleSelectBtnTextActive
                        ]}
                      >
                        ADMIN
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.cancelBtn} onPress={closeModal}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveBtn}
                onPress={() => createUserMutation.mutate()}
                disabled={createUserMutation.isPending}
              >
                <Text style={styles.saveBtnText}>
                  {createUserMutation.isPending ? 'Creating...' : 'Create Account'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  screenTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary
  },
  accessBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 3
  },
  accessBadgeText: {
    fontSize: 9,
    fontWeight: '800'
  },
  screenSubtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1
  },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 4
  },
  createBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700'
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32
  },
  sectionHeading: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: 8
  },
  profileCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 8
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between'
  },
  profileName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary
  },
  protectedBadge: {
    backgroundColor: '#F3E8FF',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 2
  },
  protectedBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#7E22CE'
  },
  profileEmail: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2
  },
  rolePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 3
  },
  rolePillText: {
    fontSize: 10,
    fontWeight: '800'
  },
  profileFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border
  },
  profileDate: {
    fontSize: 10,
    color: colors.textSecondary
  },
  deleteUserBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  deleteUserText: {
    fontSize: 11,
    color: colors.primary,
    fontWeight: '700'
  },
  protectedText: {
    fontSize: 10,
    color: colors.textMuted,
    fontStyle: 'italic'
  },
  auditSection: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginTop: 14
  },
  auditHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    marginBottom: 8
  },
  backupCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    padding: 12,
    marginTop: 14,
    gap: 8
  },
  backupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  backupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1
  },
  backupTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 0.4
  },
  superAdminTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FAF5FF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    borderRadius: 3,
    paddingHorizontal: 6,
    paddingVertical: 2
  },
  superAdminTagText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#7E22CE'
  },
  backupDesc: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.textSecondary
  },
  backupStatusBox: {
    backgroundColor: '#F8F8F8',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  backupStatusLabel: {
    fontSize: 11,
    color: colors.textSecondary
  },
  backupStatusValue: {
    fontWeight: '700',
    color: colors.textPrimary
  },
  backupNoticeBox: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 7
  },
  backupNoticeSuccess: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0'
  },
  backupNoticeError: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA'
  },
  backupNoticeText: {
    fontSize: 11,
    fontWeight: '600'
  },
  backupNoticeSuccessText: {
    color: '#065F46'
  },
  backupNoticeErrorText: {
    color: '#991B1B'
  },
  backupActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 2
  },
  backupRefreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF'
  },
  backupRefreshText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary
  },
  backupTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 4,
    backgroundColor: colors.primary
  },
  backupTriggerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF'
  },
  auditTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#7E22CE',
    letterSpacing: 0.5
  },
  emptyLogsText: {
    fontSize: 11,
    color: colors.textSecondary,
    paddingVertical: 8
  },
  logRow: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceSubtle
  },
  logTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  logAction: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primary
  },
  logModule: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary
  },
  logDate: {
    fontSize: 10,
    color: colors.textMuted,
    marginLeft: 'auto'
  },
  logOperator: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textPrimary,
    marginTop: 2
  },
  logDetails: {
    fontSize: 10,
    color: colors.textSecondary,
    fontFamily: 'monospace',
    marginTop: 2
  },
  unauthorizedBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24
  },
  unauthorizedTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 12
  },
  unauthorizedText: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 4
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end'
  },
  modalContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    maxHeight: '85%',
    padding: 16
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary
  },
  errorAlert: {
    backgroundColor: colors.primaryLight,
    padding: 8,
    borderRadius: 4,
    marginTop: 8
  },
  errorText: {
    fontSize: 11,
    color: colors.primary,
    fontWeight: '600'
  },
  formField: {
    marginBottom: 10
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4
  },
  textInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    color: colors.textPrimary,
    backgroundColor: '#FFFFFF'
  },
  roleSelector: {
    flexDirection: 'row',
    gap: 8
  },
  roleSelectBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF'
  },
  roleSelectBtnActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight
  },
  roleSelectBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary
  },
  roleSelectBtnTextActive: {
    color: colors.primary
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border
  },
  cancelBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border
  },
  cancelBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary
  },
  saveBtn: {
    paddingVertical: 8,
    paddingHorizontal: 18,
    borderRadius: 4,
    backgroundColor: colors.primary
  },
  saveBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF'
  }
});
