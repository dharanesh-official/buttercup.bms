import React, { useEffect, useState } from 'react';
import { ContactEntry, DEFAULT_COUNTRY_CODE, formatPhoneWithCountryCode, splitPhoneCountryAndNumber } from '@buttercup/shared';
import { Plus, Trash2 } from 'lucide-react';

interface PhoneContactsFieldProps {
  label: string;
  contacts: ContactEntry[];
  onChange: (next: ContactEntry[]) => void;
  addLabel?: string;
  labelPlaceholder?: string;
  numberPlaceholder?: string;
  required?: boolean;
}

const sanitizeCountryCodeInput = (raw: string): string => {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (raw.startsWith('+')) {
    return `+${digits}`;
  }
  return digits ? `+${digits}` : '';
};

export const PhoneContactsField: React.FC<PhoneContactsFieldProps> = ({
  label,
  contacts,
  onChange,
  addLabel = 'Add Number',
  labelPlaceholder = 'Label (e.g. Primary, Office)',
  numberPlaceholder = '9876543210',
  required = true
}) => {
  const [codeDrafts, setCodeDrafts] = useState<Record<number, string>>({});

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

  return (
    <div className="space-y-2 bg-[#F8FAFC] p-2.5 border border-[#E5E7EB] rounded-lg">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-semibold text-[#222222]">{label}</label>
        <button
          type="button"
          onClick={handleAddRow}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C62828] hover:underline"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{addLabel}</span>
        </button>
      </div>

      <div className="space-y-2">
        {contacts.map((contact, idx) => {
          const parsed = splitPhoneCountryAndNumber(contact.phone, DEFAULT_COUNTRY_CODE);
          const displayedCode = codeDrafts[idx] !== undefined ? codeDrafts[idx] : parsed.countryCode;
          return (
            <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
              <div className="col-span-4">
                <input
                  type="text"
                  required={required}
                  value={contact.name}
                  onChange={(e) => handleLabelChange(idx, e.target.value)}
                  placeholder={labelPlaceholder}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#E5E7EB] text-xs rounded-md focus:outline-none focus:border-[#C62828]"
                />
              </div>
              <div className="col-span-2">
                <input
                  type="text"
                  aria-label="Country calling code"
                  value={displayedCode}
                  onChange={(e) => handleCountryCodeChange(idx, e.target.value)}
                  onBlur={() => handleCountryCodeBlur(idx)}
                  placeholder={DEFAULT_COUNTRY_CODE}
                  maxLength={5}
                  className="w-full px-2 py-1.5 bg-white border border-[#E5E7EB] text-xs font-semibold text-center text-[#1E293B] rounded-md focus:outline-none focus:border-[#C62828]"
                />
              </div>
              <div className={contacts.length > 1 ? 'col-span-5' : 'col-span-6'}>
                <input
                  type="tel"
                  required={required}
                  value={parsed.number}
                  onChange={(e) => handleNumberChange(idx, e.target.value)}
                  placeholder={numberPlaceholder}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#E5E7EB] text-xs rounded-md focus:outline-none focus:border-[#C62828]"
                />
              </div>
              {contacts.length > 1 && (
                <div className="col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleRemoveRow(idx)}
                    className="p-1 text-gray-400 hover:text-[#C62828]"
                    title="Remove contact"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
