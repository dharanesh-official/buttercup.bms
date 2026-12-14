import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { colors } from '../theme/colors';
import { isLiveSupabase, supabase } from '../lib/supabase';
import { useMobileAuth } from '../context/MobileAuthContext';
import {
  DRIVE_MAX_INVOICE_BYTES,
  InvoiceRecord,
  getInvoiceYearFolderName,
  getInvoiceYearFromDate,
  isMissingColumnError
} from '@buttercup/shared';
import {
  getMobileSignedDriveUrl,
  isUploadCancelledError,
  manageMobileDriveRecord,
  uploadMobileUriToDrive
} from '../lib/driveClient';
import { SecureDriveImage } from '../components/SecureDriveImage';
import { DatePickerField } from '../components/DatePickerField';
import { CircularUploadProgress } from '../components/CircularUploadProgress';
import {
  Camera,
  CheckCircle2,
  Download,
  Edit2,
  Eye,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Plus,
  Receipt,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X
} from 'lucide-react-native';

interface PickedInvoiceAsset {
  uri: string;
  name: string;
  mimeType?: string | null;
  size?: number | null;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const InvoicesScreen: React.FC = () => {
  const { isAdmin } = useMobileAuth();
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');

  // Modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<InvoiceRecord | null>(null);
  const [title, setTitle] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');
  const [pickedAsset, setPickedAsset] = useState<PickedInvoiceAsset | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [uploadCancelPromptOpen, setUploadCancelPromptOpen] = useState(false);
  const uploadAbortRef = useRef<AbortController | null>(null);

  // Preview & Dual Delete Confirmation modal
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<InvoiceRecord | null>(null);
  const [deleteConfirmStep, setDeleteConfirmStep] = useState<1 | 2>(1);
  const [isDeletingInvoice, setIsDeletingInvoice] = useState(false);

  const { data: invoices = [], isLoading, error: queryError } = useQuery({
    queryKey: ['mobile-invoices'],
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
          throw new Error('Please run supabase/upgrade_v8_drive_venues_invoices.sql in Supabase SQL Editor.');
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

  const visibleInvoices = useMemo(() => {
    const q = searchTerm.toLowerCase();
    return activeInvoices.filter((inv) => {
      if (selectedYear !== 'ALL' && String(inv.invoice_year) !== selectedYear) {
        return false;
      }
      if (!q) return true;
      return (
        inv.title.toLowerCase().includes(q) ||
        inv.file_name.toLowerCase().includes(q) ||
        (inv.original_name || '').toLowerCase().includes(q)
      );
    });
  }, [activeInvoices, selectedYear, searchTerm]);

  if (!isAdmin) {
    return (
      <View style={styles.restrictedBox}>
        <ShieldAlert size={36} color={colors.primary} />
        <Text style={styles.restrictedTitle}>Access Restricted</Text>
        <Text style={styles.restrictedSub}>
          Only Admin and Super Admin users can view, upload, edit, or delete invoices.
        </Text>
      </View>
    );
  }

  const openUploadModal = () => {
    setEditingInvoice(null);
    setTitle('');
    setInvoiceDate(new Date().toISOString().split('T')[0]);
    setNotes('');
    setPickedAsset(null);
    setUploadProgress(0);
    setFormError(null);
    setModalVisible(true);
  };

  const openEditModal = (inv: InvoiceRecord) => {
    setEditingInvoice(inv);
    setTitle(inv.title);
    setInvoiceDate(inv.invoice_date);
    setNotes(inv.notes || '');
    setPickedAsset(null);
    setUploadProgress(0);
    setFormError(null);
    setModalVisible(true);
  };

  const handleCaptureCamera = async () => {
    setFormError(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Camera permission is required to capture an invoice photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 0.9
    });
    if (!result.canceled && result.assets?.[0]) {
      const a = result.assets[0];
      const fileName = a.fileName || `invoice_cam_${Date.now()}.jpg`;
      if (a.fileSize && a.fileSize > DRIVE_MAX_INVOICE_BYTES) {
        setPickedAsset(null);
        setFormError(`"${fileName}" exceeds the 2.5 MB maximum size limit for invoices.`);
        return;
      }
      setPickedAsset({
        uri: a.uri,
        name: fileName,
        mimeType: a.mimeType || 'image/jpeg',
        size: a.fileSize || null
      });
    }
  };

  const handleChooseGallery = async () => {
    setFormError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Photo gallery permission is required to select an invoice image.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 0.9
    });
    if (!result.canceled && result.assets?.[0]) {
      const a = result.assets[0];
      const fileName = a.fileName || `invoice_img_${Date.now()}.jpg`;
      if (a.fileSize && a.fileSize > DRIVE_MAX_INVOICE_BYTES) {
        setPickedAsset(null);
        setFormError(`"${fileName}" exceeds the 2.5 MB maximum size limit for invoices.`);
        return;
      }
      setPickedAsset({
        uri: a.uri,
        name: fileName,
        mimeType: a.mimeType || 'image/jpeg',
        size: a.fileSize || null
      });
    }
  };

  const handlePickDocument = async () => {
    setFormError(null);
    const result = await DocumentPicker.getDocumentAsync({
      type: [
        'application/pdf',
        'image/*',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      ],
      copyToCacheDirectory: true
    });
    if (!result.canceled && result.assets?.[0]) {
      const d = result.assets[0];
      const fileName = d.name || `invoice_doc_${Date.now()}.pdf`;
      if (d.size && d.size > DRIVE_MAX_INVOICE_BYTES) {
        setPickedAsset(null);
        setFormError(`"${fileName}" exceeds the 2.5 MB maximum size limit for invoices.`);
        return;
      }
      setPickedAsset({
        uri: d.uri,
        name: fileName,
        mimeType: d.mimeType || null,
        size: d.size || null
      });
    }
  };

  const handleSave = async () => {
    setFormError(null);
    if (!title.trim()) {
      setFormError('Invoice name / title is required.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingInvoice) {
        await manageMobileDriveRecord({
          action: 'update-invoice',
          kind: 'INVOICE',
          id: editingInvoice.id,
          title: title.trim(),
          invoice_date: invoiceDate,
          notes: notes.trim() || null
        });
        Alert.alert('Updated', 'Invoice metadata updated successfully.');
      } else {
        if (!pickedAsset) {
          setFormError('Please capture a photo, pick from gallery, or choose a document.');
          setIsSubmitting(false);
          return;
        }
        if (pickedAsset.size && pickedAsset.size > DRIVE_MAX_INVOICE_BYTES) {
          setFormError(`"${pickedAsset.name}" exceeds the 2.5 MB maximum size limit for invoices.`);
          setIsSubmitting(false);
          return;
        }
        setUploadProgress(0);
        setUploadCancelPromptOpen(false);
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        await uploadMobileUriToDrive<InvoiceRecord>({
          kind: 'INVOICE',
          uri: pickedAsset.uri,
          fileName: pickedAsset.name,
          mimeType: pickedAsset.mimeType,
          fileSizeBytes: pickedAsset.size,
          title: title.trim(),
          invoiceDate,
          notes: notes.trim() || null,
          onProgress: setUploadProgress,
          signal: controller.signal
        });
        const yearFolder = getInvoiceYearFolderName(getInvoiceYearFromDate(invoiceDate));
        const msg = `Invoice uploaded successfully to Google Drive (${yearFolder}).`;
        setSuccessMessage(msg);
        setTimeout(() => setSuccessMessage(null), 5000);
        Alert.alert('Upload Complete', msg);
      }

      await queryClient.invalidateQueries({ queryKey: ['mobile-invoices'] });
      setModalVisible(false);
    } catch (err: unknown) {
      if (isUploadCancelledError(err)) {
        setFormError('Upload was cancelled.');
      } else {
        setFormError(err instanceof Error ? err.message : 'Failed to process invoice.');
      }
    } finally {
      uploadAbortRef.current = null;
      setUploadCancelPromptOpen(false);
      setIsSubmitting(false);
    }
  };

  const handleDownloadAndShare = async (inv: InvoiceRecord) => {
    setDownloadingId(inv.id);
    try {
      const signedUrl = await getMobileSignedDriveUrl('INVOICE', inv.id, true);
      const safeName = (inv.original_name || inv.file_name || 'invoice').replace(/[^a-zA-Z0-9._-]/g, '_');
      const localPath = `${FileSystem.cacheDirectory}${safeName}`;
      const downloadRes = await FileSystem.downloadAsync(signedUrl, localPath);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(downloadRes.uri, {
          mimeType: inv.mime_type,
          dialogTitle: inv.title
        });
      } else {
        Alert.alert('Downloaded', `Saved to cache: ${safeName}`);
      }
    } catch (err: unknown) {
      Alert.alert('Download Error', err instanceof Error ? err.message : 'Could not download invoice.');
    } finally {
      setDownloadingId(null);
    }
  };

  const openDeleteConfirmation = (inv: InvoiceRecord) => {
    setDeleteTarget(inv);
    setDeleteConfirmStep(1);
  };

  const handleConfirmDeleteInvoice = async () => {
    if (!deleteTarget) return;
    setIsDeletingInvoice(true);
    try {
      await manageMobileDriveRecord({
        action: 'delete-forever',
        kind: 'INVOICE',
        id: deleteTarget.id
      });
      await queryClient.invalidateQueries({ queryKey: ['mobile-invoices'] });
      const deletedTitle = deleteTarget.title;
      setDeleteTarget(null);
      setDeleteConfirmStep(1);
      const msg = `Invoice "${deletedTitle}" permanently deleted.`;
      setSuccessMessage(msg);
      setTimeout(() => setSuccessMessage(null), 5000);
      Alert.alert('Deleted', msg);
    } catch (err: unknown) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to permanently delete invoice.');
    } finally {
      setIsDeletingInvoice(false);
    }
  };

  const targetFolderLabel = getInvoiceYearFolderName(getInvoiceYearFromDate(invoiceDate));

  return (
    <View style={styles.container}>
      {/* Header Row */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Receipt size={18} color={colors.primary} />
            <Text style={styles.title}>Invoice Management</Text>
          </View>
          <Text style={styles.subtitle}>
            Organized automatically in Google Drive ({getInvoiceYearFolderName(currentYear)})
          </Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TouchableOpacity style={styles.addBtn} onPress={openUploadModal}>
            <Plus size={15} color="#FFFFFF" />
            <Text style={styles.addBtnText}>Add</Text>
          </TouchableOpacity>
        </View>
      </View>

      {successMessage ? (
        <View style={styles.successBanner}>
          <CheckCircle2 size={15} color="#047857" />
          <Text style={styles.successText}>{successMessage}</Text>
          <TouchableOpacity onPress={() => setSuccessMessage(null)}>
            <X size={14} color="#047857" />
          </TouchableOpacity>
        </View>
      ) : null}

      {queryError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>
            {queryError instanceof Error ? queryError.message : 'Unable to load invoices.'}
          </Text>
        </View>
      ) : null}

      {/* Search + Yearly Folder Filter */}
      <View style={styles.filterSection}>
        <View style={styles.searchBar}>
          <Search size={15} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search invoice title or file..."
            placeholderTextColor={colors.textMuted}
            value={searchTerm}
            onChangeText={setSearchTerm}
          />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          <TouchableOpacity
            style={[styles.yearChip, selectedYear === 'ALL' && styles.yearChipActive]}
            onPress={() => setSelectedYear('ALL')}
          >
            <Text style={[styles.yearChipText, selectedYear === 'ALL' && { color: '#FFFFFF' }]}>
              All Years
            </Text>
          </TouchableOpacity>
          {availableYears.map((yr) => {
            const active = selectedYear === String(yr);
            return (
              <TouchableOpacity
                key={yr}
                style={[styles.yearChip, active && styles.yearChipActiveRed]}
                onPress={() => setSelectedYear(String(yr))}
              >
                <FolderOpen size={12} color={active ? '#FFFFFF' : colors.primary} />
                <Text style={[styles.yearChipText, active && { color: '#FFFFFF' }]}>
                  {getInvoiceYearFolderName(yr)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Invoices List */}
      <FlatList
        data={visibleInvoices}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 30 }}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Receipt size={32} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              {isLoading
                ? 'Loading invoices...'
                : 'No invoices found. Tap "+ Add" to upload your first invoice.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardTopRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{item.title}</Text>
                <View style={styles.cardMetaRow}>
                  <View style={styles.yearBadge}>
                    <FolderOpen size={11} color="#92400E" />
                    <Text style={styles.yearBadgeText}>
                      {getInvoiceYearFolderName(item.invoice_year)}
                    </Text>
                  </View>
                  <Text style={styles.cardDate}>{item.invoice_date}</Text>
                  <Text style={styles.cardSize}>{formatBytes(item.file_size_bytes)}</Text>
                </View>
                <Text style={styles.cardFileName} numberOfLines={1}>
                  {item.original_name || item.file_name}
                </Text>
                {item.notes ? (
                  <Text style={styles.cardNotes} numberOfLines={2}>
                    {item.notes}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.cardActionsRow}>
              <TouchableOpacity
                style={styles.cardActionBtn}
                onPress={() => {
                  if (item.mime_type.startsWith('image/')) {
                    setPreviewInvoice(item);
                  } else {
                    handleDownloadAndShare(item);
                  }
                }}
              >
                <Eye size={13} color={colors.textPrimary} />
                <Text style={styles.cardActionText}>View</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cardActionBtn}
                onPress={() => handleDownloadAndShare(item)}
                disabled={downloadingId === item.id}
              >
                {downloadingId === item.id ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <>
                    <Download size={13} color={colors.primary} />
                    <Text style={[styles.cardActionText, { color: colors.primary }]}>Open / Save</Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cardActionBtn}
                onPress={() => openEditModal(item)}
              >
                <Edit2 size={13} color={colors.textSecondary} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cardActionBtn}
                onPress={() => openDeleteConfirmation(item)}
              >
                <Trash2 size={13} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </View>
        )}
      />

      {/* Upload / Edit Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (isSubmitting && !editingInvoice) {
            setUploadCancelPromptOpen(true);
          } else if (!isSubmitting) {
            setModalVisible(false);
          }
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingInvoice ? 'Edit Invoice Details' : 'Upload Invoice'}
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)} disabled={isSubmitting}>
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 430 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {formError ? (
                <View style={styles.formErrorBox}>
                  <Text style={styles.errorText}>{formError}</Text>
                </View>
              ) : null}

              <Text style={styles.label}>Invoice Name / Title *</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g., Lighting Rental Invoice"
                placeholderTextColor={colors.textMuted}
                value={title}
                onChangeText={setTitle}
              />

              <DatePickerField
                label="Invoice Date *"
                value={invoiceDate}
                onChange={setInvoiceDate}
              />
              <View style={styles.folderHintRow}>
                <FolderOpen size={13} color="#B45309" />
                <Text style={styles.folderHintText}>
                  Google Drive Folder: Invoices / {targetFolderLabel}
                </Text>
              </View>

              <Text style={styles.label}>Notes (Optional)</Text>
              <TextInput
                style={[styles.input, { minHeight: 60, textAlignVertical: 'top' }]}
                placeholder="Optional reference details..."
                placeholderTextColor={colors.textMuted}
                multiline
                value={notes}
                onChangeText={setNotes}
              />

              {!editingInvoice && (
                <View style={{ marginTop: 12 }}>
                  <Text style={styles.label}>Choose Invoice Source * (Max 2.5 MB)</Text>
                  <View style={styles.sourceButtonsRow}>
                    <TouchableOpacity
                      style={[styles.sourceBtn, isSubmitting && { opacity: 0.5 }]}
                      disabled={isSubmitting}
                      onPress={handleCaptureCamera}
                    >
                      <Camera size={18} color={colors.primary} />
                      <Text style={styles.sourceBtnText}>Camera</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.sourceBtn, isSubmitting && { opacity: 0.5 }]}
                      disabled={isSubmitting}
                      onPress={handleChooseGallery}
                    >
                      <ImageIcon size={18} color="#2563EB" />
                      <Text style={styles.sourceBtnText}>Gallery</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.sourceBtn, isSubmitting && { opacity: 0.5 }]}
                      disabled={isSubmitting}
                      onPress={handlePickDocument}
                    >
                      <FileText size={18} color="#047857" />
                      <Text style={styles.sourceBtnText}>Document</Text>
                    </TouchableOpacity>
                  </View>

                  {pickedAsset ? (
                    <View style={styles.pickedFileBox}>
                      <Upload size={14} color="#047857" />
                      <Text style={styles.pickedFileName} numberOfLines={1}>
                        {pickedAsset.name}
                        {pickedAsset.size ? ` (${formatBytes(pickedAsset.size)})` : ''}
                      </Text>
                      {!isSubmitting ? (
                        <TouchableOpacity onPress={() => setPickedAsset(null)}>
                          <X size={14} color={colors.textMuted} />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              )}
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setModalVisible(false)}
                disabled={isSubmitting}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveBtn, isSubmitting && { opacity: 0.6 }]}
                onPress={handleSave}
                disabled={isSubmitting}
              >
                <Text style={styles.saveBtnText}>
                  {isSubmitting
                    ? 'Uploading...'
                    : editingInvoice
                    ? 'Save Changes'
                    : 'Upload Invoice'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {isSubmitting && !editingInvoice ? (
            <CircularUploadProgress
              progress={uploadProgress}
              label="Uploading invoice securely to Google Drive..."
              cancelPromptOpen={uploadCancelPromptOpen}
              onCancelPromptChange={setUploadCancelPromptOpen}
              onConfirmCancel={() => uploadAbortRef.current?.abort()}
            />
          ) : null}
        </View>
      </Modal>

      {/* Image Invoice Preview Modal */}
      <Modal
        visible={Boolean(previewInvoice)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewInvoice(null)}
      >
        <View style={styles.viewerBackdrop}>
          <View style={styles.viewerHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.viewerTitle} numberOfLines={1}>
                {previewInvoice?.title}
              </Text>
              <Text style={styles.viewerSub}>
                {previewInvoice ? `${getInvoiceYearFolderName(previewInvoice.invoice_year)} · ${previewInvoice.invoice_date}` : ''}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setPreviewInvoice(null)} style={{ padding: 6 }}>
              <X size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          {previewInvoice ? (
            <View style={styles.viewerBody}>
              <SecureDriveImage
                kind="INVOICE"
                recordId={previewInvoice.id}
                style={{ width: '100%', height: '82%' }}
                resizeMode="contain"
              />
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Dual Confirmation Modal for Permanent Invoice Deletion */}
      <Modal
        visible={Boolean(deleteTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isDeletingInvoice) {
            setDeleteTarget(null);
            setDeleteConfirmStep(1);
          }
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.deleteConfirmCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {deleteConfirmStep === 1
                  ? 'Delete Invoice (Confirmation 1 of 2)'
                  : 'Final Confirmation (2 of 2)'}
              </Text>
              <TouchableOpacity
                disabled={isDeletingInvoice}
                onPress={() => {
                  setDeleteTarget(null);
                  setDeleteConfirmStep(1);
                }}
              >
                <X size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {deleteTarget ? (
              deleteConfirmStep === 1 ? (
                <View style={{ gap: 12 }}>
                  <Text style={styles.deleteBodyText}>
                    Are you sure you want to delete <Text style={{ fontWeight: '800' }}>{deleteTarget.title}</Text>? This will permanently remove the invoice from Google Drive and the database.
                  </Text>
                  <View style={styles.modalFooter}>
                    <TouchableOpacity
                      style={styles.cancelBtn}
                      onPress={() => {
                        setDeleteTarget(null);
                        setDeleteConfirmStep(1);
                      }}
                    >
                      <Text style={styles.cancelBtnText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.saveBtn}
                      onPress={() => setDeleteConfirmStep(2)}
                    >
                      <Text style={styles.saveBtnText}>Continue</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  <View style={styles.deleteFinalWarningBox}>
                    <Text style={styles.deleteFinalWarningTitle}>
                      Warning: Permanent &amp; Irreversible
                    </Text>
                    <Text style={styles.deleteFinalWarningSub}>
                      &ldquo;{deleteTarget.title}&rdquo; ({deleteTarget.original_name || deleteTarget.file_name}) will be permanently erased from Google Drive and cannot be recovered.
                    </Text>
                  </View>
                  <Text style={[styles.deleteBodyText, { fontWeight: '700' }]}>
                    Please confirm one final time: permanently delete this invoice?
                  </Text>
                  <View style={styles.modalFooter}>
                    <TouchableOpacity
                      style={[styles.cancelBtn, isDeletingInvoice && { opacity: 0.5 }]}
                      disabled={isDeletingInvoice}
                      onPress={() => setDeleteConfirmStep(1)}
                    >
                      <Text style={styles.cancelBtnText}>Back</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.saveBtn, isDeletingInvoice && { opacity: 0.6 }]}
                      disabled={isDeletingInvoice}
                      onPress={handleConfirmDeleteInvoice}
                    >
                      <Text style={styles.saveBtnText}>
                        {isDeletingInvoice ? 'Deleting...' : 'Yes, Delete Permanently'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceSubtle },
  restrictedBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 8,
    backgroundColor: '#FFFFFF'
  },
  restrictedTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  restrictedSub: { fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  title: { fontSize: 17, fontWeight: '800', color: colors.textPrimary },
  subtitle: { fontSize: 11, color: colors.textSecondary, marginTop: 1 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6
  },
  addBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  errorBanner: {
    margin: 12,
    padding: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 6
  },
  formErrorBox: {
    padding: 9,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 6,
    marginBottom: 8
  },
  errorText: { fontSize: 11, color: colors.primary, fontWeight: '600' },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginTop: 10,
    padding: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 6
  },
  successText: { flex: 1, fontSize: 11, color: '#065F46', fontWeight: '700' },
  filterSection: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 8
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    height: 36
  },
  searchInput: { flex: 1, fontSize: 12, color: colors.textPrimary },
  yearChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#F3F4F6'
  },
  yearChipActive: { backgroundColor: '#222222' },
  yearChipActiveRed: { backgroundColor: colors.primary },
  yearChipText: { fontSize: 11, fontWeight: '700', color: colors.textPrimary },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 28,
    alignItems: 'center',
    gap: 8,
    marginTop: 12
  },
  emptyText: { fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
    gap: 8
  },
  cardTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  cardTitle: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  cardMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  yearBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4
  },
  yearBadgeText: { fontSize: 10, fontWeight: '800', color: '#92400E' },
  cardDate: { fontSize: 11, color: colors.textSecondary, fontWeight: '600' },
  cardSize: { fontSize: 10, color: colors.textMuted },
  cardFileName: { fontSize: 11, color: colors.textSecondary, marginTop: 4 },
  cardNotes: { fontSize: 11, color: colors.textMuted, marginTop: 2, fontStyle: 'italic' },
  cardActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  cardActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#F9FAFB'
  },
  cardActionText: { fontSize: 11, fontWeight: '700', color: colors.textPrimary },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 16
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 16,
    maxHeight: '88%'
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    marginBottom: 8
  },
  modalTitle: { fontSize: 15, fontWeight: '800', color: colors.textPrimary },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 8,
    marginBottom: 4
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: colors.textPrimary,
    backgroundColor: '#FFFFFF'
  },
  folderHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5
  },
  folderHintText: { fontSize: 11, color: '#B45309', fontWeight: '600' },
  sourceButtonsRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  sourceBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#F9FAFB'
  },
  sourceBtnText: { fontSize: 11, fontWeight: '700', color: colors.textPrimary },
  pickedFileBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    padding: 8,
    borderRadius: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0'
  },
  pickedFileName: { flex: 1, fontSize: 11, fontWeight: '700', color: '#065F46' },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#E5E7EB',
    overflow: 'hidden'
  },
  progressFill: { height: '100%', backgroundColor: colors.primary },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border
  },
  cancelBtnText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 6,
    backgroundColor: colors.primary
  },
  saveBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  viewerBackdrop: { flex: 1, backgroundColor: '#000000' },
  viewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 42,
    paddingBottom: 12,
    backgroundColor: 'rgba(17,24,39,0.9)'
  },
  viewerTitle: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  viewerSub: { fontSize: 11, color: '#9CA3AF', marginTop: 2 },
  viewerBody: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 12 },
  deleteConfirmCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 16
  },
  deleteBodyText: {
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 18
  },
  deleteFinalWarningBox: {
    padding: 10,
    borderRadius: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 4
  },
  deleteFinalWarningTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#991B1B'
  },
  deleteFinalWarningSub: {
    fontSize: 11,
    color: '#991B1B',
    lineHeight: 16
  }
});
