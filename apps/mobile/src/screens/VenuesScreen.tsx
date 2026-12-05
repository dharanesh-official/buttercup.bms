import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TouchableOpacity,
  TextInput,
  Modal,
  ScrollView,
  Image,
  Linking,
  Alert,
  Dimensions
} from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import {
  Venue,
  VenueSchema,
  ContactEntry,
  getContactList,
  isMissingColumnError,
  formatCurrencyINR,
  normalizeCity,
  mergeCityNames
} from '@buttercup/shared';
import { CityAutocompleteInput } from '../components/CityAutocompleteInput';
import { saveMobileCityName, useMobileSavedCities } from '../lib/cities';
import {
  Building2,
  MapPin,
  Users2,
  Phone,
  Plus,
  Search,
  Trash2,
  Edit2,
  X,
  Image as ImageIcon
} from 'lucide-react-native';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export const VenuesScreen: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingVenue, setEditingVenue] = useState<Venue | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [contacts, setContacts] = useState<ContactEntry[]>([{ name: '', phone: '' }]);
  const [capacity, setCapacity] = useState('');
  const [cost, setCost] = useState('');
  const [area, setArea] = useState('');
  const [city, setCity] = useState('');
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Lightbox viewer state
  const [viewerImage, setViewerImage] = useState<{ url: string; title: string } | null>(null);

  const { data: venues = [], isLoading } = useQuery({
    queryKey: ['mobile-venues'],
    queryFn: async () => {
      if (!isLiveSupabase) return mobileStore.getVenues();
      const { data, error } = await supabase
        .from('venues')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as Venue[];
    }
  });

  const { data: savedCities = [] } = useMobileSavedCities();
  const citySuggestionsList = mergeCityNames(savedCities, venues.map((v) => v.city));

  const saveMutation = useMutation({
    mutationFn: async () => {
      const cleanedContacts = contacts
        .map((c) => ({ name: c.name.trim(), phone: c.phone.trim() }))
        .filter((c) => c.name || c.phone);

      const validated = VenueSchema.parse({
        name,
        contact_person: cleanedContacts[0]?.name || '',
        mobile_number: cleanedContacts[0]?.phone || '',
        contacts: cleanedContacts,
        capacity: Number(capacity),
        cost: Number(cost),
        area: area || '',
        city: normalizeCity(city),
        description: description || null,
        photo_url: photoUrl || null
      });

      if (!isLiveSupabase) {
        await saveMobileCityName(validated.city);
        mobileStore.saveVenue({
          id: editingVenue?.id,
          ...validated
        });
        return { success: true };
      }

      await saveMobileCityName(validated.city);

      if (editingVenue?.id) {
        const { error } = await supabase
          .from('venues')
          .update({ ...validated, updated_at: new Date().toISOString() })
          .eq('id', editingVenue.id);
        if (error) {
          if (isMissingColumnError(error)) {
            if (validated.contacts.length > 1) {
              throw new Error('Please run supabase/upgrade_v2_features.sql in Supabase SQL Editor to store multiple contacts.');
            }
            const { contacts: _omit, ...legacyPayload } = validated;
            const retry = await supabase
              .from('venues')
              .update({ ...legacyPayload, updated_at: new Date().toISOString() })
              .eq('id', editingVenue.id);
            if (retry.error) throw retry.error;
          } else {
            throw error;
          }
        }
      } else {
        const { error } = await supabase
          .from('venues')
          .insert([validated]);
        if (error) {
          if (isMissingColumnError(error)) {
            if (validated.contacts.length > 1) {
              throw new Error('Please run supabase/upgrade_v2_features.sql in Supabase SQL Editor to store multiple contacts.');
            }
            const { contacts: _omit, ...legacyPayload } = validated;
            const retry = await supabase.from('venues').insert([legacyPayload]);
            if (retry.error) throw retry.error;
          } else {
            throw error;
          }
        }
      }
      return { success: true };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mobile-venues'] });
      queryClient.invalidateQueries({ queryKey: ['mobile-cities'] });
      closeModal();
    },
    onError: (err: any) => {
      setFormError(err.errors?.[0]?.message || err.message || 'Failed to save venue');
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isLiveSupabase) {
        mobileStore.deleteVenue(id);
        return { success: true };
      }
      const { error } = await supabase.from('venues').delete().eq('id', id);
      if (error) throw error;
      return { success: true };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mobile-venues'] });
    },
    onError: (err: any) => {
      Alert.alert('Error', err.message || 'Failed to delete venue');
    }
  });

  const openAddModal = () => {
    setEditingVenue(null);
    setName('');
    setContacts([{ name: '', phone: '' }]);
    setCapacity('');
    setCost('');
    setArea('');
    setCity('');
    setDescription('');
    setPhotoUrl('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (v: Venue) => {
    setEditingVenue(v);
    setName(v.name);
    const existing = getContactList(v.contacts, v.contact_person, v.mobile_number);
    setContacts(existing.length > 0 ? existing : [{ name: '', phone: '' }]);
    setCapacity(String(v.capacity));
    setCost(String(v.cost));
    setArea(v.area || '');
    setCity(normalizeCity(v.city || ''));
    setDescription(v.description || '');
    setPhotoUrl(v.photo_url || '');
    setFormError(null);
    setIsModalOpen(true);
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

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingVenue(null);
    setFormError(null);
  };

  const handleCall = (phone: string) => {
    if (!phone) return;
    const cleanNumber = phone.replace(/[^0-9+]/g, '');
    Linking.openURL(`tel:${cleanNumber}`).catch(() => {
      Alert.alert('Phone Dialer', `Could not automatically launch dialer for ${phone}.`);
    });
  };

  const filteredVenues = venues.filter((v) => {
    const q = searchTerm.toLowerCase();
    const venueContacts = getContactList(v.contacts, v.contact_person, v.mobile_number);
    return (
      v.name.toLowerCase().includes(q) ||
      (v.area || '').toLowerCase().includes(q) ||
      v.city.toLowerCase().includes(q) ||
      venueContacts.some((c) => c.name.toLowerCase().includes(q) || c.phone.includes(searchTerm))
    );
  });

  return (
    <View style={styles.container}>
      {/* Top Action Header */}
      <View style={styles.headerRow}>
        <View style={styles.titleCol}>
          <Text style={styles.screenTitle}>Venues</Text>
          <Text style={styles.screenSubtitle}>Halls, auditoriums & facilities</Text>
        </View>
        <TouchableOpacity style={styles.addButton} onPress={openAddModal}>
          <Plus size={16} color="#FFFFFF" />
          <Text style={styles.addButtonText}>Add Venue</Text>
        </TouchableOpacity>
      </View>

      {/* Search Input */}
      <View style={styles.searchBox}>
        <Search size={16} color={colors.textSecondary} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by venue name, area, or city..."
          value={searchTerm}
          onChangeText={setSearchTerm}
        />
        {searchTerm ? (
          <TouchableOpacity onPress={() => setSearchTerm('')}>
            <X size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Venue List */}
      <FlatList
        data={filteredVenues}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshing={isLoading}
        onRefresh={() => queryClient.invalidateQueries({ queryKey: ['mobile-venues'] })}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Building2 size={40} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No Venues Found</Text>
            <Text style={styles.emptyDesc}>Tap "Add Venue" above to record a new event venue.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            {/* Venue Photo Thumbnail (if uploaded) */}
            {item.photo_url ? (
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={() => setViewerImage({ url: item.photo_url!, title: item.name })}
                style={styles.thumbnailWrapper}
              >
                <Image source={{ uri: item.photo_url }} style={styles.thumbnailImage} />
                <View style={styles.lightboxBadge}>
                  <ImageIcon size={12} color="#FFFFFF" />
                  <Text style={styles.lightboxBadgeText}>View Photo</Text>
                </View>
              </TouchableOpacity>
            ) : null}

            {/* Content Details */}
            <View style={styles.cardBody}>
              <View style={styles.cardHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.venueName}>{item.name}</Text>
                  <View style={styles.metaRow}>
                    <MapPin size={12} color={colors.textSecondary} />
                    <Text style={styles.metaText}>
                      {item.area ? `${item.area}, ` : ''}{item.city}
                    </Text>
                  </View>
                </View>

                {/* Edit & Delete Action Buttons */}
                <View style={styles.actionsGroup}>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => openEditModal(item)}
                  >
                    <Edit2 size={15} color={colors.textSecondary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => {
                      Alert.alert(
                        'Delete Venue',
                        `Are you sure you want to delete ${item.name}?`,
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Delete',
                            style: 'destructive',
                            onPress: () => deleteMutation.mutate(item.id)
                          }
                        ]
                      );
                    }}
                  >
                    <Trash2 size={15} color={colors.primary} />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Key Specs */}
              <View style={styles.specsRow}>
                <View style={styles.specItem}>
                  <Users2 size={13} color={colors.textSecondary} />
                  <Text style={styles.specLabel}>Capacity:</Text>
                  <Text style={styles.specValue}>{item.capacity.toLocaleString()} pax</Text>
                </View>

                <View style={styles.specItem}>
                  <Text style={styles.specLabel}>Rental:</Text>
                  <Text style={styles.costValue}>{formatCurrencyINR(item.cost)}</Text>
                </View>
              </View>

              {/* Contact Numbers with Universal Click-to-Call */}
              <View style={{ gap: 6, marginBottom: 6 }}>
                {getContactList(item.contacts, item.contact_person, item.mobile_number).map((c, idx) => (
                  <TouchableOpacity
                    key={idx}
                    style={[styles.phonePill, { marginBottom: 0 }]}
                    onPress={() => handleCall(c.phone)}
                  >
                    <Phone size={13} color={colors.primary} />
                    <Text style={styles.phonePillLabel}>{c.name}: </Text>
                    <Text style={styles.phonePillNumber}>{c.phone}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Description (Optional) */}
              {item.description ? (
                <Text style={styles.descriptionText} numberOfLines={2}>
                  {item.description}
                </Text>
              ) : null}
            </View>
          </View>
        )}
      />

      {/* Interactive Lightbox Modal (Original Aspect Ratio Viewer) */}
      {viewerImage && (
        <Modal
          visible={Boolean(viewerImage)}
          transparent
          animationType="fade"
          onRequestClose={() => setViewerImage(null)}
        >
          <View style={styles.lightboxBackdrop}>
            <View style={styles.lightboxHeader}>
              <Text style={styles.lightboxTitle} numberOfLines={1}>
                {viewerImage.title}
              </Text>
              <TouchableOpacity
                style={styles.lightboxCloseBtn}
                onPress={() => setViewerImage(null)}
              >
                <X size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <View style={styles.lightboxContainer}>
              <Image
                source={{ uri: viewerImage.url }}
                style={styles.lightboxImage}
                resizeMode="contain"
              />
            </View>
          </View>
        </Modal>
      )}

      {/* Add / Edit Venue Modal */}
      <Modal visible={isModalOpen} transparent animationType="slide" onRequestClose={closeModal}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingVenue ? 'Edit Venue' : 'Add New Venue'}
              </Text>
              <TouchableOpacity onPress={closeModal}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {formError ? (
              <View style={styles.errorAlert}>
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            ) : null}

            <ScrollView style={styles.formScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Venue Name *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g., Sengunthar Kalyana Mandapam"
                  value={name}
                  onChangeText={setName}
                />
              </View>

              <View style={styles.formField}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={[styles.fieldLabel, { marginBottom: 0 }]}>Contact Numbers *</Text>
                  <TouchableOpacity
                    onPress={addContactRow}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2, paddingHorizontal: 6 }}
                  >
                    <Plus size={13} color={colors.primary} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>Add Phone</Text>
                  </TouchableOpacity>
                </View>

                {contacts.map((contact, idx) => (
                  <View
                    key={idx}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      marginBottom: 8
                    }}
                  >
                    <TextInput
                      style={[styles.textInput, { flex: 1 }]}
                      placeholder="Label (Primary/Office)"
                      value={contact.name}
                      onChangeText={(val) => handleContactChange(idx, 'name', val)}
                    />
                    <TextInput
                      style={[styles.textInput, { flex: 1.2 }]}
                      placeholder="Phone Number"
                      value={contact.phone}
                      onChangeText={(val) => handleContactChange(idx, 'phone', val)}
                      keyboardType="phone-pad"
                    />
                    {contacts.length > 1 && (
                      <TouchableOpacity
                        onPress={() => removeContactRow(idx)}
                        style={{ padding: 6 }}
                      >
                        <Trash2 size={15} color={colors.primary} />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </View>

              <View style={styles.twoColRow}>
                <View style={[styles.formField, { flex: 1, marginRight: 8 }]}>
                  <Text style={styles.fieldLabel}>Capacity (pax) *</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="e.g., 1200"
                    value={capacity}
                    onChangeText={setCapacity}
                    keyboardType="numeric"
                  />
                </View>
                <View style={[styles.formField, { flex: 1 }]}>
                  <Text style={styles.fieldLabel}>Venue Cost (₹) *</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="e.g., 85000"
                    value={cost}
                    onChangeText={setCost}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Area (Optional)</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g., Palayapalayam"
                  value={area}
                  onChangeText={setArea}
                />
              </View>

              <View style={styles.formField}>
                <CityAutocompleteInput
                  value={city}
                  onChange={setCity}
                  cities={citySuggestionsList}
                  label="City * (Auto-uppercase & auto-saved)"
                  placeholder="e.g. ERODE"
                />
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Venue Photo URL (Optional)</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="https://images.unsplash.com/..."
                  value={photoUrl}
                  onChangeText={setPhotoUrl}
                  autoCapitalize="none"
                />
              </View>

              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Description & Facilities (Optional)</Text>
                <TextInput
                  style={[styles.textInput, { height: 70, textAlignVertical: 'top' }]}
                  placeholder="Central AC, dining capacity, parking availability..."
                  value={description}
                  onChangeText={setDescription}
                  multiline
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.cancelBtn} onPress={closeModal}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveBtn}
                onPress={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
              >
                <Text style={styles.saveBtnText}>
                  {saveMutation.isPending ? 'Saving...' : editingVenue ? 'Update Venue' : 'Save Venue'}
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
  headerRow: {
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
  titleCol: {
    flex: 1
  },
  screenTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary
  },
  screenSubtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 4,
    gap: 4
  },
  addButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700'
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginVertical: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.textPrimary,
    padding: 0
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 24
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
    overflow: 'hidden'
  },
  thumbnailWrapper: {
    height: 140,
    backgroundColor: '#000000',
    position: 'relative'
  },
  thumbnailImage: {
    width: '100%',
    height: '100%'
  },
  lightboxBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 3
  },
  lightboxBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '600'
  },
  cardBody: {
    padding: 12
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8
  },
  venueName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2
  },
  metaText: {
    fontSize: 11,
    color: colors.textSecondary
  },
  actionsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  actionBtn: {
    padding: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 4
  },
  specsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    marginBottom: 8
  },
  specItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  specLabel: {
    fontSize: 11,
    color: colors.textSecondary
  },
  specValue: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary
  },
  costValue: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary
  },
  phonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    marginBottom: 6,
    gap: 4
  },
  phonePillLabel: {
    fontSize: 11,
    color: colors.textPrimary
  },
  phonePillNumber: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary
  },
  descriptionText: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 16
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 12
  },
  emptyDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 4,
    textAlign: 'center'
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center'
  },
  lightboxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 50,
    paddingBottom: 16
  },
  lightboxTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    marginRight: 12
  },
  lightboxCloseBtn: {
    padding: 8,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 20
  },
  lightboxContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12
  },
  lightboxImage: {
    width: SCREEN_WIDTH - 24,
    height: SCREEN_HEIGHT * 0.7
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
    maxHeight: '90%',
    padding: 16
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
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
  formScroll: {
    marginVertical: 10
  },
  formField: {
    marginBottom: 10
  },
  twoColRow: {
    flexDirection: 'row'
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
