import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import * as Contacts from 'expo-contacts';
import { BookUser, Plus, Search, Trash2, X } from 'lucide-react-native';
import {
  ContactEntry,
  DEFAULT_COUNTRY_CODE,
  formatPhoneWithCountryCode,
  normalizePhoneWithDefaultCountryCode,
  splitPhoneCountryAndNumber
} from '@buttercup/shared';

interface DevicePhoneOption {
  id: string;
  contactName: string;
  label: string;
  rawNumber: string;
  normalizedNumber: string;
}

interface MobilePhoneContactsFieldProps {
  label: string;
  contacts: ContactEntry[];
  onChange: (next: ContactEntry[]) => void;
  addLabel?: string;
  labelPlaceholder?: string;
  numberPlaceholder?: string;
}

const sanitizeCountryCodeInput = (raw: string): string => {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (raw.startsWith('+')) {
    return `+${digits}`;
  }
  return digits ? `+${digits}` : '';
};

export const MobilePhoneContactsField: React.FC<MobilePhoneContactsFieldProps> = ({
  label,
  contacts,
  onChange,
  addLabel = 'Add Number',
  labelPlaceholder = 'Label (Primary)',
  numberPlaceholder = 'Phone Number'
}) => {
  const [codeDrafts, setCodeDrafts] = useState<Record<number, string>>({});
  const [pickerVisible, setPickerVisible] = useState(false);
  const [targetRowIdx, setTargetRowIdx] = useState<number>(0);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [devicePhones, setDevicePhones] = useState<DevicePhoneOption[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setCodeDrafts((prev) => {
      const next: Record<number, string> = {};
      contacts.forEach((_, idx) => {
        if (prev[idx] !== undefined) next[idx] = prev[idx];
      });
      return next;
    });
  }, [contacts.length]);

  const handleLabelChange = (idx: number, value: string) => {
    const next = [...contacts];
    next[idx] = { ...next[idx], name: value };
    onChange(next);
  };

  const handleCountryCodeChange = (idx: number, rawValue: string) => {
    const cleaned = sanitizeCountryCodeInput(rawValue);
    setCodeDrafts((prev) => ({ ...prev, [idx]: cleaned }));
    const parsed = splitPhoneCountryAndNumber(contacts[idx]?.phone, DEFAULT_COUNTRY_CODE);
    if (parsed.number.length > 0 && cleaned.replace(/\D/g, '').length > 0) {
      const next = [...contacts];
      next[idx] = {
        ...next[idx],
        phone: formatPhoneWithCountryCode(cleaned, parsed.number, DEFAULT_COUNTRY_CODE)
      };
      onChange(next);
    }
  };

  const handleCountryCodeBlur = (idx: number) => {
    const draft = codeDrafts[idx];
    if (draft === undefined) return;
    const parsed = splitPhoneCountryAndNumber(contacts[idx]?.phone, DEFAULT_COUNTRY_CODE);
    const digits = draft.replace(/\D/g, '');
    const finalCode = digits ? `+${digits}` : DEFAULT_COUNTRY_CODE;
    if (parsed.number.length > 0) {
      const next = [...contacts];
      next[idx] = {
        ...next[idx],
        phone: formatPhoneWithCountryCode(finalCode, parsed.number, DEFAULT_COUNTRY_CODE)
      };
      onChange(next);
      setCodeDrafts((prev) => {
        const copy = { ...prev };
        delete copy[idx];
        return copy;
      });
    } else {
      setCodeDrafts((prev) => ({ ...prev, [idx]: finalCode }));
    }
  };

  const handleNumberChange = (idx: number, rawNumber: string) => {
    const digits = rawNumber.replace(/\D/g, '').slice(0, 15);
    const parsed = splitPhoneCountryAndNumber(contacts[idx]?.phone, DEFAULT_COUNTRY_CODE);
    const activeCode =
      codeDrafts[idx] && codeDrafts[idx].replace(/\D/g, '').length > 0
        ? codeDrafts[idx]
        : parsed.countryCode;
    const next = [...contacts];
    next[idx] = {
      ...next[idx],
      phone: formatPhoneWithCountryCode(activeCode, digits, DEFAULT_COUNTRY_CODE)
    };
    onChange(next);
  };

  const handleAddRow = () => {
    onChange([...contacts, { name: `Contact ${contacts.length + 1}`, phone: '' }]);
  };

  const handleRemoveRow = (idx: number) => {
    if (contacts.length <= 1) return;
    setCodeDrafts({});
    onChange(contacts.filter((_, i) => i !== idx));
  };

  const openContactPicker = async (idx: number) => {
    try {
      const existingPerm = await Contacts.getPermissionsAsync();
      let status = existingPerm.status;
      let canAskAgain = existingPerm.canAskAgain;

      if (status !== 'granted') {
        const requested = await Contacts.requestPermissionsAsync();
        status = requested.status;
        canAskAgain = requested.canAskAgain;
      }

      if (status !== 'granted') {
        Alert.alert(
          'Contacts Permission Needed',
          'Allow access to your contacts so you can pick a mobile number directly.',
          canAskAgain
            ? [{ text: 'OK' }]
            : [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Open Settings', onPress: () => Linking.openSettings() }
              ]
        );
        return;
      }

      setTargetRowIdx(idx);
      setSearchQuery('');
      setPickerVisible(true);
      setLoadingContacts(true);

      const { data } = await Contacts.getContactsAsync({
        fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers]
      });

      const options: DevicePhoneOption[] = [];
      const seen = new Set<string>();

      (data || []).forEach((person, pIdx) => {
        const personName = (person.name || '').trim() || 'Unnamed Contact';
        (person.phoneNumbers || []).forEach((phoneObj, nIdx) => {
          const rawNum = (phoneObj.number || '').trim();
          const normalized = normalizePhoneWithDefaultCountryCode(rawNum, DEFAULT_COUNTRY_CODE);
          if (!normalized) return;
          const dedupeKey = `${personName.toLowerCase()}::${normalized}`;
          if (seen.has(dedupeKey)) return;
          seen.add(dedupeKey);
          options.push({
            id: `${person.id || pIdx}-${phoneObj.id || nIdx}`,
            contactName: personName,
            label: (phoneObj.label || 'mobile').trim(),
            rawNumber: rawNum,
            normalizedNumber: normalized
          });
        });
      });

      options.sort((a, b) => a.contactName.localeCompare(b.contactName));
      setDevicePhones(options);
    } catch (error: any) {
      Alert.alert('Contacts Error', error?.message || 'Unable to load device contacts.');
      setPickerVisible(false);
    } finally {
      setLoadingContacts(false);
    }
  };

  const handleSelectDevicePhone = (option: DevicePhoneOption) => {
    const next = [...contacts];
    const currentRow = next[targetRowIdx] || { name: 'Primary', phone: '' };
    const trimmedLabel = (currentRow.name || '').trim();
    const shouldReplaceGenericLabel =
      !trimmedLabel || /^Contact \d+$/i.test(trimmedLabel);

    next[targetRowIdx] = {
      name: shouldReplaceGenericLabel ? option.contactName : trimmedLabel,
      phone: option.normalizedNumber
    };
    setCodeDrafts((prev) => {
      const copy = { ...prev };
      delete copy[targetRowIdx];
      return copy;
    });
    onChange(next);
    setPickerVisible(false);
  };

  const filteredDevicePhones = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return devicePhones;
    return devicePhones.filter(
      (item) =>
        item.contactName.toLowerCase().includes(q) ||
        item.normalizedNumber.toLowerCase().includes(q) ||
        item.rawNumber.toLowerCase().includes(q)
    );
  }, [devicePhones, searchQuery]);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionLabel}>{label}</Text>
        <TouchableOpacity style={styles.addBtn} onPress={handleAddRow}>
          <Plus size={14} color="#C62828" />
          <Text style={styles.addBtnText}>{addLabel}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.rowsWrapper}>
        {contacts.map((contact, idx) => {
          const parsed = splitPhoneCountryAndNumber(contact.phone, DEFAULT_COUNTRY_CODE);
          const displayedCode = codeDrafts[idx] !== undefined ? codeDrafts[idx] : parsed.countryCode;

          return (
            <View key={idx} style={styles.contactCardRow}>
              <View style={styles.topSubRow}>
                <TextInput
                  style={styles.labelInput}
                  value={contact.name}
                  onChangeText={(text) => handleLabelChange(idx, text)}
                  placeholder={labelPlaceholder}
                  placeholderTextColor="#94A3B8"
                />
                <TouchableOpacity
                  style={styles.pickContactBtn}
                  onPress={() => openContactPicker(idx)}
                  activeOpacity={0.75}
                >
                  <BookUser size={13} color="#C62828" />
                  <Text style={styles.pickContactText}>Contacts</Text>
                </TouchableOpacity>
                {contacts.length > 1 && (
                  <TouchableOpacity
                    style={styles.removeBtn}
                    onPress={() => handleRemoveRow(idx)}
                  >
                    <Trash2 size={15} color="#EF4444" />
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.phoneSubRow}>
                <TextInput
                  style={styles.codeInput}
                  value={displayedCode}
                  onChangeText={(text) => handleCountryCodeChange(idx, text)}
                  onBlur={() => handleCountryCodeBlur(idx)}
                  placeholder={DEFAULT_COUNTRY_CODE}
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  maxLength={5}
                />
                <TextInput
                  style={styles.numberInput}
                  value={parsed.number}
                  onChangeText={(text) => handleNumberChange(idx, text)}
                  placeholder={numberPlaceholder}
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                />
              </View>
            </View>
          );
        })}
      </View>

      <Modal
        visible={pickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Select From Contacts</Text>
                <Text style={styles.modalSub}>
                  Default country code {DEFAULT_COUNTRY_CODE} (India) is applied if missing
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setPickerVisible(false)}
                style={styles.closeBtn}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View style={styles.searchBar}>
              <Search size={15} color="#64748B" />
              <TextInput
                style={styles.searchInput}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search contact name or number..."
                placeholderTextColor="#94A3B8"
                autoCorrect={false}
              />
            </View>

            {loadingContacts ? (
              <View style={styles.emptyState}>
                <ActivityIndicator size="large" color="#C62828" />
                <Text style={styles.emptyText}>Loading device contacts...</Text>
              </View>
            ) : (
              <FlatList
                data={filteredDevicePhones}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                style={styles.list}
                ListEmptyComponent={
                  <View style={styles.emptyState}>
                    <Text style={styles.emptyText}>
                      {searchQuery
                        ? 'No contacts match your search.'
                        : 'No contacts with phone numbers found on this device.'}
                    </Text>
                  </View>
                }
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.deviceRow}
                    onPress={() => handleSelectDevicePhone(item)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.avatarCircle}>
                      <Text style={styles.avatarLetter}>
                        {(item.contactName[0] || '#').toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.deviceInfo}>
                      <Text style={styles.deviceName} numberOfLines={1}>
                        {item.contactName}
                      </Text>
                      <Text style={styles.devicePhone}>
                        {item.normalizedNumber}{' '}
                        <Text style={styles.devicePhoneType}>({item.label})</Text>
                      </Text>
                    </View>
                    <View style={styles.selectPill}>
                      <Text style={styles.selectPillText}>Select</Text>
                    </View>
                  </TouchableOpacity>
                )}
              />
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 14
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155'
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#FEF2F2'
  },
  addBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#C62828'
  },
  rowsWrapper: {
    gap: 8
  },
  contactCardRow: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    gap: 8
  },
  topSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  labelInput: {
    flex: 1,
    height: 36,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 10,
    backgroundColor: '#FFFFFF',
    fontSize: 12,
    color: '#1E293B'
  },
  pickContactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FFF5F5'
  },
  pickContactText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#C62828'
  },
  removeBtn: {
    width: 32,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: '#FEF2F2'
  },
  phoneSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  codeInput: {
    width: 68,
    height: 38,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B'
  },
  numberInput: {
    flex: 1,
    height: 38,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 10,
    backgroundColor: '#FFFFFF',
    fontSize: 13,
    color: '#1E293B'
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end'
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '82%',
    minHeight: '55%',
    padding: 16
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A'
  },
  modalSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2
  },
  closeBtn: {
    padding: 4
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 40,
    backgroundColor: '#F8FAFC',
    marginBottom: 10
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A'
  },
  list: {
    flex: 1
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    gap: 10
  },
  emptyText: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center'
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarLetter: {
    fontSize: 14,
    fontWeight: '800',
    color: '#C62828'
  },
  deviceInfo: {
    flex: 1
  },
  deviceName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A'
  },
  devicePhone: {
    fontSize: 12,
    fontWeight: '600',
    color: '#C62828',
    marginTop: 1
  },
  devicePhoneType: {
    fontSize: 11,
    fontWeight: '400',
    color: '#64748B'
  },
  selectPill: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5
  },
  selectPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#C62828'
  }
});
