import React, { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, isLiveSupabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import {
  InvoiceRecord,
  DRIVE_MAX_INVOICE_BYTES,
  getInvoiceYearFromDate,
  getInvoiceYearFolderName,
  isMissingColumnError
} from '@buttercup/shared';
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
import {
  Receipt,
  Plus,
  Search,
  FolderOpen,
  Download,
  Eye,
  Edit2,
  Trash2,
  RotateCcw,
  X,
  AlertCircle,
  CheckCircle2,
  Upload,
  FileText,
  ShieldAlert,
  Calendar
} from 'lucide-react';

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const InvoicesPage: React.FC = () => {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [viewTrash, setViewTrash] = useState(false);

  // Upload / Edit Modal
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<InvoiceRecord | null>(null);
  const [title, setTitle] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  useUploadBeforeUnload(isSubmitting && !editingInvoice);

  // Preview Modal
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(null);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [deleteForeverTarget, setDeleteForeverTarget] = useState<InvoiceRecord | null>(null);

  const { data: invoices = [], isLoading, error: queryError } = useQuery({
    queryKey: ['invoices-list'],
    enabled: isAdmin,
    queryFn: async () => {
      if (!isLiveSupabase) return [] as InvoiceRecord[];
      const { data, error } = await supabase
        .from('invoices')
        .select('*')
        .order('invoice_date', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) {
        if (isMissingColumnError(error) || error.code === '42P01') {
          throw new Error('Please run supabase/upgrade_v8_drive_venues_invoices.sql in Supabase SQL Editor first.');
        }
        throw error;
      }
      return (data || []) as InvoiceRecord[];
    }
  });

  const currentYear = new Date().getFullYear();

  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear]);
    invoices.forEach((inv) => {
      if (inv.invoice_year) years.add(inv.invoice_year);
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [invoices, currentYear]);

  const activeInvoices = useMemo(
    () => invoices.filter((i) => !i.deleted_at),
    [invoices]
  );
  const trashedInvoices = useMemo(
    () => invoices.filter((i) => Boolean(i.deleted_at)),
    [invoices]
  );

  const visibleInvoices = useMemo(() => {
    const pool = viewTrash ? trashedInvoices : activeInvoices;
    const q = searchTerm.toLowerCase();
    return pool.filter((inv) => {
      if (selectedYear !== 'ALL' && String(inv.invoice_year) !== selectedYear) {
        return false;
      }
      if (!q) return true;
      return (
        inv.title.toLowerCase().includes(q) ||
        inv.file_name.toLowerCase().includes(q) ||
        (inv.original_name || '').toLowerCase().includes(q) ||
        (inv.notes || '').toLowerCase().includes(q)
      );
    });
  }, [viewTrash, activeInvoices, trashedInvoices, searchTerm, selectedYear]);

  if (!isAdmin) {
    return (
      <div className="bg-white border border-red-200 rounded-sm p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 mx-auto text-[#C62828]" />
        <h2 className="text-sm font-bold text-[#222222]">Access Restricted</h2>
        <p className="text-xs text-[#6B7280]">
          Only Admin and Super Admin accounts are authorized to view, upload, edit, or delete invoices.
        </p>
      </div>
    );
  }

  const openUploadModal = () => {
    setEditingInvoice(null);
    setTitle('');
    setInvoiceDate(new Date().toISOString().split('T')[0]);
    setNotes('');
    setSelectedFile(null);
    setUploadProgress(0);
    setFormError(null);
    setIsUploadModalOpen(true);
  };

  const openEditModal = (inv: InvoiceRecord) => {
    setEditingInvoice(inv);
    setTitle(inv.title);
    setInvoiceDate(inv.invoice_date);
    setNotes(inv.notes || '');
    setSelectedFile(null);
    setUploadProgress(0);
    setFormError(null);
    setIsUploadModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim()) {
      setFormError('Invoice name / title is required.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingInvoice) {
        await manageDriveRecord({
          action: 'update-invoice',
          kind: 'INVOICE',
          id: editingInvoice.id,
          title: title.trim(),
          invoice_date: invoiceDate,
          notes: notes.trim() || null
        });
        setActionMessage('Invoice updated successfully.');
      } else {
        if (!selectedFile) {
          setFormError('Please select an invoice file from your computer.');
          setIsSubmitting(false);
          return;
        }
        if (selectedFile.size > DRIVE_MAX_INVOICE_BYTES) {
          setFormError(`"${selectedFile.name}" exceeds the 2.5 MB maximum size limit for invoices.`);
          setIsSubmitting(false);
          return;
        }
        setUploadProgress(0);
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        await uploadFileToDrive<InvoiceRecord>({
          kind: 'INVOICE',
          file: selectedFile,
          title: title.trim(),
          invoiceDate,
          notes: notes.trim() || null,
          onProgress: setUploadProgress,
          signal: controller.signal
        });
        const year = getInvoiceYearFromDate(invoiceDate);
        setActionMessage(`Invoice uploaded successfully to Google Drive (${getInvoiceYearFolderName(year)}).`);
      }

      await queryClient.invalidateQueries({ queryKey: ['invoices-list'] });
      setIsUploadModalOpen(false);
      setTimeout(() => setActionMessage(null), 5000);
    } catch (err: unknown) {
      if (isUploadCancelledError(err)) {
        setFormError('Upload was cancelled.');
      } else {
        setFormError(err instanceof Error ? err.message : 'Failed to save invoice.');
      }
    } finally {
      uploadAbortRef.current = null;
      setIsSubmitting(false);
    }
  };

  const handlePreview = async (inv: InvoiceRecord) => {
    setPreviewInvoice(inv);
    setPreviewPdfUrl(null);
    setPreviewError(null);
    if (inv.mime_type === 'application/pdf') {
      try {
        const url = await getSignedDriveUrl('INVOICE', inv.id, false);
        setPreviewPdfUrl(url);
      } catch (err: unknown) {
        setPreviewError(err instanceof Error ? err.message : 'Could not open PDF preview.');
      }
    }
  };

  const handleDownload = async (inv: InvoiceRecord) => {
    try {
      const url = await getSignedDriveUrl('INVOICE', inv.id, true);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err: unknown) {
      setActionMessage(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleSoftDelete = async (inv: InvoiceRecord) => {
    try {
      await manageDriveRecord({ action: 'soft-delete', kind: 'INVOICE', id: inv.id });
      await queryClient.invalidateQueries({ queryKey: ['invoices-list'] });
      setActionMessage(`"${inv.title}" moved to Trash (recoverable).`);
      setTimeout(() => setActionMessage(null), 3500);
    } catch (err: unknown) {
      setActionMessage(err instanceof Error ? err.message : 'Failed to move invoice to Trash.');
    }
  };

  const handleRestore = async (inv: InvoiceRecord) => {
    try {
      await manageDriveRecord({ action: 'restore', kind: 'INVOICE', id: inv.id });
      await queryClient.invalidateQueries({ queryKey: ['invoices-list'] });
      setActionMessage(`"${inv.title}" restored cleanly.`);
      setTimeout(() => setActionMessage(null), 3500);
    } catch (err: unknown) {
      setActionMessage(err instanceof Error ? err.message : 'Failed to restore invoice.');
    }
  };

  const handleDeleteForever = async () => {
    if (!deleteForeverTarget) return;
    try {
      await manageDriveRecord({
        action: 'delete-forever',
        kind: 'INVOICE',
        id: deleteForeverTarget.id
      });
      await queryClient.invalidateQueries({ queryKey: ['invoices-list'] });
      setDeleteForeverTarget(null);
      setActionMessage('Invoice permanently deleted.');
      setTimeout(() => setActionMessage(null), 3500);
    } catch (err: unknown) {
      setActionMessage(err instanceof Error ? err.message : 'Failed to permanently delete invoice.');
    }
  };

  const previewTargetYear = getInvoiceYearFromDate(invoiceDate);

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <h1 className="text-xl font-bold text-[#222222] flex items-center gap-2">
            <Receipt className="w-5 h-5 text-[#C62828]" />
            <span>Invoice Management</span>
          </h1>
          <p className="text-xs text-[#6B7280]">
            Private Google Drive invoice archive organized automatically into yearly folders (e.g. {getInvoiceYearFolderName(currentYear)})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewTrash(!viewTrash)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors ${
              viewTrash
                ? 'bg-[#222222] text-white border-[#222222]'
                : 'bg-white text-[#4B5563] border-[#E5E7EB] hover:bg-gray-50'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Trash ({trashedInvoices.length})</span>
          </button>
          <button
            type="button"
            onClick={openUploadModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-medium rounded-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Upload Invoice</span>
          </button>
        </div>
      </div>

      {actionMessage && (
        <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-sm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{actionMessage}</span>
          </div>
          <button type="button" onClick={() => setActionMessage(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {queryError && (
        <div className="p-3 bg-red-50 border border-red-200 text-[#C62828] text-xs rounded-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{queryError instanceof Error ? queryError.message : 'Unable to load invoices.'}</span>
        </div>
      )}

      {/* Search & Year Filter Tabs */}
      <div className="bg-white p-3 border border-[#E5E7EB] rounded-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedYear('ALL')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-xs transition-colors ${
              selectedYear === 'ALL'
                ? 'bg-[#222222] text-white'
                : 'bg-[#F8F8F8] text-[#4B5563] hover:bg-gray-200'
            }`}
          >
            All Years
          </button>
          {availableYears.map((yr) => (
            <button
              key={yr}
              type="button"
              onClick={() => setSelectedYear(String(yr))}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-xs transition-colors ${
                selectedYear === String(yr)
                  ? 'bg-[#C62828] text-white'
                  : 'bg-[#FEF2F2] text-[#C62828] hover:bg-red-100'
              }`}
            >
              <FolderOpen className="w-3 h-3" />
              <span>{getInvoiceYearFolderName(yr)}</span>
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 absolute left-3 top-2 text-gray-400" />
          <input
            type="text"
            placeholder="Search invoice title or filename..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
          />
        </div>
      </div>

      {/* Invoices Table */}
      <div className="bg-white border border-[#E5E7EB] rounded-sm overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E5E7EB] bg-[#F8F8F8] text-[#6B7280]">
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Invoice Title</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Drive Folder</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Invoice Date</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">File</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Uploaded By</th>
              <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB]">
            {visibleInvoices.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-[#6B7280]">
                  {isLoading
                    ? 'Loading invoices...'
                    : viewTrash
                    ? 'Trash is empty. Deleted invoices remain recoverable until manually purged.'
                    : 'No invoices found. Click "Upload Invoice" to add one.'}
                </td>
              </tr>
            ) : (
              visibleInvoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-[#FDF2F2]/40 transition-colors">
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-[#222222]">{inv.title}</div>
                    {inv.notes && (
                      <div className="text-[11px] text-[#6B7280] line-clamp-1">{inv.notes}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-amber-50 text-amber-900 border border-amber-200 font-semibold text-[11px]">
                      <FolderOpen className="w-3 h-3" />
                      <span>{getInvoiceYearFolderName(inv.invoice_year)}</span>
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-[#4B5563]">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-gray-400" />
                      {inv.invoice_date}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-[#4B5563]">
                    <div className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#C62828] shrink-0" />
                      <span className="truncate max-w-[160px]" title={inv.original_name || inv.file_name}>
                        {inv.original_name || inv.file_name}
                      </span>
                    </div>
                    <span className="text-[10px] text-[#6B7280]">{formatBytes(inv.file_size_bytes)}</span>
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-[#6B7280]">
                    {inv.uploaded_by_email || '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => handlePreview(inv)}
                        className="p-1.5 text-[#4B5563] hover:text-[#222222]"
                        title="Preview Invoice"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownload(inv)}
                        className="p-1.5 text-[#4B5563] hover:text-[#C62828]"
                        title="Download Invoice"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {!viewTrash ? (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(inv)}
                            className="p-1.5 text-[#4B5563] hover:text-[#222222]"
                            title="Edit Invoice Title / Date"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSoftDelete(inv)}
                            className="p-1.5 text-[#4B5563] hover:text-[#C62828]"
                            title="Move to Trash"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleRestore(inv)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xs hover:bg-emerald-100"
                            title="Restore Invoice"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Restore</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteForeverTarget(inv)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-red-50 text-[#C62828] border border-red-200 rounded-xs hover:bg-red-100"
                            title="Delete Permanently"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete Forever</span>
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Upload / Edit Invoice Modal */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 bg-black/45 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-sm max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <h2 className="text-sm font-bold text-[#222222]">
                {editingInvoice ? 'Edit Invoice Metadata' : 'Upload Invoice to Google Drive'}
              </h2>
              <button
                type="button"
                onClick={() => setIsUploadModalOpen(false)}
                disabled={isSubmitting}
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

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Invoice Name / Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Sound Vendor Bill - Dec Event"
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Invoice Date *
                </label>
                <input
                  type="date"
                  required
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
                <p className="text-[11px] text-[#6B7280] mt-1 flex items-center gap-1">
                  <FolderOpen className="w-3 h-3 text-amber-700" />
                  <span>
                    Target Drive folder: <strong>Invoices / {getInvoiceYearFolderName(previewTargetYear)}</strong>
                  </span>
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#222222] mb-1">
                  Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional payment reference or vendor details..."
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm focus:outline-none focus:border-[#C62828]"
                />
              </div>

              {!editingInvoice && (
                <div>
                  <label className="block text-xs font-medium text-[#222222] mb-1">
                    Select Invoice File * (PDF, JPG, PNG, WebP, DOCX, XLSX · Max 2.5 MB)
                  </label>
                  <label className="flex items-center justify-center gap-2 border border-dashed border-[#D1D5DB] hover:border-[#C62828] rounded-sm p-3 cursor-pointer bg-[#F9FAFB] text-xs text-[#4B5563]">
                    <Upload className="w-4 h-4 text-[#C62828]" />
                    <span className="truncate">
                      {selectedFile
                        ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                        : 'Choose file from computer...'}
                    </span>
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx"
                      disabled={isSubmitting}
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        if (file && file.size > DRIVE_MAX_INVOICE_BYTES) {
                          setSelectedFile(null);
                          e.target.value = '';
                          setFormError(
                            `"${file.name}" exceeds the 2.5 MB maximum size limit for invoices.`
                          );
                          return;
                        }
                        setSelectedFile(file);
                        setFormError(null);
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              {isSubmitting && !editingInvoice && (
                <CircularUploadProgress
                  progress={uploadProgress}
                  label="Uploading invoice securely to Google Drive..."
                  onConfirmCancel={() => uploadAbortRef.current?.abort()}
                />
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(false)}
                  disabled={isSubmitting}
                  className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-semibold rounded-sm disabled:opacity-60"
                >
                  {isSubmitting
                    ? 'Processing...'
                    : editingInvoice
                    ? 'Save Changes'
                    : 'Upload Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invoice Preview Modal */}
      {previewInvoice && (
        <div
          onClick={() => setPreviewInvoice(null)}
          className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-sm max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between px-4 py-2.5 bg-[#1F2937] text-white">
              <div className="min-w-0">
                <h3 className="font-bold text-sm truncate">{previewInvoice.title}</h3>
                <span className="text-[11px] text-gray-300">
                  {getInvoiceYearFolderName(previewInvoice.invoice_year)} · {previewInvoice.invoice_date}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownload(previewInvoice)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs rounded-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewInvoice(null)}
                  className="p-1 text-gray-300 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-[#111827] flex items-center justify-center p-3 min-h-[360px]">
              {previewInvoice.mime_type.startsWith('image/') ? (
                <SecureDriveImage
                  kind="INVOICE"
                  recordId={previewInvoice.id}
                  alt={previewInvoice.title}
                  className="max-w-full max-h-[76vh] w-auto h-auto object-contain"
                />
              ) : previewInvoice.mime_type === 'application/pdf' ? (
                previewError ? (
                  <p className="text-xs text-red-400">{previewError}</p>
                ) : previewPdfUrl ? (
                  <iframe
                    src={previewPdfUrl}
                    title={previewInvoice.title}
                    className="w-full h-[76vh] bg-white rounded-xs"
                  />
                ) : (
                  <p className="text-xs text-gray-300">Loading PDF preview...</p>
                )
              ) : (
                <div className="text-center text-white space-y-3 p-6">
                  <FileText className="w-10 h-10 mx-auto text-gray-400" />
                  <p className="text-xs text-gray-300">
                    In-browser preview is not available for this document format ({previewInvoice.mime_type}).
                  </p>
                  <button
                    type="button"
                    onClick={() => handleDownload(previewInvoice)}
                    className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-semibold rounded-sm"
                  >
                    Download Document
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Confirmation Modal */}
      {deleteForeverTarget && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white p-5 border border-[#E5E7EB] rounded-sm max-w-sm w-full space-y-3">
            <h3 className="text-sm font-bold text-[#222222]">Permanently Delete Invoice</h3>
            <p className="text-xs text-[#6B7280]">
              This will permanently remove <strong>{deleteForeverTarget.title}</strong> from Google Drive and the database. This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteForeverTarget(null)}
                className="px-3 py-1.5 border border-[#E5E7EB] text-xs rounded-sm hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteForever}
                className="px-3 py-1.5 bg-[#C62828] text-white text-xs font-semibold rounded-sm hover:bg-[#B71C1C]"
              >
                Delete Forever
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
