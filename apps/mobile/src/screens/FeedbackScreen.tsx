import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  Modal,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  Alert
} from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import { SelfFeedback, SelfFeedbackSchema } from '@buttercup/shared';
import { Plus, Trash2, Search, X, MessageSquare } from 'lucide-react-native';

const CATEGORIES = ['ALL', 'Business Ideas', 'Artist Negotiation', 'Client Experience', 'Operational Issues'];

export const FeedbackScreen: React.FC = () => {
  const queryClient = useQueryClient();
  const [modalVisible, setModalVisible] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Business Ideas');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Live Query synced with web
  const { data: notes = [], isLoading, refetch, isRefetching } = useQuery({
    queryKey: ['self-feedback'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getFeedback();
      const { data, error } = await supabase
        .from('self_feedback')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) {
        console.warn('Falling back to local notes store:', error.message);
        return mobileStore.getFeedback();
      }
      return (data || []) as SelfFeedback[];
    }
  });

  // Save Mutation
  const saveMutation = useMutation({
    mutationFn: async () => {
      const validated = SelfFeedbackSchema.parse({
        title: title.trim(),
        category: category.trim(),
        description: description.trim()
      });

      if (!isLiveSupabase) {
        mobileStore.saveFeedback(validated);
        return;
      }

      const { error } = await supabase
        .from('self_feedback')
        .insert([validated]);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['self-feedback'] });
      setModalVisible(false);
      setTitle('');
      setDescription('');
      setCategory('Business Ideas');
      setFormError(null);
    },
    onError: (err: any) => {
      setFormError(err.errors?.[0]?.message || err.message || 'Error saving note');
    }
  });

  // Delete Mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isLiveSupabase) {
        mobileStore.deleteFeedback(id);
        return;
      }
      const { error } = await supabase
        .from('self_feedback')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['self-feedback'] });
    }
  });

  const filteredNotes = notes.filter(n => {
    const matchesSearch =
      n.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      n.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = categoryFilter === 'ALL' || n.category === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Personal Notes & Learnings</Text>
          <Text style={styles.headerSubtitle}>Real-time synchronized with web</Text>
        </View>
        <TouchableOpacity style={styles.addButton} onPress={() => setModalVisible(true)}>
          <Plus size={16} color="#FFFFFF" />
          <Text style={styles.addButtonText}>Add Note</Text>
        </TouchableOpacity>
      </View>

      {/* Search & Filter */}
      <View style={styles.searchBar}>
        <Search size={16} color={colors.textSecondary} style={{ marginRight: 8 }} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search notes or lessons..."
          placeholderTextColor={colors.textSecondary}
          value={searchTerm}
          onChangeText={setSearchTerm}
        />
        {searchTerm ? (
          <TouchableOpacity onPress={() => setSearchTerm('')}>
            <X size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </View>

      <FlatList
        data={filteredNotes}
        keyExtractor={item => item.id}
        contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => refetch()} />}
        ListEmptyComponent={
          isLoading ? (
            <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
          ) : (
            <View style={styles.emptyCard}>
              <MessageSquare size={32} color={colors.textSecondary} />
              <Text style={styles.emptyTitle}>No Notes Found</Text>
              <Text style={styles.emptyDesc}>Tap "+ Add Note" to log learnings or ideas.</Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{item.category}</Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  Alert.alert('Delete Note', `Delete "${item.title}"?`, [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: () => deleteMutation.mutate(item.id)
                    }
                  ]);
                }}
                disabled={deleteMutation.isPending}
              >
                <Trash2 size={16} color={colors.error || '#DC2626'} />
              </TouchableOpacity>
            </View>
            <Text style={styles.title}>{item.title}</Text>
            <Text style={styles.desc}>{item.description}</Text>
          </View>
        )}
      />

      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add Self Feedback Note</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {formError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            )}

            <Text style={styles.inputLabel}>Title *</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Package Negotiation Strategy"
              placeholderTextColor={colors.textSecondary}
              value={title}
              onChangeText={setTitle}
            />

            <Text style={styles.inputLabel}>Category *</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Business Ideas, Artist Negotiation"
              placeholderTextColor={colors.textSecondary}
              value={category}
              onChangeText={setCategory}
            />

            <Text style={styles.inputLabel}>Description *</Text>
            <TextInput
              style={[styles.input, { height: 80 }]}
              multiline
              placeholder="Important notes, customer feedback, learnings..."
              placeholderTextColor={colors.textSecondary}
              value={description}
              onChangeText={setDescription}
            />

            <TouchableOpacity
              style={[styles.saveButton, saveMutation.isPending && { opacity: 0.6 }]}
              onPress={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.saveButtonText}>Save Note</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceSubtle },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 14,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  headerTitle: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  headerSubtitle: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
    gap: 6
  },
  addButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    marginHorizontal: 12,
    marginTop: 10,
    marginBottom: 4,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border
  },
  searchInput: { flex: 1, fontSize: 13, color: colors.textPrimary },
  card: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    padding: 14
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  badge: { backgroundColor: colors.primaryLight, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 },
  badgeText: { fontSize: 11, fontWeight: '700', color: colors.primary },
  title: { fontSize: 14, fontWeight: '700', color: colors.textPrimary, marginBottom: 6 },
  desc: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
  emptyCard: { alignItems: 'center', justifyContent: 'center', padding: 40, gap: 10 },
  emptyTitle: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  emptyDesc: { fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 },
  modalContent: { backgroundColor: colors.background, borderRadius: 8, padding: 18 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  inputLabel: { fontSize: 12, fontWeight: '600', color: colors.textPrimary, marginTop: 10 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingHorizontal: 12, height: 42, fontSize: 13, color: colors.textPrimary, marginTop: 5 },
  saveButton: { backgroundColor: colors.primary, paddingVertical: 12, borderRadius: 6, alignItems: 'center', marginTop: 16 },
  saveButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  errorBox: { backgroundColor: '#FEE2E2', padding: 10, borderRadius: 6, marginBottom: 10 },
  errorText: { color: '#DC2626', fontSize: 12 }
});
