import React, { useState } from 'react';
import {
  formatCityInput,
  getCitySuggestions,
  hasSavedCity,
  normalizeCity
} from '@buttercup/shared';

interface CityAutocompleteInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  cities: string[];
  label?: string;
  placeholder?: string;
  required?: boolean;
}

export const CityAutocompleteInput: React.FC<CityAutocompleteInputProps> = ({
  value,
  onChange,
  cities,
  label = 'City *',
  placeholder = 'e.g. ERODE, MUMBAI',
  required = true
}) => {
  const [showSuggestions, setShowSuggestions] = useState(false);

  const normalizedInput = normalizeCity(value);
  const suggestions = getCitySuggestions(cities, value);
  const isNewCity = Boolean(normalizedInput) && !hasSavedCity(cities, normalizedInput);

  return (
    <div className="relative">
      <label className="block text-xs font-medium text-[#222222] mb-1">
        {label}
      </label>
      <input
        type="text"
        required={required}
        value={value}
        onFocus={() => setShowSuggestions(true)}
        onBlur={() => setShowSuggestions(false)}
        onChange={(e) => {
          onChange(formatCityInput(e.target.value));
          setShowSuggestions(true);
        }}
        placeholder={placeholder}
        className="w-full px-3 py-1.5 border border-[#E5E7EB] text-xs font-mono uppercase rounded-sm focus:outline-none focus:border-[#C62828]"
      />

      {showSuggestions && (suggestions.length > 0 || isNewCity) && (
        <div className="absolute z-20 w-full mt-1 bg-white border border-[#E5E7EB] rounded-sm shadow-md max-h-40 overflow-y-auto">
          {suggestions.map((c) => (
            <button
              key={c}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(c);
                setShowSuggestions(false);
              }}
              className="w-full text-left px-3 py-1.5 text-xs text-[#222222] hover:bg-[#FEF2F2] hover:text-[#C62828] border-b border-gray-50 last:border-none flex justify-between items-center"
            >
              <span className="font-mono font-medium">{c}</span>
              <span className="text-[10px] text-gray-400">Saved</span>
            </button>
          ))}
          {isNewCity && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(normalizedInput);
                setShowSuggestions(false);
              }}
              className="w-full text-left px-3 py-1.5 text-xs bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7] flex justify-between items-center"
            >
              <span className="font-mono font-semibold">{normalizedInput}</span>
              <span className="text-[10px] font-medium">New (auto-saves)</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
