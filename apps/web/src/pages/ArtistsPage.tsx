import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, logUserActivity, isLiveSupabase, localStore } from '../lib/supabase';
import {
  Artist,
  Category,
  ArtistSchema,
  ContactEntry,
  getContactList,
  isMissingColumnError,
  normalizeCategory,
  normalizeCity,
  mergeCityNames,
  formatCurrencyINR
} from '@buttercup/shared';
import { formatFriendlyError } from '../lib/security';
import { saveCityName, useSavedCities } from '../lib/cities';
import { CityAutocompleteInput } from '../components/CityAutocompleteInput';
import { Search, Plus, Trash2, Edit2, AlertCircle, Filter, X } from 'lucide-react';

export const ArtistsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedCity, setSelectedCity] = useState<string>('ALL');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingArtist, setEditingArtist] = useState<Artist | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Form State
  const [formCategory, setFormCategory] = useState('');
  const [formName, setFormName] = useState('');
  const [contacts, setContacts] = useState<ContactEntry[]>([{ name: '', phone: '' }]);
  const [formCost, setFormCost] = useState('');
  const [formArea, setFormArea] = useState('');
  const [formCity, setFormCity] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Suggestions for Category Input
  const [showCategorySuggestions, setShowCategorySuggestions] = useState(false);

  // Fetch Categories
  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getCategories();
      const { data, error } = await supabase
        .from('categories')
        .select('*')
        .order('name', { ascending: true });
      if (error) throw error;
      return (data || []) as Category[];
    }
  });

  // Fetch Artists
  const { data: artists = [], isLoading } = useQuery({
    queryKey: ['artists'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getArtists();
      const { data, error } = await supabase
        .from('artists')
        .select('*')
        .order('name', { ascending: true });
      if (error) throw error;
      return (data || []) as Artist[];
    }
  });

  const { data: savedCities = [] } = useSavedCities();

  // Unique normalized cities list for filtering and suggestions
  const cities = mergeCityNames(savedCities, artists.map((a) => a.city));

  // Filtered categories suggestions
  const normalizedInput = normalizeCategory(formCategory);
  const suggestedCategories = categories.filter((c) =>
    c.name.includes(normalizedInput)
  );

  const openAddModal = () => {
    setEditingArtist(null);
    setFormCategory('');
    setFormName('');
    setContacts([{ name: 'Primary', phone: '' }]);
    setFormCost('');
    setFormArea('');
    setFormCity('');
    setFormDate(new Date().toISOString().split('T')[0]);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (artist: Artist) => {
    setEditingArtist(artist);
    setFormCategory(artist.category);
    setFormName(artist.name);
    const existingContacts = getContactList(artist.contacts, 'Primary', artist.phone);
    setContacts(existingContacts.length > 0 ? existingContacts : [{ name: 'Primary', phone: '' }]);
    setFormCost(artist.cost.toString());
    setFormArea(artist.area || '');
    setFormCity(normalizeCity(artist.city || ''));
    setFormDate(artist.enquiry_date || artist.booking_date || new Date().toISOString().split('T')[0]);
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
      const cleanCategory = normalizeCategory(formCategory);
      const cleanedContacts = contacts
        .map((c) => ({ name: c.name.trim() || 'Primary', phone: c.phone.trim() }))
        .filter((c) => c.phone.length > 0);

      // Validate inputs with Zod
      const validated = ArtistSchema.parse({
        category: cleanCategory,
        name: formName,
        phone: cleanedContacts[0]?.phone || '',
        contacts: cleanedContacts,
        cost: Number(formCost),
        area: formArea || '',
        city: formCity,
        enquiry_date: formDate || null
      });

      if (!isLiveSupabase) {
        localStore.saveCategory({ id: 'c_' + Date.now(), name: cleanCategory, created_at: new Date().toISOString() });
        await saveCityName(validated.city);
        localStore.saveArtist({
          id: editingArtist?.id,
          name: validated.name,
          phone: validated.phone,
          contacts: validated.contacts,
          category: validated.category,
          cost: validated.cost,
          area: validated.area,
          city: validated.city,
          enquiry_date: validated.enquiry_date
        });
        return;
      }

      // Ensure category and city are saved
      const categoryExists = categories.some((c) => c.name === cleanCategory);
      if (!categoryExists) {
        const { error: catErr } = await supabase.from('categories').insert([{ name: cleanCategory }]);
        if (catErr && !catErr.message.includes('duplicate')) {
          console.warn('Note on category insertion:', catErr.message);
        }
      }
      await saveCityName(validated.city);

      const payload = {
        name: validated.name,
        phone: validated.phone,
        contacts: validated.contacts,
        category: validated.category,
        cost: validated.cost,
        area: validated.area,
        city: validated.city,
        enquiry_date: validated.enquiry_date
      };

      const writeLegacyArtist = async (isUpdate: boolean) => {
        const { enquiry_date, ...rest } = payload;
        const withLegacyCol = { ...rest, booking_date: enquiry_date };
        const attempt = isUpdate
          ? await supabase.from('artists').update(withLegacyCol).eq('id', editingArtist!.id).select('id').single()
          : await supabase.from('artists').insert([withLegacyCol]).select('id').single();
        if (!attempt.error) return attempt.data;
        if (isMissingColumnError(attempt.error)) {
          if (validated.contacts.length > 1) {
            throw new Error('Please run supabase/upgrade_v3_area_city_contacts.sql in Supabase SQL Editor to save multiple contact numbers.');
          }
          const { contacts: _omitContacts, area: _omitArea, ...minimalPayload } = withLegacyCol;
          const retry = isUpdate
            ? await supabase.from('artists').update(minimalPayload).eq('id', editingArtist!.id).select('id').single()
            : await supabase.from('artists').insert([minimalPayload]).select('id').single();
          if (retry.error) throw retry.error;
          return retry.data;
        }
        throw attempt.error;
      };

      if (editingArtist) {
        const { error } = await supabase
          .from('artists')
          .update(payload)
          .eq('id', editingArtist.id);
        if (error) {
          if (isMissingColumnError(error)) {
            await writeLegacyArtist(true);
          } else {
            throw error;
          }
        }
        await logUserActivity('UPDATE', 'ARTISTS', editingArtist.id, { name: validated.name });
      } else {
        const { data, error } = await supabase
          .from('artists')
          .insert([payload])
          .select('id')
          .single();
        if (error) {
          if (isMissingColumnError(error)) {
            const saved = await writeLegacyArtist(false);
            await logUserActivity('CREATE', 'ARTISTS', saved.id, { name: validated.name });
            return;
          }
          throw error;
        }
        await logUserActivity('CREATE', 'ARTISTS', data.id, { name: validated.name });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['artists'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      queryClient.invalidateQueries({ queryKey: ['cities'] });
      setIsModalOpen(false);
    },
    onError: (err: any) => {
      setFormError(formatFriendlyError(err, 'Error saving artist record'));
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isLiveSupabase) {
        localStore.deleteArtist(id);
        return;
      }
      const { error } = await supabase.from('artists').delete().eq('id', id);
      if (error) throw error;
      await logUserActivity('DELETE', 'ARTISTS', id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['artists'] });
      setDeleteConfirmId(null);
    }
  });

  // Filter and search artists
  const filteredArtists = artists.filter((artist) => {
    const artistContacts = getContactList(artist.contacts, 'Primary', artist.phone);
    const matchesSearch =
      artist.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      artist.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
      artistContacts.some((c) => c.name.toLowerCase().includes(searchTerm.toLowerCase()) || c.phone.includes(searchTerm));
    const matchesCategory = selectedCategory === 'ALL' || artist.category === selectedCategory;
    const matchesCity = selectedCity === 'ALL' || normalizeCity(artist.city || '') === selectedCity;

    return matchesSearch && matchesCategory && matchesCity;
  });

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <h1 className="text-xl font-bold text-[#222222]">Artist Management</h1>
          <p className="text-xs text-[#6B7280]">Directory of verified talent, categories, and rates</p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Add Artist</span>
        </button>
      </div>

      {/* Search and Filters Bar */}
      <div className="bg-white p-3 border border-[#E5E7EB] rounded-sm flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
          <input
            type="text"
            placeholder="Search by name, phone, or category..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
          />
        </div>

        <div className="flex gap-2">
          {/* Category Filter */}
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-2.5 py-1.5 border border-[#E5E7EB] text-xs rounded-sm text-[#222222] focus:outline-none focus:border-[#C62828]"
          >
            <option value="ALL">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>

          {/* City Filter */}
          <select
            value={selectedCity}
            onChange={(e) => setSelectedCity(e.target.value)}
            className="px-2.5 py-1.5 border border-[#E5E7EB] text-xs rounded-sm text-[#222222] focus:outline-none focus:border-[#C62828]"
          >
            <option value="ALL">All Cities</option>
            {cities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Artists Table */}
      <div className="bg-white border border-[#E5E7EB] rounded-sm overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E5E7EB] bg-[#F8F8F8] text-[#6B7280]">
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Artist Name</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Category</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Enquiry Date</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Phone</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Area / City</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Standard Rate</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB]">
            {filteredArtists.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-[#6B7280]">
                  {isLoading ? 'Loading artist directory...' : 'No artists match the selected criteria'}
                </td>
              </tr>
            ) : (
              filteredArtists.map((artist) => (
                <tr key={artist.id} className="hover:bg-[#FDF2F2]/40 transition-colors">
                  <td className="py-2 px-3 font-medium text-[#222222]">{artist.name}</td>
                  <td className="py-2 px-3">
                    <span className="px-2 py-0.5 rounded-xs bg-[#FEF2F2] text-[#C62828] font-semibold text-[11px]">
                      {artist.category}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-[#4B5563]">{artist.enquiry_date || artist.booking_date || '—'}</td>
                  <td className="py-2 px-3">
                    <div className="space-y-0.5">
                      {getContactList(artist.contacts, 'Primary', artist.phone).map((c, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <span className="text-[10px] text-[#6B7280] font-medium">{c.name}:</span>
                          <a
                            href={`tel:${c.phone}`}
                            className="text-[#C62828] hover:underline font-medium inline-flex items-center gap-1"
                            title={`Click to call ${c.name}`}
                          >
                            <span>{c.phone}</span>
                          </a>
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className="py-2 px-3 text-[#4B5563]">
                    {artist.area ? `${artist.area}, ` : ''}{artist.city || '—'}
                  </td>
                  <td className="py-2 px-3 text-right font-medium text-[#222222]">
                    {formatCurrencyINR(artist.cost)}
                  </td>
                  <td className="py-2 px-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => openEditModal(artist)}
                        className="p-1 text-[#6B7280] hover:text-[#222222] rounded-xs"
                        title="Edit Artist"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setDeleteConfirmId(artist.id)}
                        className="p-1 text-[#6B7280] hover:text-[#C62828] rounded-xs"
                        title="Delete Artist"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white p-5 border border-[#E5E7EB] rounded-sm max-w-sm w-full space-y-3">
            <h3 className="text-sm font-bold text-[#222222]">Confirm Artist Deletion</h3>
            <p className="text-xs text-[#6B7280]">
              Are you sure you want to permanently delete this artist from the catalog? This action cannot be undone.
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

      {/* Add / Edit Artist Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-sm max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h2 className="text-sm font-bold text-[#222222]">
                {editingArtist ? 'Edit Artist' : 'Register New Artist'}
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
              className="space-y-3 max-h-[75vh] overflow-y-auto pr-1"
            >
              {/* 1. Category FIRST */}
              <div className="relative">
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  1. Category * (Alphabets only, auto-converted to uppercase)
                </label>
                <input
                  type="text"
                  required
                  value={formCategory}
                  onFocus={() => setShowCategorySuggestions(true)}
                  onChange={(e) => {
                    const clean = normalizeCategory(e.target.value);
                    setFormCategory(clean);
                    setShowCategorySuggestions(true);
                  }}
                  placeholder="e.g. SINGER, DJ, ANCHOR"
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm font-mono uppercase focus:outline-none focus:border-[#C62828]"
                />

                {showCategorySuggestions && suggestedCategories.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 bg-white border border-[#E5E7EB] rounded-sm shadow-sm max-h-36 overflow-y-auto">
                    {suggestedCategories.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setFormCategory(c.name);
                          setShowCategorySuggestions(false);
                        }}
                        className="w-full text-left px-3 py-1.5 text-xs text-[#222222] hover:bg-[#FEF2F2] hover:text-[#C62828] border-b border-gray-50 last:border-none flex justify-between"
                      >
                        <span>{c.name}</span>
                        <span className="text-[10px] text-gray-400">Existing</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. Artist Name SECOND */}
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  2. Artist Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Aarav Sharma"
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
              </div>

              {/* 3. Multiple Contact Numbers with Labels */}
              <div className="space-y-2 bg-[#F8FAFC] p-2.5 border border-[#E5E7EB] rounded-sm">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-[#222222]">
                    Contact Numbers *
                  </label>
                  <button
                    type="button"
                    onClick={addContactRow}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C62828] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Number</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {contacts.map((c, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-5">
                        <input
                          type="text"
                          required
                          value={c.name}
                          onChange={(e) => handleContactChange(idx, 'name', e.target.value)}
                          placeholder="Label (e.g. Primary, Office)"
                          className="w-full px-2.5 py-1.5 bg-white border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                        />
                      </div>
                      <div className={contacts.length > 1 ? 'col-span-6' : 'col-span-7'}>
                        <input
                          type="tel"
                          required
                          value={c.phone}
                          onChange={(e) => handleContactChange(idx, 'phone', e.target.value)}
                          placeholder="9876543210"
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

              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Enquiry Date *
                </label>
                <input
                  type="date"
                  required
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Standard Cost (₹) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={formCost}
                    onChange={(e) => setFormCost(e.target.value)}
                    placeholder="15000"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Area (Optional)
                  </label>
                  <input
                    type="text"
                    value={formArea}
                    onChange={(e) => setFormArea(e.target.value)}
                    placeholder="e.g. RS Puram"
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                  />
                </div>
              </div>

              <CityAutocompleteInput
                value={formCity}
                onChange={setFormCity}
                cities={cities}
                label="City * (Mandatory - Auto-uppercase & auto-saved)"
                placeholder="e.g. MUMBAI"
                required
              />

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
                  {saveMutation.isPending ? 'Saving...' : 'Save Artist'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
