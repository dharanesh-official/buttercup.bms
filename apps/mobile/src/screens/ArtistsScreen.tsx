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
  Linking
} from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import {
  Artist,
  ArtistSchema,
  ContactEntry,
  getContactList,
  isMissingColumnError,
  normalizeCategory,
  normalizeCity,
  mergeCityNames,
  formatCurrencyINR
} from '@buttercup/shared';
import { Plus, Trash2, Edit2, Search, X, Phone, Calendar } from 'lucide-react-native';
import { DatePickerField } from '../components/DatePickerField';
import { CityAutocompleteInput } from '../components/CityAutocompleteInput';
import { saveMobileCityName, useMobileSavedCities } from '../lib/cities';

export const ArtistsScreen: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');

  // Live Artists
  const { data: artists = [] } = useQuery({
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

  const { data: savedCities = [] } = useMobileSavedCities();
  const citySuggestionsList = mergeCityNames(savedCities, artists.map(a => a.city));

  // Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [editingArtist, setEditingArtist] = useState<Artist | null>(null);
  const [categoryInput, setCategoryInput] = useState('');
  const [name, setName] = useState('');
  const [contacts, setContacts] = useState<ContactEntry[]>([{ name: 'Primary', phone: '' }]);
  const [enquiryDate, setEnquiryDate] = useState(new Date().toISOString().split('T')[0]);
  const [cost, setCost] = useState('');
  const [area, setArea] = useState('');
  const [city, setCity] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const openAddModal = () => {
    setEditingArtist(null);
    setCategoryInput('');
    setName('');
    setContacts([{ name: 'Primary', phone: '' }]);
    setEnquiryDate(new Date().toISOString().split('T')[0]);
    setCost('');
    setArea('');
    setCity('');
    setFormError(null);
    setModalVisible(true);
  };

  const openEditModal = (artist: Artist) => {
    setEditingArtist(artist);
    setCategoryInput(artist.category);
    setName(artist.name);
    const existingContacts = getContactList(artist.contacts, 'Primary', artist.phone);
    setContacts(existingContacts.length > 0 ? existingContacts : [{ name: 'Primary', phone: '' }]);
    setEnquiryDate(artist.enquiry_date || artist.booking_date || new Date().toISOString().split('T')[0]);
    setCost(String(artist.cost));
    setArea(artist.area || '');
    setCity(normalizeCity(artist.city || ''));
    setFormError(null);
    setModalVisible(true);
  };

  const handleContactChange = (index: number, field: 'name' | 'phone', val: string) => {
    setContacts((prev) => prev.map((c, i) => (i === index ? { ...c, [field]: val } : c)));
  };

  const addContactRow = () => {
    setContacts((prev) => [...prev, { name: '', phone: '' }]);
  };

  const removeContactRow = (index: number) => {
    setContacts((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  };

  const saveArtistMutation = useMutation({
    mutationFn: async ({ validated, cleanCategory }: { validated: any; cleanCategory: string }) => {
      if (!isLiveSupabase) {
        mobileStore.saveCategory(cleanCategory);
        await saveMobileCityName(validated.city);
        mobileStore.saveArtist({
          id: editingArtist?.id,
          ...validated
        });
        return;
      }
      // Insert category and city if not exists
      await supabase.from('categories').upsert([{ name: cleanCategory }], { onConflict: 'name' });
      await saveMobileCityName(validated.city);

      const writeLegacyArtist = async (isUpdate: boolean) => {
        const { enquiry_date, ...rest } = validated;
        const withLegacyCol = { ...rest, booking_date: enquiry_date };
        const attempt = isUpdate
          ? await supabase.from('artists').update({ ...withLegacyCol, updated_at: new Date().toISOString() }).eq('id', editingArtist!.id)
          : await supabase.from('artists').insert([withLegacyCol]);
        if (!attempt.error) return;
        if (isMissingColumnError(attempt.error)) {
          if (validated.contacts.length > 1) {
            throw new Error('Please run supabase/upgrade_v3_area_city_contacts.sql in Supabase SQL Editor to store multiple contact numbers.');
          }
          const { contacts: _omitContacts, area: _omitArea, ...minimalPayload } = withLegacyCol;
          const retry = isUpdate
            ? await supabase.from('artists').update({ ...minimalPayload, updated_at: new Date().toISOString() }).eq('id', editingArtist!.id)
            : await supabase.from('artists').insert([minimalPayload]);
          if (retry.error) throw retry.error;
          return;
        }
        throw attempt.error;
      };

      if (editingArtist?.id) {
        const { error } = await supabase
          .from('artists')
          .update({ ...validated, updated_at: new Date().toISOString() })
          .eq('id', editingArtist.id);
        if (error) {
          if (isMissingColumnError(error)) {
            await writeLegacyArtist(true);
          } else {
            throw error;
          }
        }
      } else {
        const { error } = await supabase.from('artists').insert([validated]);
        if (error) {
          if (isMissingColumnError(error)) {
            await writeLegacyArtist(false);
          } else {
            throw error;
          }
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      setModalVisible(false);
      setEditingArtist(null);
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
      const cleanedContacts = contacts
        .map((c) => ({ name: c.name.trim() || 'Primary', phone: c.phone.trim() }))
        .filter((c) => c.phone.length > 0);

      const validated = ArtistSchema.parse({
        category: cleanCategory,
        name,
        phone: cleanedContacts[0]?.phone || '',
        contacts: cleanedContacts,
        cost: Number(cost),
        area: area || '',
        city,
        enquiry_date: enquiryDate || null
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
    const artistContacts = getContactList(a.contacts, 'Primary', a.phone);
    const matchesSearch =
      a.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
      artistContacts.some(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()) || c.phone.includes(searchTerm));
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
            placeholder="Search artist, category, phone..."
            value={searchTerm}
            onChangeText={setSearchTerm}
            placeholderTextColor={colors.textMuted}
          />
        </View>
        <TouchableOpacity style={styles.addButton} onPress={openAddModal}>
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
        renderItem={({ item }) => {
          const itemContacts = getContactList(item.contacts, 'Primary', item.phone);
          return (
            <View style={styles.artistCard}>
              <View style={styles.cardHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.artistName}>{item.name}</Text>
                  <View style={styles.tagContainer}>
                    <View style={styles.categoryTag}>
                      <Text style={styles.categoryTagText}>{item.category}</Text>
                    </View>
                    {item.area || item.city ? (
                      <Text style={styles.cityText}>
                        {item.area ? `${item.area}, ` : ''}{item.city}
                      </Text>
                    ) : null}
                    {(item.enquiry_date || item.booking_date) ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                        <Calendar size={11} color={colors.textSecondary} />
                        <Text style={styles.cityText}>Enquiry: {item.enquiry_date || item.booking_date}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <TouchableOpacity
                    onPress={() => openEditModal(item)}
                    style={styles.iconActionBtn}
                  >
                    <Edit2 size={15} color={colors.textSecondary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleDelete(item.id, item.name)}
                    style={styles.iconActionBtn}
                  >
                    <Trash2 size={15} color={colors.primary} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.cardFooter}>
                <View style={{ flex: 1, gap: 4 }}>
                  {itemContacts.map((c, idx) => (
                    <TouchableOpacity
                      key={idx}
                      onPress={() => Linking.openURL(`tel:${c.phone}`)}
                      activeOpacity={0.7}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
                    >
                      <Phone size={12} color={colors.primary} />
                      <Text style={styles.phoneLabelText}>{c.name}:</Text>
                      <Text style={[styles.phoneText, { color: colors.primary, fontWeight: '700' }]}>
                        {c.phone}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.costText}>{formatCurrencyINR(item.cost)}</Text>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No artists found</Text>
          </View>
        }
      />

      {/* Add / Edit Artist Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingArtist ? 'Edit Artist' : 'Add Artist'}
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {formError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            )}

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* 1. Category FIRST */}
              <Text style={styles.inputLabel}>1. Category * (Auto-Uppercase)</Text>
              <TextInput
                style={[styles.input, styles.categoryInput]}
                placeholder="e.g. SINGER, DJ"
                value={categoryInput}
                autoCapitalize="characters"
                onChangeText={text => setCategoryInput(normalizeCategory(text))}
              />

              {suggestedCategories.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginTop: 6 }}
                  contentContainerStyle={{ gap: 6 }}
                >
                  {suggestedCategories.slice(0, 8).map(c => (
                    <TouchableOpacity
                      key={c.id}
                      style={[
                        styles.catChip,
                        categoryInput === c.name && styles.catChipActive
                      ]}
                      onPress={() => setCategoryInput(c.name)}
                    >
                      <Text
                        style={[
                          styles.catChipText,
                          categoryInput === c.name && styles.catChipTextActive
                        ]}
                      >
                        {c.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              {/* 2. Artist Name SECOND */}
              <Text style={styles.inputLabel}>2. Artist Full Name *</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Aarav Sharma"
                value={name}
                onChangeText={setName}
              />

              {/* 3. Multiple Labeled Contact Numbers */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, marginBottom: 4 }}>
                <Text style={[styles.inputLabel, { marginTop: 0, marginBottom: 0 }]}>Contact Numbers *</Text>
                <TouchableOpacity
                  onPress={addContactRow}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2, paddingHorizontal: 6 }}
                >
                  <Plus size={13} color={colors.primary} />
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>Add Number</Text>
                </TouchableOpacity>
              </View>

              {contacts.map((c, idx) => (
                <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    placeholder="Label (Primary/Office)"
                    value={c.name}
                    onChangeText={val => handleContactChange(idx, 'name', val)}
                  />
                  <TextInput
                    style={[styles.input, { flex: 1.2 }]}
                    placeholder="Phone Number"
                    keyboardType="phone-pad"
                    value={c.phone}
                    onChangeText={val => handleContactChange(idx, 'phone', val)}
                  />
                  {contacts.length > 1 && (
                    <TouchableOpacity onPress={() => removeContactRow(idx)} style={{ padding: 6 }}>
                      <Trash2 size={15} color={colors.primary} />
                    </TouchableOpacity>
                  )}
                </View>
              ))}

              {/* 4. Enquiry Date Picker */}
              <DatePickerField
                label="Enquiry Date (Optional)"
                value={enquiryDate}
                onChange={setEnquiryDate}
                allowClear
              />

              <Text style={styles.inputLabel}>Standard Rate (₹) *</Text>
              <TextInput
                style={styles.input}
                placeholder="15000"
                keyboardType="numeric"
                value={cost}
                onChangeText={setCost}
              />

              <Text style={styles.inputLabel}>Area (Optional)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. RS Puram"
                value={area}
                onChangeText={setArea}
              />

              <CityAutocompleteInput
                value={city}
                onChange={setCity}
                cities={citySuggestionsList}
                label="City * (Mandatory - Auto-uppercase & auto-saved)"
                placeholder="e.g. MUMBAI"
              />

              <TouchableOpacity
                style={styles.saveButton}
                onPress={handleSave}
                disabled={saveArtistMutation.isPending}
              >
                <Text style={styles.saveButtonText}>
                  {saveArtistMutation.isPending
                    ? 'Saving...'
                    : editingArtist
                      ? 'Update Artist'
                      : 'Save Artist'}
                </Text>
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
    borderRadius: 6,
    padding: 12
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  artistName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  tagContainer: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  categoryTag: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 3
  },
  categoryTagText: { fontSize: 10, color: colors.primary, fontWeight: '700' },
  cityText: { fontSize: 11, color: colors.textSecondary },
  iconActionBtn: {
    padding: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 4
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceSubtle
  },
  phoneLabelText: { fontSize: 11, color: colors.textSecondary, fontWeight: '500' },
  phoneText: { fontSize: 12, color: colors.textSecondary },
  costText: { fontSize: 13, fontWeight: '700', color: colors.textPrimary, marginLeft: 8 },
  emptyContainer: { padding: 40, alignItems: 'center' },
  emptyText: { color: colors.textMuted, fontSize: 13 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 16
  },
  modalContent: {
    backgroundColor: colors.background,
    borderRadius: 10,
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
    borderRadius: 6,
    paddingHorizontal: 10,
    height: 38,
    fontSize: 13,
    color: colors.textPrimary,
    backgroundColor: '#FFFFFF'
  },
  categoryInput: { fontWeight: '700' },
  catChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0'
  },
  catChipActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary
  },
  catChipText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  catChipTextActive: { color: colors.primary, fontWeight: '700' },
  saveButton: {
    backgroundColor: colors.primary,
    paddingVertical: 11,
    borderRadius: 6,
    alignItems: 'center',
    marginTop: 16
  },
  saveButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  errorBox: {
    backgroundColor: colors.primaryLight,
    padding: 8,
    borderRadius: 6,
    marginBottom: 8
  },
  errorText: { color: colors.primary, fontSize: 11 }
});
