import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  FlatList,
  Linking,
  ActivityIndicator
} from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import {
  Artist,
  ArtistSchema,
  normalizeCategory,
  normalizeCity,
  formatCurrencyINR
} from '@buttercup/shared';
import { Users, Plus, Trash2, Search, X } from 'lucide-react-native';

export const ArtistsScreen: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');

  // Live Artists
  const { data: artists = [], isLoading: isArtistsLoading } = useQuery({
    queryKey: ['mobile-artists'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getArtists();
      const { data, error } = await supabase
        .from('artists')
        .select('*')
        .order('name', { ascending: true });
      if (error) throw error;
      return (data || []) as Artist[];
    }
  });

  // Live Categories
  const { data: categories = [] } = useQuery({
    queryKey: ['mobile-categories'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getCategories();
      const { data, error } = await supabase
        .from('categories')
        .select('*')
        .order('name', { ascending: true });
      if (error) throw error;
      return (data || []) as any[];
    }
  });

  // Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [categoryInput, setCategoryInput] = useState('');
  const [cost, setCost] = useState('');
  const [city, setCity] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const saveArtistMutation = useMutation({
    mutationFn: async ({ validated, cleanCategory }: { validated: any; cleanCategory: string }) => {
      if (!isLiveSupabase) {
        mobileStore.saveCategory(cleanCategory);
        mobileStore.saveArtist(validated);
        return;
      }
      // Insert category if not exists
      await supabase.from('categories').upsert([{ name: cleanCategory }], { onConflict: 'name' });
      // Insert artist
      const { error } = await supabase.from('artists').insert([validated]);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      setModalVisible(false);
      setName('');
      setPhone('');
      setCategoryInput('');
      setCost('');
      setCity('');
      setFormError(null);
    },
    onError: (err: any) => {
      setFormError(err.errors?.[0]?.message || err.message || 'Validation error');
    }
  });

  const deleteArtistMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isLiveSupabase) {
        mobileStore.deleteArtist(id);
        return;
      }
      const { error } = await supabase.from('artists').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
    }
  });

  const handleSave = () => {
    try {
      const cleanCategory = normalizeCategory(categoryInput);
      const validated = ArtistSchema.parse({
        name,
        phone,
        category: cleanCategory,
        cost: Number(cost),
        city: city || null
      });

      saveArtistMutation.mutate({ validated, cleanCategory });
    } catch (err: any) {
      setFormError(err.errors?.[0]?.message || err.message || 'Validation error');
    }
  };

  const handleDelete = (id: string, artistName: string) => {
    Alert.alert(
      'Confirm Delete',
      `Delete ${artistName} from artists directory?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteArtistMutation.mutate(id);
          }
        }
      ]
    );
  };

  const normalizedQuery = normalizeCategory(categoryInput);
  const suggestedCategories = categories.filter(c => c.name.includes(normalizedQuery));

  const filteredArtists = artists.filter(a => {
    const matchesSearch =
      a.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.phone.includes(searchTerm) ||
      a.category.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = selectedCategory === 'ALL' || a.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <View style={styles.container}>
      {/* Top Action & Search Header */}
      <View style={styles.header}>
        <View style={styles.searchBar}>
          <Search size={16} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search artist name, category..."
            value={searchTerm}
            onChangeText={setSearchTerm}
            placeholderTextColor={colors.textMuted}
          />
        </View>
        <TouchableOpacity
          style={styles.addButton}
          onPress={() => {
            setFormError(null);
            setModalVisible(true);
          }}
        >
          <Plus size={16} color="#FFFFFF" />
          <Text style={styles.addButtonText}>Add</Text>
        </TouchableOpacity>
      </View>

      {/* Category Filter Badges */}
      <View style={styles.categoryFilterContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryScroll}>
          <TouchableOpacity
            style={[styles.categoryBadge, selectedCategory === 'ALL' && styles.categoryBadgeActive]}
            onPress={() => setSelectedCategory('ALL')}
          >
            <Text style={[styles.categoryBadgeText, selectedCategory === 'ALL' && styles.categoryBadgeTextActive]}>
              All
            </Text>
          </TouchableOpacity>
          {categories.map(c => (
            <TouchableOpacity
              key={c.id}
              style={[styles.categoryBadge, selectedCategory === c.name && styles.categoryBadgeActive]}
              onPress={() => setSelectedCategory(c.name)}
            >
              <Text style={[styles.categoryBadgeText, selectedCategory === c.name && styles.categoryBadgeTextActive]}>
                {c.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Artist List */}
      <FlatList
        data={filteredArtists}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <View style={styles.artistCard}>
            <View style={styles.cardHeader}>
              <View>
                <Text style={styles.artistName}>{item.name}</Text>
                <View style={styles.tagContainer}>
                  <View style={styles.categoryTag}>
                    <Text style={styles.categoryTagText}>{item.category}</Text>
                  </View>
                  {item.city && (
                    <Text style={styles.cityText}>{item.city}</Text>
                  )}
                </View>
              </View>
              <TouchableOpacity
                onPress={() => handleDelete(item.id, item.name)}
                style={styles.deleteButton}
              >
                <Trash2 size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.cardFooter}>
              <TouchableOpacity
                onPress={() => item.phone && Linking.openURL(`tel:${item.phone}`)}
                activeOpacity={0.7}
              >
                <Text style={[styles.phoneText, { color: colors.primary, fontWeight: '600' }]}>
                  📞 {item.phone}
                </Text>
              </TouchableOpacity>
              <Text style={styles.costText}>{formatCurrencyINR(item.cost)}</Text>
            </View>
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No artists found</Text>
          </View>
        }
      />

      {/* Add Artist Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add Artist</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {formError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            )}

            <ScrollView>
              <Text style={styles.inputLabel}>Artist Full Name *</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Aarav Sharma"
                value={name}
                onChangeText={setName}
              />

              <Text style={styles.inputLabel}>Phone Number *</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. 9876543210"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={setPhone}
              />

              <Text style={styles.inputLabel}>Category * (Auto-Uppercase)</Text>
              <TextInput
                style={[styles.input, styles.categoryInput]}
                placeholder="e.g. SINGER, DJ"
                value={categoryInput}
                autoCapitalize="characters"
                onChangeText={text => setCategoryInput(normalizeCategory(text))}
              />

              {categoryInput.length > 0 && suggestedCategories.length > 0 && (
                <View style={styles.suggestionBox}>
                  {suggestedCategories.slice(0, 3).map(c => (
                    <TouchableOpacity
                      key={c.id}
                      style={styles.suggestionItem}
                      onPress={() => setCategoryInput(c.name)}
                    >
                      <Text style={styles.suggestionText}>{c.name}</Text>
                      <Text style={styles.suggestionBadge}>Select</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <Text style={styles.inputLabel}>Standard Rate (₹) *</Text>
              <TextInput
                style={styles.input}
                placeholder="15000"
                keyboardType="numeric"
                value={cost}
                onChangeText={setCost}
              />

              <Text style={styles.inputLabel}>City (Optional - Alphabets only, uppercase)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. MUMBAI"
                autoCapitalize="characters"
                value={city}
                onChangeText={text => setCity(normalizeCity(text))}
              />

              <TouchableOpacity style={styles.saveButton} onPress={handleSave}>
                <Text style={styles.saveButtonText}>Save Artist</Text>
              </TouchableOpacity>
            </ScrollView>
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
    padding: 12,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    alignItems: 'center',
    gap: 8
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 4,
    paddingHorizontal: 8,
    height: 38,
    gap: 6
  },
  searchInput: { flex: 1, fontSize: 13, color: colors.textPrimary },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    height: 38,
    borderRadius: 4,
    gap: 4
  },
  addButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  categoryFilterContainer: {
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  categoryScroll: { paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
  categoryBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border
  },
  categoryBadgeActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary
  },
  categoryBadgeText: { fontSize: 11, color: colors.textSecondary, fontWeight: '500' },
  categoryBadgeTextActive: { color: colors.primary, fontWeight: '700' },
  listContent: { padding: 12, gap: 10 },
  artistCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    padding: 12
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  artistName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  tagContainer: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  categoryTag: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2
  },
  categoryTagText: { fontSize: 10, color: colors.primary, fontWeight: '700' },
  cityText: { fontSize: 11, color: colors.textSecondary },
  deleteButton: { padding: 4 },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceSubtle
  },
  phoneText: { fontSize: 12, color: colors.textSecondary },
  costText: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  emptyContainer: { padding: 40, alignItems: 'center' },
  emptyText: { color: colors.textMuted, fontSize: 13 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 16
  },
  modalContent: {
    backgroundColor: colors.background,
    borderRadius: 4,
    padding: 16,
    maxHeight: '90%'
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: 8
  },
  modalTitle: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  inputLabel: { fontSize: 11, fontWeight: '600', color: colors.textPrimary, marginBottom: 4, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    paddingHorizontal: 10,
    height: 38,
    fontSize: 13,
    color: colors.textPrimary
  },
  categoryInput: { fontVariant: ['small-caps'] },
  suggestionBox: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    marginTop: 4
  },
  suggestionItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  suggestionText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  suggestionBadge: { fontSize: 10, color: colors.primary, fontWeight: '700' },
  saveButton: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    borderRadius: 4,
    alignItems: 'center',
    marginTop: 16
  },
  saveButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  errorBox: {
    backgroundColor: colors.primaryLight,
    padding: 8,
    borderRadius: 4,
    marginBottom: 8
  },
  errorText: { color: colors.primary, fontSize: 11 }
});
