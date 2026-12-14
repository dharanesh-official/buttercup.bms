import React, { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, logUserActivity, isLiveSupabase, localStore } from '../lib/supabase';
import {
  Venue,
  VenuePhoto,
  VenueSchema,
  ContactEntry,
  DRIVE_MAX_VENUE_PHOTO_BYTES,
  getContactList,
  isMissingColumnError,
  normalizeCity,
  mergeCityNames,
  formatCurrencyINR
} from '@buttercup/shared';
import { useAuth } from '../context/AuthContext';
import {
  getSignedDriveUrl,
  isUploadCancelledError,
  manageDriveRecord,
  uploadFileToDrive
} from '../lib/driveClient';
import { SecureDriveImage } from '../components/SecureDriveImage';
import {
  CircularUploadProgress,
  useUploadBeforeUnload
} from '../components/CircularUploadProgress';
import { formatFriendlyError } from '../lib/security';
import { saveCityName, useSavedCities } from '../lib/cities';
import { CityAutocompleteInput } from '../components/CityAutocompleteInput';
import {
  Search,
  Plus,
  Trash2,
  Edit2,
  AlertCircle,
  CheckCircle2,
  Building2,
  Phone,
  User,
  Users2,
  MapPin,
  Image as ImageIcon,
  Upload,
  RotateCcw,
  Download,
  X
} from 'lucide-react';

export const VenuesPage: React.FC = () => {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCity, setSelectedCity] = useState<string>('ALL');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingVenue, setEditingVenue] = useState<Venue | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [lightboxVenue, setLightboxVenue] = useState<Venue | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<VenuePhoto | null>(null);

  // Venue Photos Gallery & Drive Upload State
  const [galleryVenue, setGalleryVenue] = useState<Venue | null>(null);
  const [showPhotoTrash, setShowPhotoTrash] = useState(false);
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [galleryUploadProgress, setGalleryUploadProgress] = useState(0);
  const [galleryUploadStatus, setGalleryUploadStatus] = useState<string | null>(null);
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [queuedDriveFiles, setQueuedDriveFiles] = useState<File[]>([]);
  const [modalPhotoProgress, setModalPhotoProgress] = useState(0);
  const [modalPhotoStatus, setModalPhotoStatus] = useState('');
  const [venueSuccessMessage, setVenueSuccessMessage] = useState<string | null>(null);
  const modalUploadAbortRef = useRef<AbortController | null>(null);
  const galleryUploadAbortRef = useRef<AbortController | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [contacts, setContacts] = useState<ContactEntry[]>([{ name: '', phone: '' }]);
  const [capacity, setCapacity] = useState('');
  const [cost, setCost] = useState('');
  const [area, setArea] = useState('');
  const [city, setCity] = useState('');
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Fetch Venues
  const { data: venues = [], isLoading } = useQuery({
    queryKey: ['venues-list'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getVenues();
      const { data, error } = await supabase
        .from('venues')
        .select('*')
        .order('name', { ascending: true });
      if (error) throw error;
      return (data || []) as Venue[];
    }
  });

  // Fetch Venue Photos stored in Google Drive
  const { data: venuePhotos = [] } = useQuery({
    queryKey: ['venue-photos'],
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

  const { data: savedCities = [] } = useSavedCities();

  // Cities for filter and autocomplete suggestions
  const cities = mergeCityNames(savedCities, venues.map((v) => v.city));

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
    setQueuedDriveFiles([]);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (venue: Venue) => {
    setEditingVenue(venue);
    setName(venue.name);
    const existingContacts = getContactList(venue.contacts, venue.contact_person, venue.mobile_number);
    setContacts(existingContacts.length > 0 ? existingContacts : [{ name: '', phone: '' }]);
    setCapacity(venue.capacity.toString());
    setCost(venue.cost.toString());
    setArea(venue.area || '');
    setCity(normalizeCity(venue.city || ''));
    setDescription(venue.description || '');
    setPhotoUrl(venue.photo_url || '');
    setQueuedDriveFiles([]);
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
        city,
        description: description || null,
        photo_url: photoUrl || null
      });

      const oversizedQueued = queuedDriveFiles.find((f) => f.size > DRIVE_MAX_VENUE_PHOTO_BYTES);
      if (oversizedQueued) {
        throw new Error(`"${oversizedQueued.name}" exceeds the 2.5 MB maximum size limit for venue photos.`);
      }

      if (!isLiveSupabase) {
        await saveCityName(validated.city);
        localStore.saveVenue({
          id: editingVenue?.id,
          ...validated
        });
        return { uploadedPhotos: 0 };
      }

      await saveCityName(validated.city);
      let targetVenueId = editingVenue?.id || '';

      if (editingVenue) {
        const { error } = await supabase
          .from('venues')
          .update(validated)
          .eq('id', editingVenue.id);
        if (error) {
          if (isMissingColumnError(error)) {
            if (validated.contacts.length > 1) {
              throw new Error('Please run supabase/upgrade_v2_features.sql in Supabase SQL Editor to store multiple venue contacts.');
            }
            const { contacts: _omit, ...legacyPayload } = validated;
            const retry = await supabase.from('venues').update(legacyPayload).eq('id', editingVenue.id);
            if (retry.error) throw retry.error;
          } else {
            throw error;
          }
        }
        await logUserActivity('UPDATE', 'VENUES', editingVenue.id, { name: validated.name });
      } else {
        const { data, error } = await supabase
          .from('venues')
          .insert([validated])
          .select('id')
          .single();
        if (error) {
          if (isMissingColumnError(error)) {
            if (validated.contacts.length > 1) {
              throw new Error('Please run supabase/upgrade_v2_features.sql in Supabase SQL Editor to store multiple venue contacts.');
            }
            const { contacts: _omit, ...legacyPayload } = validated;
            const retry = await supabase.from('venues').insert([legacyPayload]).select('id').single();
            if (retry.error) throw retry.error;
            targetVenueId = retry.data.id;
            await logUserActivity('CREATE', 'VENUES', retry.data.id, { name: validated.name });
          } else {
            throw error;
          }
        } else {
          targetVenueId = data.id;
          await logUserActivity('CREATE', 'VENUES', data.id, { name: validated.name });
        }
      }

      // Upload queued Google Drive photos sequentially after venue ID exists
      let uploadedPhotos = 0;
      let cancelled = false;
      if (targetVenueId && queuedDriveFiles.length > 0) {
        setModalPhotoProgress(0);
        const controller = new AbortController();
        modalUploadAbortRef.current = controller;
        try {
          for (let i = 0; i < queuedDriveFiles.length; i++) {
            if (controller.signal.aborted) {
              cancelled = true;
              break;
            }
            setModalPhotoStatus(
              `Uploading photo ${i + 1} of ${queuedDriveFiles.length} to Google Drive...`
            );
            await uploadFileToDrive<VenuePhoto>({
              kind: 'VENUE_PHOTO',
              file: queuedDriveFiles[i],
              venueId: targetVenueId,
              onProgress: (pct) => {
                const overall = Math.round(((i + pct / 100) / queuedDriveFiles.length) * 100);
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
        }
      }
      return { uploadedPhotos, cancelled };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['venues-list'] });
      queryClient.invalidateQueries({ queryKey: ['venue-photos'] });
      queryClient.invalidateQueries({ queryKey: ['cities'] });
      setQueuedDriveFiles([]);
      setModalPhotoProgress(0);
      setModalPhotoStatus('');
      setIsModalOpen(false);
      if (result?.cancelled) {
        setVenueSuccessMessage(
          result.uploadedPhotos > 0
            ? `Venue saved with ${result.uploadedPhotos} photo(s); remaining photo upload was cancelled.`
            : 'Venue saved. Photo upload was cancelled.'
        );
      } else if (result?.uploadedPhotos && result.uploadedPhotos > 0) {
        setVenueSuccessMessage(
          `Venue saved and ${result.uploadedPhotos} ${result.uploadedPhotos === 1 ? 'photo' : 'photos'} uploaded to Google Drive successfully.`
        );
      } else {
        setVenueSuccessMessage(editingVenue ? 'Venue updated successfully.' : 'Venue saved successfully.');
      }
      setTimeout(() => setVenueSuccessMessage(null), 5000);
    },
    onError: (err: any) => {
      setModalPhotoProgress(0);
      setModalPhotoStatus('');
      setFormError(formatFriendlyError(err, 'Error saving venue'));
    }
  });

  useUploadBeforeUnload(
    galleryUploading || (saveMutation.isPending && queuedDriveFiles.length > 0)
  );

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isLiveSupabase) {
        localStore.deleteVenue(id);
        return;
      }
      const { error } = await supabase.from('venues').delete().eq('id', id);
      if (error) throw error;
      await logUserActivity('DELETE', 'VENUES', id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['venues-list'] });
      setDeleteConfirmId(null);
    }
  });

  // Filter and search venues by name, area, city, or any contact
  const filteredVenues = venues.filter((v) => {
    const term = searchTerm.toLowerCase();
    const venueContacts = getContactList(v.contacts, v.contact_person, v.mobile_number);
    const matchesSearch =
      v.name.toLowerCase().includes(term) ||
      (v.area || '').toLowerCase().includes(term) ||
      v.city.toLowerCase().includes(term) ||
      venueContacts.some((c) => c.name.toLowerCase().includes(term) || c.phone.includes(searchTerm));
    const matchesCity = selectedCity === 'ALL' || normalizeCity(v.city || '') === selectedCity;
    return matchesSearch && matchesCity;
  });

  // Queue multiple Drive photos inside Create/Edit Venue modal
  const handleQueueDrivePhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const oversized = files.find((f) => f.size > DRIVE_MAX_VENUE_PHOTO_BYTES);
    if (oversized) {
      setFormError(`"${oversized.name}" exceeds the 2.5 MB maximum size limit for venue photos.`);
      return;
    }
    setFormError(null);
    setQueuedDriveFiles((prev) => [...prev, ...files]);
  };

  // Multi-file direct upload inside Venue Photos Gallery modal
  const handleGalleryMultiUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!galleryVenue) return;
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const oversized = files.find((f) => f.size > DRIVE_MAX_VENUE_PHOTO_BYTES);
    if (oversized) {
      setGalleryError(`"${oversized.name}" exceeds the 2.5 MB maximum size limit for venue photos.`);
      return;
    }

    setGalleryError(null);
    setGalleryUploadProgress(0);
    setGalleryUploading(true);
    const controller = new AbortController();
    galleryUploadAbortRef.current = controller;
    let uploadedCount = 0;
    try {
      for (let idx = 0; idx < files.length; idx++) {
        if (controller.signal.aborted) {
          throw new Error('Upload was cancelled.');
        }
        setGalleryUploadStatus(`Uploading photo ${idx + 1} of ${files.length} to Google Drive...`);
        await uploadFileToDrive<VenuePhoto>({
          kind: 'VENUE_PHOTO',
          file: files[idx],
          venueId: galleryVenue.id,
          onProgress: (pct) => {
            const overall = Math.round(((idx + pct / 100) / files.length) * 100);
            setGalleryUploadProgress(overall);
          },
          signal: controller.signal
        });
        uploadedCount++;
      }
      setGalleryUploadProgress(100);
      await queryClient.invalidateQueries({ queryKey: ['venue-photos'] });
      await queryClient.invalidateQueries({ queryKey: ['venues-list'] });
      setGalleryUploadStatus(
        `Successfully uploaded ${files.length} ${files.length === 1 ? 'photo' : 'photos'} to Google Drive.`
      );
      setTimeout(() => setGalleryUploadStatus(null), 5000);
    } catch (err: unknown) {
      if (uploadedCount > 0) {
        await queryClient.invalidateQueries({ queryKey: ['venue-photos'] });
        await queryClient.invalidateQueries({ queryKey: ['venues-list'] });
      }
      setGalleryUploadStatus(null);
      if (isUploadCancelledError(err)) {
        setGalleryError(
          uploadedCount > 0
            ? `Upload cancelled (${uploadedCount} photo(s) uploaded before cancellation).`
            : 'Upload was cancelled.'
        );
      } else {
        setGalleryError(err instanceof Error ? err.message : 'Failed to upload photos.');
      }
    } finally {
      galleryUploadAbortRef.current = null;
      setGalleryUploading(false);
    }
  };

  const handleSoftDeletePhoto = async (photo: VenuePhoto) => {
    try {
      setGalleryError(null);
      await manageDriveRecord({ action: 'soft-delete', kind: 'VENUE_PHOTO', id: photo.id });
      await queryClient.invalidateQueries({ queryKey: ['venue-photos'] });
    } catch (err: unknown) {
      setGalleryError(err instanceof Error ? err.message : 'Could not move photo to Trash.');
    }
  };

  const handleRestorePhoto = async (photo: VenuePhoto) => {
    try {
      setGalleryError(null);
      await manageDriveRecord({ action: 'restore', kind: 'VENUE_PHOTO', id: photo.id });
      await queryClient.invalidateQueries({ queryKey: ['venue-photos'] });
    } catch (err: unknown) {
      setGalleryError(err instanceof Error ? err.message : 'Could not restore photo.');
    }
  };

  const handleDeletePhotoForever = async (photo: VenuePhoto) => {
    try {
      setGalleryError(null);
      await manageDriveRecord({ action: 'delete-forever', kind: 'VENUE_PHOTO', id: photo.id });
      await queryClient.invalidateQueries({ queryKey: ['venue-photos'] });
    } catch (err: unknown) {
      setGalleryError(err instanceof Error ? err.message : 'Could not permanently delete photo.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <h1 className="text-xl font-bold text-[#222222]">Venue Management</h1>
          <p className="text-xs text-[#6B7280]">
            Directory of verified banquet halls, mandapams, auditoriums, capacities, and rental costs
          </p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Add Venue</span>
        </button>
      </div>

      {venueSuccessMessage && (
        <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-sm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{venueSuccessMessage}</span>
          </div>
          <button type="button" onClick={() => setVenueSuccessMessage(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search and Filters Bar */}
      <div className="bg-white p-3 border border-[#E5E7EB] rounded-sm flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
          <input
            type="text"
            placeholder="Search by venue name, area, or city (e.g. Palayapalayam, Erode)..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
          />
        </div>

        <div className="flex gap-2">
          <select
            value={selectedCity}
            onChange={(e) => setSelectedCity(e.target.value)}
            className="px-2.5 py-1.5 border border-[#E5E7EB] text-xs rounded-sm text-[#222222] focus:outline-none focus:border-[#C62828]"
          >
            <option value="ALL">All Cities</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Venues Grid Display */}
      {filteredVenues.length === 0 ? (
        <div className="bg-white p-12 border border-[#E5E7EB] rounded-sm text-center text-[#6B7280] text-xs">
          <Building2 className="w-10 h-10 mx-auto text-gray-300 mb-2" />
          <p>{isLoading ? 'Loading venues directory...' : 'No venues match the selected search criteria.'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredVenues.map((venue) => {
            const activeDrivePhotos = venuePhotos.filter(
              (p) => p.venue_id === venue.id && !p.deleted_at
            );
            const coverDrivePhoto = activeDrivePhotos[0] || null;
            return (
            <div
              key={venue.id}
              className="bg-white border border-[#E5E7EB] rounded-sm overflow-hidden flex flex-col justify-between hover:shadow-xs transition-shadow"
            >
              <div>
                {/* Cover Photo (Google Drive multi-photo or legacy photo_url, preserving custom aspect ratios) */}
                {coverDrivePhoto ? (
                  <div
                    onClick={() => {
                      setShowPhotoTrash(false);
                      setGalleryError(null);
                      setGalleryVenue(venue);
                    }}
                    className="w-full min-h-[140px] max-h-60 overflow-hidden bg-[#111827]/5 relative cursor-pointer group flex items-center justify-center border-b border-[#E5E7EB]"
                    title="Click to open Venue Photos Gallery"
                  >
                    <SecureDriveImage
                      kind="VENUE_PHOTO"
                      recordId={coverDrivePhoto.id}
                      alt={venue.name}
                      className="max-h-60 w-full h-auto object-contain"
                    />
                    <div className="absolute top-2 left-2 bg-black/75 text-white text-[10px] font-semibold px-2 py-0.5 rounded-xs flex items-center gap-1">
                      <ImageIcon className="w-3 h-3" />
                      <span>{activeDrivePhotos.length} Photos</span>
                    </div>
                    <div className="absolute top-2 right-2 bg-black/70 text-white text-[10px] font-semibold px-2 py-0.5 rounded-xs">
                      {venue.capacity} Pax
                    </div>
                  </div>
                ) : venue.photo_url ? (
                  <div
                    onClick={() => setLightboxVenue(venue)}
                    className="w-full min-h-[140px] max-h-56 overflow-hidden bg-gray-100 relative cursor-pointer group flex items-center justify-center"
                    title="Click to view full photo"
                  >
                    <img
                      src={venue.photo_url}
                      alt={venue.name}
                      className="max-h-56 w-full h-auto object-contain transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                      <span className="opacity-0 group-hover:opacity-100 bg-black/75 text-white text-[11px] font-medium px-2 py-1 rounded-xs transition-opacity flex items-center gap-1">
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>View Photo</span>
                      </span>
                    </div>
                    <div className="absolute top-2 right-2 bg-black/70 text-white text-[10px] font-semibold px-2 py-0.5 rounded-xs">
                      {venue.capacity} Pax
                    </div>
                  </div>
                ) : (
                  <div
                    onClick={() => {
                      setShowPhotoTrash(false);
                      setGalleryError(null);
                      setGalleryVenue(venue);
                    }}
                    className="h-20 bg-[#F8F8F8] border-b border-[#E5E7EB] flex items-center justify-between px-4 cursor-pointer hover:bg-gray-100"
                    title="Click to upload photos for this venue"
                  >
                    <div className="flex items-center gap-2 text-gray-500">
                      <Building2 className="w-7 h-7 text-gray-400" />
                      <span className="text-[11px] font-medium text-[#6B7280]">+ Upload Venue Photos</span>
                    </div>
                    <span className="text-[10px] font-semibold bg-gray-200 text-[#4B5563] px-2 py-0.5 rounded-xs">
                      {venue.capacity} Pax Capacity
                    </span>
                  </div>
                )}

                {/* Content Block */}
                <div className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-sm text-[#222222] line-clamp-1">{venue.name}</h3>
                    <div className="font-bold text-xs text-[#C62828] shrink-0">
                      {formatCurrencyINR(venue.cost)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs text-[#4B5563]">
                    <MapPin className="w-3.5 h-3.5 text-[#C62828] shrink-0" />
                    {venue.area ? (
                      <>
                        <span className="font-medium text-[#222222]">{venue.area}</span>, <span>{venue.city}</span>
                      </>
                    ) : (
                      <span className="font-medium text-[#222222]">{venue.city}</span>
                    )}
                  </div>

                  <div className="pt-2 border-t border-gray-100 space-y-1.5 text-[11px] text-[#6B7280]">
                    {getContactList(venue.contacts, venue.contact_person, venue.mobile_number).map((c, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 min-w-0">
                          <User className="w-3 h-3 text-gray-400 shrink-0" />
                          <span className="truncate font-medium text-[#374151]" title={c.name}>
                            {c.name}
                          </span>
                        </div>
                        <a
                          href={`tel:${c.phone}`}
                          className="font-medium text-[#C62828] hover:underline focus:outline-none flex items-center gap-1 shrink-0"
                          title={`Call ${c.name}`}
                        >
                          <Phone className="w-3 h-3 text-[#C62828] shrink-0" />
                          <span>{c.phone}</span>
                        </a>
                      </div>
                    ))}
                  </div>

                  {venue.description && (
                    <p className="text-[11px] text-[#6B7280] line-clamp-2 pt-1 border-t border-gray-50">
                      {venue.description}
                    </p>
                  )}
                </div>
              </div>

              {/* Card Footer Actions */}
              <div className="p-2.5 bg-[#F8F8F8] border-t border-[#E5E7EB] flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowPhotoTrash(false);
                    setGalleryError(null);
                    setGalleryVenue(venue);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-white border border-[#E5E7EB] hover:border-[#C62828] text-[#222222] rounded-xs transition-colors"
                >
                  <ImageIcon className="w-3 h-3 text-[#C62828]" />
                  <span>Photos ({activeDrivePhotos.length})</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => openEditModal(venue)}
                    className="p-1.5 text-[#4B5563] hover:text-[#222222] rounded-xs"
                    title="Edit Venue"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setDeleteConfirmId(venue.id)}
                    className="p-1.5 text-[#4B5563] hover:text-[#C62828] rounded-xs"
                    title="Delete Venue"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white p-5 border border-[#E5E7EB] rounded-sm max-w-sm w-full space-y-3">
            <h3 className="text-sm font-bold text-[#222222]">Confirm Venue Deletion</h3>
            <p className="text-xs text-[#6B7280]">
              Are you sure you want to permanently delete this venue record from the directory? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => deleteMutation.mutate(deleteConfirmId)}
                className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-medium rounded-sm hover:bg-[#B71C1C]"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Venue Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-sm max-w-lg w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h2 className="text-sm font-bold text-[#222222]">
                {editingVenue ? 'Edit Venue Details' : 'Register New Venue'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                disabled={saveMutation.isPending}
                className="text-gray-400 hover:text-black disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 bg-red-50 border border-red-200 text-[#C62828] text-xs rounded-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Venue Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Sengunthar Kalyana Mandapam"
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
              </div>

              {/* Multiple Labeled Phone Numbers */}
              <div className="space-y-2 bg-[#F8FAFC] p-3 border border-[#E5E7EB] rounded-sm">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-[#222222]">
                    Contact Persons & Phone Numbers *
                  </label>
                  <button
                    type="button"
                    onClick={addContactRow}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C62828] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Phone Number</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {contacts.map((contact, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-5">
                        <input
                          type="text"
                          required
                          value={contact.name}
                          onChange={(e) => handleContactChange(idx, 'name', e.target.value)}
                          placeholder="Label (e.g. Primary, Office, Manager)"
                          className="w-full px-2.5 py-1.5 bg-white border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                        />
                      </div>
                      <div className={contacts.length > 1 ? 'col-span-6' : 'col-span-7'}>
                        <input
                          type="tel"
                          required
                          value={contact.phone}
                          onChange={(e) => handleContactChange(idx, 'phone', e.target.value)}
                          placeholder="Phone (e.g. 9842712345)"
                          className="w-full px-2.5 py-1.5 bg-white border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                        />
                      </div>
                      {contacts.length > 1 && (
                        <div className="col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => removeContactRow(idx)}
                            className="p-1 text-gray-400 hover:text-[#C62828]"
                            title="Remove contact"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Capacity (Max Persons) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    placeholder="e.g. 1200"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Venue Cost (₹) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                    placeholder="e.g. 85000"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Area / Landmark (Optional)
                  </label>
                  <input
                    type="text"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="e.g. Palayapalayam"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
                </div>
                <CityAutocompleteInput
                  value={city}
                  onChange={setCity}
                  cities={cities}
                  label="City * (Auto-uppercase & auto-saved)"
                  placeholder="e.g. ERODE"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Description & Facilities (Optional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="AC dining, rooms available, generator backup, parking capacity..."
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
              </div>

              {/* Multi-Photo Upload to Google Drive (Custom Aspect Ratios) */}
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Venue Photos (Optional · Uploads multiple to Google Drive · Any Aspect Ratio)
                </label>
                <label className="flex items-center justify-center gap-2 border border-dashed border-[#D1D5DB] hover:border-[#C62828] rounded-sm p-2.5 cursor-pointer bg-[#F9FAFB] text-xs text-[#4B5563]">
                  <Upload className="w-4 h-4 text-[#C62828]" />
                  <span>Select one or more photos (JPG, PNG, WebP · Max 2.5 MB each)</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={saveMutation.isPending}
                    onChange={handleQueueDrivePhotos}
                    className="hidden"
                  />
                </label>
                {queuedDriveFiles.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {queuedDriveFiles.map((file, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between text-[11px] bg-[#FEF2F2] border border-red-200 px-2 py-1 rounded-xs"
                      >
                        <span className="truncate font-medium text-[#222222]">{file.name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setQueuedDriveFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-gray-400 hover:text-[#C62828] ml-2"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {saveMutation.isPending && queuedDriveFiles.length > 0 && (
                <CircularUploadProgress
                  progress={modalPhotoProgress}
                  label={modalPhotoStatus || 'Uploading venue photos to Google Drive...'}
                  onConfirmCancel={() => modalUploadAbortRef.current?.abort()}
                />
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={saveMutation.isPending}
                  className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-medium rounded-sm hover:bg-[#B71C1C] disabled:opacity-50"
                >
                  {saveMutation.isPending ? 'Saving...' : 'Save Venue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Venue Photos Google Drive Gallery Modal (Custom Aspect Ratios Supported) */}
      {galleryVenue && (() => {
        const allForVenue = venuePhotos.filter((p) => p.venue_id === galleryVenue.id);
        const activeList = allForVenue.filter((p) => !p.deleted_at);
        const trashedList = allForVenue.filter((p) => Boolean(p.deleted_at));
        const shownList = showPhotoTrash ? trashedList : activeList;

        return (
          <div className="fixed inset-0 bg-black/55 z-50 flex items-center justify-center p-4">
            <div className="bg-white border border-[#E5E7EB] rounded-sm max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E7EB] bg-[#F8F8F8]">
                <div>
                  <h2 className="text-sm font-bold text-[#222222]">
                    {galleryVenue.name} — Google Drive Photos
                  </h2>
                  <p className="text-[11px] text-[#6B7280]">
                    Stored privately in Google Drive → Venues / {galleryVenue.name} (original aspect ratios preserved)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setShowPhotoTrash(!showPhotoTrash)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-xs border ${
                        showPhotoTrash
                          ? 'bg-[#222222] text-white border-[#222222]'
                          : 'bg-white text-[#4B5563] border-[#E5E7EB]'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Trash ({trashedList.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setGalleryVenue(null)}
                    disabled={galleryUploading}
                    className="p-1 text-gray-400 hover:text-black disabled:opacity-40"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-4 overflow-y-auto space-y-4 flex-1">
                {galleryError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 text-[#C62828] text-xs rounded-sm flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{galleryError}</span>
                  </div>
                )}

                {galleryUploading ? (
                  <CircularUploadProgress
                    progress={galleryUploadProgress}
                    label={galleryUploadStatus || 'Uploading photos to Google Drive...'}
                    onConfirmCancel={() => galleryUploadAbortRef.current?.abort()}
                  />
                ) : galleryUploadStatus ? (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-sm flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>{galleryUploadStatus}</span>
                    </div>
                    <button type="button" onClick={() => setGalleryUploadStatus(null)}>
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : null}

                {!showPhotoTrash && (
                  <label className="flex items-center justify-center gap-2 border-2 border-dashed border-[#D1D5DB] hover:border-[#C62828] rounded-sm p-3 cursor-pointer bg-[#F9FAFB] text-xs font-medium text-[#222222]">
                    <Upload className="w-4 h-4 text-[#C62828]" />
                    <span>
                      {galleryUploading
                        ? 'Uploading to Google Drive...'
                        : 'Upload Multiple Photos (JPG, PNG, WebP · Max 2.5 MB each)'}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      disabled={galleryUploading}
                      onChange={handleGalleryMultiUpload}
                      className="hidden"
                    />
                  </label>
                )}

                {shownList.length === 0 ? (
                  <div className="py-12 text-center border border-[#E5E7EB] rounded-sm bg-[#F9FAFB] text-xs text-[#6B7280]">
                    {showPhotoTrash
                      ? 'Trash is empty.'
                      : 'No Google Drive photos uploaded for this venue yet.'}
                  </div>
                ) : (
                  <div className="columns-1 sm:columns-2 md:columns-3 gap-3 space-y-3">
                    {shownList.map((photo) => (
                      <div
                        key={photo.id}
                        className="break-inside-avoid border border-[#E5E7EB] rounded-sm overflow-hidden bg-white shadow-2xs"
                      >
                        <div
                          onClick={() => setLightboxPhoto(photo)}
                          className="bg-black/5 cursor-pointer"
                          title="Click to inspect full resolution"
                        >
                          <SecureDriveImage
                            kind="VENUE_PHOTO"
                            recordId={photo.id}
                            alt={photo.original_name || photo.file_name}
                            className="w-full h-auto object-contain block"
                          />
                        </div>
                        <div className="p-2 flex items-center justify-between gap-2 text-[10px] text-[#6B7280] border-t border-[#E5E7EB]">
                          <span className="truncate">
                            {photo.width && photo.height ? `${photo.width}×${photo.height} · ` : ''}
                            {photo.original_name || photo.file_name}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                const url = await getSignedDriveUrl('VENUE_PHOTO', photo.id, true);
                                window.open(url, '_blank', 'noopener,noreferrer');
                              }}
                              className="p-1 hover:text-[#222222]"
                              title="Download photo"
                            >
                              <Download className="w-3 h-3" />
                            </button>
                            {isAdmin && !showPhotoTrash && (
                              <button
                                type="button"
                                onClick={() => handleSoftDeletePhoto(photo)}
                                className="p-1 hover:text-[#C62828]"
                                title="Move photo to Trash"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                            {isAdmin && showPhotoTrash && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleRestorePhoto(photo)}
                                  className="p-1 text-emerald-700 hover:underline"
                                  title="Restore photo"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePhotoForever(photo)}
                                  className="p-1 text-[#C62828] hover:underline"
                                  title="Delete Forever"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Fullscreen Lightbox for Drive Photo (Preserves Custom Aspect Ratio) */}
      {lightboxPhoto && (
        <div
          onClick={() => setLightboxPhoto(null)}
          className="fixed inset-0 bg-black/85 z-[60] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-5xl max-h-[92vh] bg-white rounded-sm overflow-hidden shadow-2xl flex flex-col"
          >
            <div className="flex items-center justify-between px-4 py-2 bg-[#1F2937] text-white text-xs">
              <span className="font-semibold truncate">
                {lightboxPhoto.original_name || lightboxPhoto.file_name}
              </span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="p-1 text-gray-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center p-2 max-h-[82vh] overflow-auto">
              <SecureDriveImage
                kind="VENUE_PHOTO"
                recordId={lightboxPhoto.id}
                alt={lightboxPhoto.original_name || lightboxPhoto.file_name}
                className="max-w-full max-h-[78vh] w-auto h-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Image Modal (Preserves Original Uploaded Aspect Ratio Dynamically) */}
      {lightboxVenue && lightboxVenue.photo_url && (
        <div
          onClick={() => setLightboxVenue(null)}
          className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-3 sm:p-6 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-5xl max-h-[92vh] w-auto h-auto flex flex-col bg-white rounded-sm overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-150"
          >
            {/* Lightbox Header Bar */}
            <div className="flex items-center justify-between px-4 py-2.5 bg-[#1F2937] text-white">
              <div>
                <h3 className="font-bold text-sm">{lightboxVenue.name}</h3>
                <span className="text-[11px] text-gray-300">
                  {lightboxVenue.area ? `${lightboxVenue.area}, ` : ''}{lightboxVenue.city} · {lightboxVenue.capacity} Pax
                </span>
              </div>
              <button
                onClick={() => setLightboxVenue(null)}
                className="p-1 rounded-sm text-gray-400 hover:text-white hover:bg-gray-700 transition-colors"
                title="Close viewer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Dynamic Proportional Image Container - NO FIXED ASPECT RATIO */}
            <div className="flex-1 flex items-center justify-center p-2 bg-black/95 max-h-[80vh] overflow-hidden">
              <img
                src={lightboxVenue.photo_url}
                alt={lightboxVenue.name}
                className="max-w-full max-h-[75vh] w-auto h-auto object-contain rounded-xs select-none"
              />
            </div>

            {/* Lightbox Footer Bar with Click-to-Call */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between px-4 py-2.5 bg-[#F9FAFB] border-t border-gray-200 text-xs gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-gray-500">Contacts:</span>
                {getContactList(lightboxVenue.contacts, lightboxVenue.contact_person, lightboxVenue.mobile_number).map((c, idx) => (
                  <a
                    key={idx}
                    href={`tel:${c.phone}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#C62828] text-white rounded-sm font-semibold text-xs hover:bg-[#B71C1C] transition-colors"
                  >
                    <Phone className="w-3 h-3" />
                    <span>{c.name}: {c.phone}</span>
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
