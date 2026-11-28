import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, logUserActivity, isLiveSupabase, localStore } from '../lib/supabase';
import {
  Venue,
  VenueSchema,
  normalizeCity,
  formatCurrencyINR
} from '@buttercup/shared';
import { formatFriendlyError } from '../lib/security';
import {
  Search,
  Plus,
  Trash2,
  Edit2,
  AlertCircle,
  Building2,
  Phone,
  User,
  Users2,
  MapPin,
  Image as ImageIcon,
  X
} from 'lucide-react';

export const VenuesPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCity, setSelectedCity] = useState<string>('ALL');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingVenue, setEditingVenue] = useState<Venue | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [lightboxVenue, setLightboxVenue] = useState<Venue | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [capacity, setCapacity] = useState('');
  const [cost, setCost] = useState('');
  const [area, setArea] = useState('');
  const [city, setCity] = useState('');
  const [showCitySuggestions, setShowCitySuggestions] = useState(false);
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

  // Cities for filter
  const cities = Array.from(new Set(venues.map((v) => v.city).filter(Boolean))) as string[];

  // Filtered city suggestions matching input
  const normalizedCityInput = normalizeCity(city);
  const suggestedCities = cities.filter((c) =>
    c.includes(normalizedCityInput)
  );

  const openAddModal = () => {
    setEditingVenue(null);
    setName('');
    setContactPerson('');
    setMobileNumber('');
    setCapacity('');
    setCost('');
    setArea('');
    setCity('');
    setShowCitySuggestions(false);
    setDescription('');
    setPhotoUrl('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (venue: Venue) => {
    setEditingVenue(venue);
    setName(venue.name);
    setContactPerson(venue.contact_person);
    setMobileNumber(venue.mobile_number);
    setCapacity(venue.capacity.toString());
    setCost(venue.cost.toString());
    setArea(venue.area);
    setCity(venue.city);
    setShowCitySuggestions(false);
    setDescription(venue.description || '');
    setPhotoUrl(venue.photo_url || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const validated = VenueSchema.parse({
        name,
        contact_person: contactPerson,
        mobile_number: mobileNumber,
        capacity: Number(capacity),
        cost: Number(cost),
        area,
        city,
        description: description || null,
        photo_url: photoUrl || null
      });

      if (!isLiveSupabase) {
        localStore.saveVenue({
          id: editingVenue?.id,
          ...validated
        });
        return;
      }

      if (editingVenue) {
        const { error } = await supabase
          .from('venues')
          .update(validated)
          .eq('id', editingVenue.id);
        if (error) throw error;
        await logUserActivity('UPDATE', 'VENUES', editingVenue.id, { name: validated.name });
      } else {
        const { data, error } = await supabase
          .from('venues')
          .insert([validated])
          .select('id')
          .single();
        if (error) throw error;
        await logUserActivity('CREATE', 'VENUES', data.id, { name: validated.name });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['venues-list'] });
      setIsModalOpen(false);
    },
    onError: (err: any) => {
      setFormError(formatFriendlyError(err, 'Error saving venue'));
    }
  });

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

  // Filter and search venues by name, area, or city
  const filteredVenues = venues.filter((v) => {
    const term = searchTerm.toLowerCase();
    const matchesSearch =
      v.name.toLowerCase().includes(term) ||
      v.area.toLowerCase().includes(term) ||
      v.city.toLowerCase().includes(term) ||
      v.contact_person.toLowerCase().includes(term) ||
      v.mobile_number.includes(searchTerm);
    const matchesCity = selectedCity === 'ALL' || v.city === selectedCity;
    return matchesSearch && matchesCity;
  });

  // Image Upload Handler (convert to base64 Data URL for persistent storage)
  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        setFormError('Image size exceeds 2MB limit. Please choose a smaller photo.');
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoUrl(reader.result as string);
      };
      reader.readAsDataURL(file);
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
          {filteredVenues.map((venue) => (
            <div
              key={venue.id}
              className="bg-white border border-[#E5E7EB] rounded-sm overflow-hidden flex flex-col justify-between hover:shadow-xs transition-shadow"
            >
              <div>
                {/* Optional Photo or Fallback Graphic */}
                {venue.photo_url ? (
                  <div
                    onClick={() => setLightboxVenue(venue)}
                    className="h-44 w-full overflow-hidden bg-gray-100 relative cursor-pointer group"
                    title="Click to view full photo"
                  >
                    <img
                      src={venue.photo_url}
                      alt={venue.name}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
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
                  <div className="h-20 bg-[#F8F8F8] border-b border-[#E5E7EB] flex items-center justify-between px-4">
                    <Building2 className="w-8 h-8 text-gray-400" />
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
                    <span className="font-medium text-[#222222]">{venue.area}</span>, <span>{venue.city}</span>
                  </div>

                  <div className="pt-2 border-t border-gray-100 grid grid-cols-2 gap-2 text-[11px] text-[#6B7280]">
                    <div className="flex items-center gap-1">
                      <User className="w-3 h-3 text-gray-400 shrink-0" />
                      <span className="truncate" title={venue.contact_person}>
                        {venue.contact_person}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Phone className="w-3 h-3 text-[#C62828] shrink-0" />
                      <a
                        href={`tel:${venue.mobile_number}`}
                        className="font-medium text-[#C62828] hover:underline focus:outline-none flex items-center gap-0.5"
                        title="Click to call"
                      >
                        <span>{venue.mobile_number}</span>
                      </a>
                    </div>
                  </div>

                  {venue.description && (
                    <p className="text-[11px] text-[#6B7280] line-clamp-2 pt-1 border-t border-gray-50">
                      {venue.description}
                    </p>
                  )}
                </div>
              </div>

              {/* Card Footer Actions */}
              <div className="p-2.5 bg-[#F8F8F8] border-t border-[#E5E7EB] flex items-center justify-end gap-1">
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
          ))}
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
              <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-black">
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

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Incharge / Contact Person *
                  </label>
                  <input
                    type="text"
                    required
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="e.g. M. Senthil Kumar"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder="e.g. 9842712345"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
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
                    Area / Landmark *
                  </label>
                  <input
                    type="text"
                    required
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="e.g. Palayapalayam"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
                </div>
                <div className="relative">
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    City * (Alphabets only, auto-converted to uppercase)
                  </label>
                  <input
                    type="text"
                    required
                    value={city}
                    onFocus={() => setShowCitySuggestions(true)}
                    onChange={(e) => {
                      const clean = normalizeCity(e.target.value);
                      setCity(clean);
                      setShowCitySuggestions(true);
                    }}
                    placeholder="e.g. ERODE"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs font-mono uppercase rounded-sm focus:outline-none focus:border-[#C62828]"
                  />

                  {showCitySuggestions && suggestedCities.length > 0 && (
                    <div className="absolute z-10 w-full mt-1 bg-white border border-[#E5E7EB] rounded-sm shadow-md max-h-36 overflow-y-auto">
                      {suggestedCities.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            setCity(c);
                            setShowCitySuggestions(false);
                          }}
                          className="w-full text-left px-3 py-1.5 text-xs text-[#222222] hover:bg-[#FEF2F2] hover:text-[#C62828] border-b border-gray-50 last:border-none flex justify-between items-center"
                        >
                          <span>{c}</span>
                          <span className="text-[10px] text-gray-400">Existing</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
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

              {/* Photo Upload / URL */}
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Venue Photo (Optional)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="text-xs text-gray-500 file:mr-2 file:py-1 file:px-2.5 file:rounded-sm file:border-0 file:text-xs file:font-medium file:bg-[#FEF2F2] file:text-[#C62828] hover:file:bg-red-100"
                  />
                  {photoUrl && (
                    <button
                      type="button"
                      onClick={() => setPhotoUrl('')}
                      className="text-xs text-gray-400 hover:text-red-600"
                    >
                      Remove
                    </button>
                  )}
                </div>
                {photoUrl && (
                  <div className="mt-2 h-20 w-32 rounded-xs overflow-hidden border border-gray-200">
                    <img src={photoUrl} alt="Preview" className="w-full h-full object-cover" />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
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
                  {lightboxVenue.area}, {lightboxVenue.city} · {lightboxVenue.capacity} Pax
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
              <div className="flex items-center gap-3">
                <span className="text-gray-500">Contact Person:</span>
                <span className="font-bold text-[#222222]">{lightboxVenue.contact_person}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-gray-500">Call Incharge:</span>
                <a
                  href={`tel:${lightboxVenue.mobile_number}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#C62828] text-white rounded-sm font-semibold text-xs hover:bg-[#B71C1C] transition-colors"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{lightboxVenue.mobile_number}</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
