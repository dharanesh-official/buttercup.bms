import React, { useRef, useState } from 'react';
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
import * as ImagePicker from 'expo-image-picker';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import { useMobileAuth } from '../context/MobileAuthContext';
import {
  Venue,
  VenuePhoto,
  VenueSchema,
  ContactEntry,
  DRIVE_MAX_VENUE_PHOTO_BYTES,
  getContactList,
  isMissingColumnError,
  formatCurrencyINR,
  normalizeCity,
  mergeCityNames
} from '@buttercup/shared';
import {
  isUploadCancelledError,
  manageMobileDriveRecord,
  uploadMobileUriToDrive
} from '../lib/driveClient';
import { SecureDriveImage } from '../components/SecureDriveImage';
import { CityAutocompleteInput } from '../components/CityAutocompleteInput';
import { CircularUploadProgress } from '../components/CircularUploadProgress';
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
  Image as ImageIcon,
  Camera,
  CheckCircle2,
  AlertCircle,
  RotateCcw
} from 'lucide-react-native';

interface QueuedMobilePhoto {
  uri: string;
  fileName: string;
  mimeType?: string | null;
  fileSize?: number | null;
  width?: number | null;
  height?: number | null;
}

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export const VenuesScreen: React.FC = () => {
  const { isAdmin } = useMobileAuth();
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
  const [queuedPhotos, setQueuedPhotos] = useState<QueuedMobilePhoto[]>([]);
  const [modalPhotoProgress, setModalPhotoProgress] = useState(0);
  const [modalPhotoLabel, setModalPhotoLabel] = useState('');
  const [modalCancelPromptOpen, setModalCancelPromptOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [venueSuccessMsg, setVenueSuccessMsg] = useState<string | null>(null);

  // Lightbox & Multi-Photo Google Drive Gallery state
  const [viewerImage, setViewerImage] = useState<{ url: string; title: string } | null>(null);
  const [galleryVenue, setGalleryVenue] = useState<Venue | null>(null);
  const [showPhotoTrash, setShowPhotoTrash] = useState(false);
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [galleryUploadProgress, setGalleryUploadProgress] = useState(0);
  const [galleryUploadMsg, setGalleryUploadMsg] = useState<string | null>(null);
  const [galleryErrorMsg, setGalleryErrorMsg] = useState<string | null>(null);
  const [galleryCancelPromptOpen, setGalleryCancelPromptOpen] = useState(false);
  const [viewerDrivePhoto, setViewerDrivePhoto] = useState<VenuePhoto | null>(null);
  const modalUploadAbortRef = useRef<AbortController | null>(null);
  const galleryUploadAbortRef = useRef<AbortController | null>(null);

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

  const { data: venuePhotos = [] } = useQuery({
    queryKey: ['mobile-venue-photos'],
    queryFn: async () => {
      if (!isLiveSupabase) return [] as VenuePhoto[];
      const { data, error } = await supabase
        .from('venue_photos')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) return [] as VenuePhoto[];
      return (data || []) as VenuePhoto[];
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

      const oversized = queuedPhotos.find(
        (p) => p.fileSize && p.fileSize > DRIVE_MAX_VENUE_PHOTO_BYTES
      );
      if (oversized) {
        throw new Error(
          `"${oversized.fileName}" exceeds the 2.5 MB maximum size limit for venue photos.`
        );
      }

      if (!isLiveSupabase) {
        await saveMobileCityName(validated.city);
        mobileStore.saveVenue({
          id: editingVenue?.id,
          ...validated
        });
        return { success: true, uploadedPhotos: 0 };
      }

      await saveMobileCityName(validated.city);
      let targetVenueId = editingVenue?.id || '';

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
        const { data: insertedVenue, error } = await supabase
          .from('venues')
          .insert([validated])
          .select('id')
          .single();
        if (error) {
          if (isMissingColumnError(error)) {
            if (validated.contacts.length > 1) {
              throw new Error('Please run supabase/upgrade_v2_features.sql in Supabase SQL Editor to store multiple contacts.');
            }
            const { contacts: _omit, ...legacyPayload } = validated;
            const retry = await supabase
              .from('venues')
              .insert([legacyPayload])
              .select('id')
              .single();
            if (retry.error) throw retry.error;
            targetVenueId = retry.data.id;
          } else {
            throw error;
          }
        } else {
          targetVenueId = insertedVenue.id;
        }
      }

      let uploadedPhotos = 0;
      let cancelled = false;
      if (targetVenueId && queuedPhotos.length > 0) {
        setModalPhotoProgress(0);
        setModalCancelPromptOpen(false);
        const controller = new AbortController();
        modalUploadAbortRef.current = controller;
        try {
          for (let i = 0; i < queuedPhotos.length; i++) {
            if (controller.signal.aborted) {
              cancelled = true;
              break;
            }
            const p = queuedPhotos[i];
            setModalPhotoLabel(
              `Uploading photo ${i + 1} of ${queuedPhotos.length} to Google Drive...`
            );
            await uploadMobileUriToDrive<VenuePhoto>({
              kind: 'VENUE_PHOTO',
              uri: p.uri,
              fileName: p.fileName,
              mimeType: p.mimeType,
              fileSizeBytes: p.fileSize,
              venueId: targetVenueId,
              width: p.width,
              height: p.height,
              onProgress: (pct) => {
                const overall = Math.round(((i + pct / 100) / queuedPhotos.length) * 100);
                setModalPhotoProgress(overall);
              },
              signal: controller.signal
            });
            uploadedPhotos++;
          }
          setModalPhotoProgress(100);
        } catch (uploadErr) {
          if (isUploadCancelledError(uploadErr)) {
            cancelled = true;
          } else {
            throw uploadErr;
          }
        } finally {
          modalUploadAbortRef.current = null;
          setModalCancelPromptOpen(false);
        }
      }
      return { success: true, uploadedPhotos, cancelled };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['mobile-venues'] });
      queryClient.invalidateQueries({ queryKey: ['mobile-venue-photos'] });
      queryClient.invalidateQueries({ queryKey: ['mobile-cities'] });
      setQueuedPhotos([]);
      setModalPhotoProgress(0);
      setModalPhotoLabel('');
      closeModal();
      const count = result?.uploadedPhotos || 0;
      const msg = result?.cancelled
        ? count > 0
          ? `Venue saved with ${count} photo(s); remaining photo upload was cancelled.`
          : 'Venue saved. Photo upload was cancelled.'
        : count > 0
        ? `Venue saved and ${count} ${count === 1 ? 'photo' : 'photos'} uploaded to Google Drive successfully.`
        : editingVenue
        ? 'Venue updated successfully.'
        : 'Venue saved successfully.';
      setVenueSuccessMsg(msg);
      setTimeout(() => setVenueSuccessMsg(null), 5000);
      if (result?.cancelled) {
        Alert.alert('Upload Cancelled', msg);
      } else if (count > 0) {
        Alert.alert('Upload Complete', msg);
      }
    },
    onError: (err: any) => {
      setModalPhotoProgress(0);
      setModalPhotoLabel('');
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
    setQueuedPhotos([]);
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
    setQueuedPhotos([]);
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
    setQueuedPhotos([]);
    setFormError(null);
  };

  const pickVenueImagesFromGallery = async (directVenue?: Venue | null) => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Gallery access is required to choose venue photos.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      allowsEditing: false,
      quality: 0.9
    });
    if (result.canceled || !result.assets?.length) return;

    const picked: QueuedMobilePhoto[] = result.assets.map((a, i) => ({
      uri: a.uri,
      fileName: a.fileName || `venue_${Date.now()}_${i}.jpg`,
      mimeType: a.mimeType || 'image/jpeg',
      fileSize: a.fileSize || null,
      width: a.width || null,
      height: a.height || null
    }));

    const oversized = picked.find((p) => p.fileSize && p.fileSize > DRIVE_MAX_VENUE_PHOTO_BYTES);
    if (oversized) {
      const msg = `"${oversized.fileName}" exceeds the 2.5 MB maximum size limit for venue photos.`;
      if (directVenue) {
        setGalleryErrorMsg(msg);
      } else {
        setFormError(msg);
      }
      Alert.alert('File Too Large', msg);
      return;
    }

    if (directVenue) {
      setGalleryErrorMsg(null);
      await uploadBatchToVenue(directVenue.id, picked);
    } else {
      setFormError(null);
      setQueuedPhotos((prev) => [...prev, ...picked]);
    }
  };

  const captureVenuePhotoWithCamera = async (directVenue?: Venue | null) => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Camera access is required to take a venue photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 0.9
    });
    if (result.canceled || !result.assets?.[0]) return;

    const a = result.assets[0];
    const captured: QueuedMobilePhoto = {
      uri: a.uri,
      fileName: a.fileName || `venue_cam_${Date.now()}.jpg`,
      mimeType: a.mimeType || 'image/jpeg',
      fileSize: a.fileSize || null,
      width: a.width || null,
      height: a.height || null
    };

    if (captured.fileSize && captured.fileSize > DRIVE_MAX_VENUE_PHOTO_BYTES) {
      const msg = `"${captured.fileName}" exceeds the 2.5 MB maximum size limit for venue photos.`;
      if (directVenue) {
        setGalleryErrorMsg(msg);
      } else {
        setFormError(msg);
      }
      Alert.alert('File Too Large', msg);
      return;
    }

    if (directVenue) {
      setGalleryErrorMsg(null);
      await uploadBatchToVenue(directVenue.id, [captured]);
    } else {
      setFormError(null);
      setQueuedPhotos((prev) => [...prev, captured]);
    }
  };

  const uploadBatchToVenue = async (venueId: string, items: QueuedMobilePhoto[]) => {
    const oversized = items.find((p) => p.fileSize && p.fileSize > DRIVE_MAX_VENUE_PHOTO_BYTES);
    if (oversized) {
      const msg = `"${oversized.fileName}" exceeds the 2.5 MB maximum size limit for venue photos.`;
      setGalleryErrorMsg(msg);
      Alert.alert('File Too Large', msg);
      return;
    }

    setGalleryErrorMsg(null);
    setGalleryUploadProgress(0);
    setGalleryCancelPromptOpen(false);
    setGalleryUploading(true);
    const controller = new AbortController();
    galleryUploadAbortRef.current = controller;
    let uploadedCount = 0;
    try {
      for (let i = 0; i < items.length; i++) {
        if (controller.signal.aborted) {
          throw new Error('Upload was cancelled.');
        }
        setGalleryUploadMsg(`Uploading photo ${i + 1} of ${items.length} to Google Drive...`);
        await uploadMobileUriToDrive<VenuePhoto>({
          kind: 'VENUE_PHOTO',
          uri: items[i].uri,
          fileName: items[i].fileName,
          mimeType: items[i].mimeType,
          fileSizeBytes: items[i].fileSize,
          venueId,
          width: items[i].width,
          height: items[i].height,
          onProgress: (pct) => {
            const overall = Math.round(((i + pct / 100) / items.length) * 100);
            setGalleryUploadProgress(overall);
          },
          signal: controller.signal
        });
        uploadedCount++;
      }
      setGalleryUploadProgress(100);
      await queryClient.invalidateQueries({ queryKey: ['mobile-venue-photos'] });
      await queryClient.invalidateQueries({ queryKey: ['mobile-venues'] });
      const successText = `Successfully uploaded ${items.length} ${items.length === 1 ? 'photo' : 'photos'} to Google Drive.`;
      setGalleryUploadMsg(successText);
      setTimeout(() => setGalleryUploadMsg(null), 5000);
      Alert.alert('Upload Complete', successText);
    } catch (err: unknown) {
      if (uploadedCount > 0) {
        await queryClient.invalidateQueries({ queryKey: ['mobile-venue-photos'] });
        await queryClient.invalidateQueries({ queryKey: ['mobile-venues'] });
      }
      setGalleryUploadMsg(null);
      if (isUploadCancelledError(err)) {
        const cancelMsg =
          uploadedCount > 0
            ? `Upload cancelled (${uploadedCount} photo(s) uploaded before cancellation).`
            : 'Upload was cancelled.';
        setGalleryErrorMsg(cancelMsg);
      } else {
        const errMsg = err instanceof Error ? err.message : 'Could not upload photos.';
        setGalleryErrorMsg(errMsg);
        Alert.alert('Upload Failed', errMsg);
      }
    } finally {
      galleryUploadAbortRef.current = null;
      setGalleryCancelPromptOpen(false);
      setGalleryUploading(false);
    }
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

      {venueSuccessMsg ? (
        <View style={styles.venueSuccessBanner}>
          <CheckCircle2 size={15} color="#047857" />
          <Text style={styles.galleryBannerText}>{venueSuccessMsg}</Text>
          <TouchableOpacity onPress={() => setVenueSuccessMsg(null)}>
            <X size={14} color="#047857" />
          </TouchableOpacity>
        </View>
      ) : null}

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
        renderItem={({ item }) => {
          const activeDrivePhotos = venuePhotos.filter(
            (p) => p.venue_id === item.id && !p.deleted_at
          );
          const coverPhoto = activeDrivePhotos[0] || null;
          const coverRatio =
            coverPhoto?.width && coverPhoto?.height
              ? coverPhoto.width / coverPhoto.height
              : undefined;

          return (
          <View style={styles.card}>
            {/* Google Drive Multi-Photo Cover or Legacy URL Photo */}
            {coverPhoto ? (
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={() => {
                  setShowPhotoTrash(false);
                  setGalleryUploadMsg(null);
                  setGalleryErrorMsg(null);
                  setGalleryVenue(item);
                }}
                style={styles.driveCoverWrapper}
              >
                <SecureDriveImage
                  kind="VENUE_PHOTO"
                  recordId={coverPhoto.id}
                  aspectRatio={coverRatio}
                  style={{ maxHeight: 240 }}
                  resizeMode="contain"
                />
                <View style={styles.lightboxBadge}>
                  <ImageIcon size={12} color="#FFFFFF" />
                  <Text style={styles.lightboxBadgeText}>
                    {activeDrivePhotos.length} {activeDrivePhotos.length === 1 ? 'Photo' : 'Photos'} (Drive)
                  </Text>
                </View>
              </TouchableOpacity>
            ) : item.photo_url ? (
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={() => setViewerImage({ url: item.photo_url!, title: item.name })}
                style={styles.thumbnailWrapper}
              >
                <Image source={{ uri: item.photo_url }} style={styles.thumbnailImage} resizeMode="contain" />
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

              {/* Google Drive Photos Gallery Trigger */}
              <TouchableOpacity
                style={styles.driveGalleryBarBtn}
                onPress={() => {
                  setShowPhotoTrash(false);
                  setGalleryUploadMsg(null);
                  setGalleryErrorMsg(null);
                  setGalleryVenue(item);
                }}
                activeOpacity={0.75}
              >
                <ImageIcon size={14} color={colors.primary} />
                <Text style={styles.driveGalleryBarText}>
                  Manage Google Drive Photos ({activeDrivePhotos.length})
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          );
        }}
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
      <Modal
        visible={isModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (saveMutation.isPending && queuedPhotos.length > 0) {
            setModalCancelPromptOpen(true);
          } else if (!saveMutation.isPending) {
            closeModal();
          }
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingVenue ? 'Edit Venue' : 'Add New Venue'}
              </Text>
              <TouchableOpacity
                onPress={closeModal}
                disabled={saveMutation.isPending}
                style={saveMutation.isPending ? { opacity: 0.4 } : undefined}
              >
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
                <Text style={styles.fieldLabel}>Venue Photos (Google Drive · Max 2.5 MB each)</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    style={[styles.photoPickBtn, saveMutation.isPending && { opacity: 0.5 }]}
                    disabled={saveMutation.isPending}
                    onPress={() => captureVenuePhotoWithCamera(null)}
                  >
                    <Camera size={15} color={colors.primary} />
                    <Text style={styles.photoPickBtnText}>Camera</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.photoPickBtn, saveMutation.isPending && { opacity: 0.5 }]}
                    disabled={saveMutation.isPending}
                    onPress={() => pickVenueImagesFromGallery(null)}
                  >
                    <ImageIcon size={15} color="#2563EB" />
                    <Text style={styles.photoPickBtnText}>Gallery (Multi)</Text>
                  </TouchableOpacity>
                </View>
                {queuedPhotos.length > 0 && (
                  <View style={{ marginTop: 8, gap: 4 }}>
                    {queuedPhotos.map((qp, idx) => (
                      <View key={idx} style={styles.queuedPhotoRow}>
                        <Text style={styles.queuedPhotoText} numberOfLines={1}>
                          {qp.fileName}
                        </Text>
                        {!saveMutation.isPending ? (
                          <TouchableOpacity
                            onPress={() =>
                              setQueuedPhotos((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <X size={14} color={colors.primary} />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ))}
                  </View>
                )}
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
              <TouchableOpacity
                style={[styles.cancelBtn, saveMutation.isPending && { opacity: 0.5 }]}
                onPress={closeModal}
                disabled={saveMutation.isPending}
              >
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

          {saveMutation.isPending && queuedPhotos.length > 0 ? (
            <CircularUploadProgress
              progress={modalPhotoProgress}
              label={modalPhotoLabel || 'Uploading venue photos to Google Drive...'}
              cancelPromptOpen={modalCancelPromptOpen}
              onCancelPromptChange={setModalCancelPromptOpen}
              onConfirmCancel={() => modalUploadAbortRef.current?.abort()}
            />
          ) : null}
        </View>
      </Modal>
      {/* Multi-Photo Google Drive Gallery Modal (Custom Aspect Ratios) */}
      {galleryVenue && (() => {
        const allForVenue = venuePhotos.filter((p) => p.venue_id === galleryVenue.id);
        const activeList = allForVenue.filter((p) => !p.deleted_at);
        const trashedList = allForVenue.filter((p) => Boolean(p.deleted_at));
        const shownList = showPhotoTrash ? trashedList : activeList;

        return (
          <Modal
            visible={Boolean(galleryVenue)}
            animationType="slide"
            onRequestClose={() => {
              if (galleryUploading) {
                setGalleryCancelPromptOpen(true);
              } else {
                setGalleryVenue(null);
              }
            }}
          >
            <View style={{ flex: 1, backgroundColor: colors.surfaceSubtle }}>
              <View style={styles.headerRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.screenTitle} numberOfLines={1}>
                    {galleryVenue.name}
                  </Text>
                  <Text style={styles.screenSubtitle}>
                    Google Drive → Venues / {galleryVenue.name} (Max 2.5 MB each)
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {isAdmin && (
                    <TouchableOpacity
                      style={[
                        styles.trashPillBtn,
                        showPhotoTrash && { backgroundColor: '#222222', borderColor: '#222222' }
                      ]}
                      onPress={() => setShowPhotoTrash(!showPhotoTrash)}
                    >
                      <Trash2 size={13} color={showPhotoTrash ? '#FFFFFF' : colors.textSecondary} />
                      <Text
                        style={[
                          styles.trashPillText,
                          showPhotoTrash && { color: '#FFFFFF' }
                        ]}
                      >
                        Trash ({trashedList.length})
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={() => setGalleryVenue(null)}
                    disabled={galleryUploading}
                    style={[{ padding: 4 }, galleryUploading && { opacity: 0.4 }]}
                  >
                    <X size={22} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>
              </View>

              {!showPhotoTrash && (
                <View style={styles.galleryUploadBar}>
                  <TouchableOpacity
                    style={[styles.photoPickBtn, galleryUploading && { opacity: 0.6 }]}
                    disabled={galleryUploading}
                    onPress={() => captureVenuePhotoWithCamera(galleryVenue)}
                  >
                    <Camera size={16} color={colors.primary} />
                    <Text style={styles.photoPickBtnText}>Take Photo</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.photoPickBtn, galleryUploading && { opacity: 0.6 }]}
                    disabled={galleryUploading}
                    onPress={() => pickVenueImagesFromGallery(galleryVenue)}
                  >
                    <ImageIcon size={16} color="#2563EB" />
                    <Text style={styles.photoPickBtnText}>Choose Multiple</Text>
                  </TouchableOpacity>
                </View>
              )}

              {galleryErrorMsg ? (
                <View style={styles.galleryErrorBanner}>
                  <AlertCircle size={15} color={colors.primary} />
                  <Text style={[styles.errorText, { flex: 1 }]}>{galleryErrorMsg}</Text>
                  <TouchableOpacity onPress={() => setGalleryErrorMsg(null)}>
                    <X size={14} color={colors.primary} />
                  </TouchableOpacity>
                </View>
              ) : null}

              {!galleryUploading && galleryUploadMsg ? (
                <View style={styles.galleryBanner}>
                  <CheckCircle2 size={15} color="#047857" />
                  <Text style={styles.galleryBannerText}>{galleryUploadMsg}</Text>
                </View>
              ) : null}

              <ScrollView contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 32 }}>
                {shownList.length === 0 ? (
                  <View style={styles.emptyGalleryBox}>
                    <ImageIcon size={30} color={colors.textMuted} />
                    <Text style={{ fontSize: 12, color: colors.textSecondary, textAlign: 'center' }}>
                      {showPhotoTrash
                        ? 'Trash is empty.'
                        : 'No photos uploaded yet. Tap "Take Photo" or "Choose Multiple" above.'}
                    </Text>
                  </View>
                ) : (
                  shownList.map((photo) => {
                    const ratio =
                      photo.width && photo.height ? photo.width / photo.height : undefined;
                    return (
                      <View key={photo.id} style={styles.galleryPhotoCard}>
                        <TouchableOpacity
                          activeOpacity={0.9}
                          onPress={() => setViewerDrivePhoto(photo)}
                        >
                          <SecureDriveImage
                            kind="VENUE_PHOTO"
                            recordId={photo.id}
                            aspectRatio={ratio}
                            resizeMode="contain"
                          />
                        </TouchableOpacity>
                        <View style={styles.galleryPhotoFooter}>
                          <Text style={styles.galleryPhotoMeta} numberOfLines={1}>
                            {photo.width && photo.height ? `${photo.width}×${photo.height} · ` : ''}
                            {photo.original_name || photo.file_name}
                          </Text>
                          {isAdmin && !showPhotoTrash ? (
                            <TouchableOpacity
                              onPress={() =>
                                Alert.alert('Move to Trash', 'Move this photo to Trash?', [
                                  { text: 'Cancel', style: 'cancel' },
                                  {
                                    text: 'Move to Trash',
                                    style: 'destructive',
                                    onPress: async () => {
                                      await manageMobileDriveRecord({
                                        action: 'soft-delete',
                                        kind: 'VENUE_PHOTO',
                                        id: photo.id
                                      });
                                      await queryClient.invalidateQueries({
                                        queryKey: ['mobile-venue-photos']
                                      });
                                    }
                                  }
                                ])
                              }
                            >
                              <Trash2 size={15} color={colors.primary} />
                            </TouchableOpacity>
                          ) : null}
                          {isAdmin && showPhotoTrash ? (
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                              <TouchableOpacity
                                onPress={async () => {
                                  await manageMobileDriveRecord({
                                    action: 'restore',
                                    kind: 'VENUE_PHOTO',
                                    id: photo.id
                                  });
                                  await queryClient.invalidateQueries({
                                    queryKey: ['mobile-venue-photos']
                                  });
                                }}
                              >
                                <RotateCcw size={15} color="#047857" />
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() =>
                                  Alert.alert('Delete Forever', 'Permanently delete this photo?', [
                                    { text: 'Cancel', style: 'cancel' },
                                    {
                                      text: 'Delete Forever',
                                      style: 'destructive',
                                      onPress: async () => {
                                        await manageMobileDriveRecord({
                                          action: 'delete-forever',
                                          kind: 'VENUE_PHOTO',
                                          id: photo.id
                                        });
                                        await queryClient.invalidateQueries({
                                          queryKey: ['mobile-venue-photos']
                                        });
                                      }
                                    }
                                  ])
                                }
                              >
                                <Trash2 size={15} color={colors.primary} />
                              </TouchableOpacity>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    );
                  })
                )}
              </ScrollView>

              {viewerDrivePhoto ? (
                <Modal
                  visible={Boolean(viewerDrivePhoto)}
                  transparent
                  animationType="fade"
                  onRequestClose={() => setViewerDrivePhoto(null)}
                >
                  <View style={styles.lightboxBackdrop}>
                    <View style={styles.lightboxHeader}>
                      <Text style={styles.lightboxTitle} numberOfLines={1}>
                        {viewerDrivePhoto.original_name || viewerDrivePhoto.file_name}
                      </Text>
                      <TouchableOpacity
                        style={styles.lightboxCloseBtn}
                        onPress={() => setViewerDrivePhoto(null)}
                      >
                        <X size={20} color="#FFFFFF" />
                      </TouchableOpacity>
                    </View>
                    <View style={styles.lightboxContainer}>
                      <SecureDriveImage
                        kind="VENUE_PHOTO"
                        recordId={viewerDrivePhoto.id}
                        style={styles.lightboxImage}
                        resizeMode="contain"
                      />
                    </View>
                  </View>
                </Modal>
              ) : null}
              {galleryUploading ? (
                <CircularUploadProgress
                  progress={galleryUploadProgress}
                  label={galleryUploadMsg || 'Uploading photos to Google Drive...'}
                  cancelPromptOpen={galleryCancelPromptOpen}
                  onCancelPromptChange={setGalleryCancelPromptOpen}
                  onConfirmCancel={() => galleryUploadAbortRef.current?.abort()}
                />
              ) : null}
            </View>
          </Modal>
        );
      })()}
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
  },
  driveCoverWrapper: {
    backgroundColor: '#F3F4F6',
    position: 'relative',
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  driveGalleryBarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 8,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#F9FAFB'
  },
  driveGalleryBarText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary
  },
  photoPickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#F9FAFB'
  },
  photoPickBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary
  },
  queuedPhotoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 5,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA'
  },
  queuedPhotoText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: colors.textPrimary,
    marginRight: 8
  },
  trashPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#F9FAFB'
  },
  trashPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary
  },
  galleryUploadBar: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  galleryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 10,
    borderRadius: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0'
  },
  galleryBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#065F46'
  },
  venueSuccessBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 10,
    padding: 10,
    borderRadius: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0'
  },
  galleryErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 10,
    borderRadius: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA'
  },
  emptyGalleryBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 28,
    alignItems: 'center',
    gap: 8
  },
  galleryPhotoCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    overflow: 'hidden'
  },
  galleryPhotoFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border
  },
  galleryPhotoMeta: {
    flex: 1,
    fontSize: 11,
    color: colors.textSecondary,
    marginRight: 8
  }
});
