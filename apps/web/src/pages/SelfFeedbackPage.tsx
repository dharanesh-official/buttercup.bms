import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, logUserActivity, isLiveSupabase, localStore } from '../lib/supabase';
import { SelfFeedback, SelfFeedbackSchema } from '@buttercup/shared';
import { formatFriendlyError } from '../lib/security';
import { Plus, Trash2, Edit2, Search, X, MessageSquare, AlertCircle } from 'lucide-react';

export const SelfFeedbackPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingFeedback, setEditingFeedback] = useState<SelfFeedback | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Business Ideas');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const { data: notes = [], isLoading } = useQuery({
    queryKey: ['self-feedback'],
    queryFn: async () => {
      if (!isLiveSupabase) return localStore.getFeedback();
      const { data, error } = await supabase
        .from('self_feedback')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as SelfFeedback[];
    }
  });

  const openAddModal = () => {
    setEditingFeedback(null);
    setTitle('');
    setCategory('Business Ideas');
    setDescription('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (note: SelfFeedback) => {
    setEditingFeedback(note);
    setTitle(note.title);
    setCategory(note.category);
    setDescription(note.description);
    setFormError(null);
    setIsModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const validated = SelfFeedbackSchema.parse({
        title,
        category,
        description
      });

      if (!isLiveSupabase) {
        localStore.saveFeedback({
          id: editingFeedback?.id,
          ...validated
        });
        return;
      }

      if (editingFeedback) {
        const { error } = await supabase
          .from('self_feedback')
          .update(validated)
          .eq('id', editingFeedback.id);
        if (error) throw error;
        await logUserActivity('UPDATE', 'SELF_FEEDBACK', editingFeedback.id, { title: validated.title });
      } else {
        const { data, error } = await supabase
          .from('self_feedback')
          .insert([validated])
          .select('id')
          .single();
        if (error) throw error;
        await logUserActivity('CREATE', 'SELF_FEEDBACK', data.id, { title: validated.title });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['self-feedback'] });
      setIsModalOpen(false);
    },
    onError: (err: any) => {
      setFormError(formatFriendlyError(err, 'Error saving feedback note'));
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isLiveSupabase) {
        localStore.deleteFeedback(id);
        return;
      }
      const { error } = await supabase.from('self_feedback').delete().eq('id', id);
      if (error) throw error;
      await logUserActivity('DELETE', 'SELF_FEEDBACK', id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['self-feedback'] });
    }
  });

  const filteredNotes = notes.filter((n) => {
    const matchesSearch =
      n.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      n.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCat = categoryFilter === 'ALL' || n.category === categoryFilter;
    return matchesSearch && matchesCat;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <h1 className="text-xl font-bold text-[#222222]">Self Feedback & Notes</h1>
          <p className="text-xs text-[#6B7280]">
            Personal repository for business ideas, artist negotiation tactics, and client learnings
          </p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>New Note</span>
        </button>
      </div>

      <div className="bg-white p-3 border border-[#E5E7EB] rounded-sm flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
          <input
            type="text"
            placeholder="Search feedback notes..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-2.5 py-1.5 border border-[#E5E7EB] text-xs rounded-sm text-[#222222]"
        >
          <option value="ALL">All Categories</option>
          <option value="Business Ideas">Business Ideas</option>
          <option value="Artist Negotiation">Artist Negotiation</option>
          <option value="Customer Feedback">Customer Feedback</option>
          <option value="Future Improvements">Future Improvements</option>
          <option value="Personal Notes">Personal Notes</option>
        </select>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {filteredNotes.length === 0 ? (
          <div className="col-span-full py-12 text-center text-xs text-[#6B7280] bg-white border border-[#E5E7EB] rounded-sm">
            {isLoading ? 'Loading notes...' : 'No feedback records found'}
          </div>
        ) : (
          filteredNotes.map((note) => (
            <div key={note.id} className="bg-white p-4 border border-[#E5E7EB] rounded-sm flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-start gap-2 mb-2">
                  <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-xs bg-[#FEF2F2] text-[#C62828]">
                    {note.category}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => openEditModal(note)}
                      className="p-1 text-gray-400 hover:text-black"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => deleteMutation.mutate(note.id)}
                      className="p-1 text-gray-400 hover:text-[#C62828]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <h3 className="font-semibold text-xs text-[#222222] mb-1.5">{note.title}</h3>
                <p className="text-xs text-[#4B5563] leading-relaxed line-clamp-4">
                  {note.description}
                </p>
              </div>
              <div className="text-[10px] text-gray-400 pt-3 border-t border-gray-100 mt-3">
                {new Date(note.created_at).toLocaleDateString()}
              </div>
            </div>
          ))
        )}
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-sm max-w-md w-full p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h2 className="text-sm font-bold text-[#222222]">
                {editingFeedback ? 'Edit Feedback Note' : 'Create Feedback Note'}
              </h2>
              <button onClick={() => setIsModalOpen(false)}>
                <X className="w-4 h-4 text-gray-400" />
              </button>
            </div>

            {formError && (
              <div className="p-2 bg-red-50 text-[#C62828] text-xs rounded-sm">{formError}</div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block font-medium mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">Category *</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                >
                  <option value="Business Ideas">Business Ideas</option>
                  <option value="Artist Negotiation">Artist Negotiation</option>
                  <option value="Customer Feedback">Customer Feedback</option>
                  <option value="Future Improvements">Future Improvements</option>
                  <option value="Personal Notes">Personal Notes</option>
                </select>
              </div>

              <div>
                <label className="block font-medium mb-1">Description *</label>
                <textarea
                  rows={4}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-sm"
                />
              </div>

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
                  disabled={saveMutation.isPending}
                  className="px-3 py-1.5 bg-[#C62828] text-white rounded-sm font-medium"
                >
                  {saveMutation.isPending ? 'Saving...' : 'Save Note'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
