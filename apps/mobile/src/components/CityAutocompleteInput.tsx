import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ScrollView
} from 'react-native';
import {
  formatCityInput,
  getCitySuggestions,
  hasSavedCity,
  normalizeCity
} from '@buttercup/shared';
import { colors } from '../theme/colors';

interface CityAutocompleteInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  cities: string[];
  label?: string;
  placeholder?: string;
}

export const CityAutocompleteInput: React.FC<CityAutocompleteInputProps> = ({
  value,
  onChange,
  cities,
  label = 'City *',
  placeholder = 'e.g. ERODE, MUMBAI'
}) => {
  const [showSuggestions, setShowSuggestions] = useState(false);

  const normalizedInput = normalizeCity(value);
  const suggestions = getCitySuggestions(cities, value);
  const isNewCity = Boolean(normalizedInput) && !hasSavedCity(cities, normalizedInput);

  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        autoCapitalize="characters"
        autoCorrect={false}
        value={value}
        onFocus={() => setShowSuggestions(true)}
        onBlur={() => setShowSuggestions(false)}
        onChangeText={(text) => {
          onChange(formatCityInput(text));
          setShowSuggestions(true);
        }}
      />

      {showSuggestions && (suggestions.length > 0 || isNewCity) && (
        <View style={styles.dropdown}>
          <ScrollView
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            style={styles.dropdownScroll}
          >
            {suggestions.map((c, idx) => (
              <TouchableOpacity
                key={c}
                style={[
                  styles.optionRow,
                  idx === suggestions.length - 1 && !isNewCity && styles.optionRowLast
                ]}
                onPress={() => {
                  onChange(c);
                  setShowSuggestions(false);
                }}
              >
                <Text style={styles.optionText}>{c}</Text>
                <Text style={styles.savedBadge}>Saved</Text>
              </TouchableOpacity>
            ))}

            {isNewCity && (
              <TouchableOpacity
                style={[styles.optionRow, styles.newOptionRow, styles.optionRowLast]}
                onPress={() => {
                  onChange(normalizedInput);
                  setShowSuggestions(false);
                }}
              >
                <Text style={styles.newOptionText}>{normalizedInput}</Text>
                <Text style={styles.newBadge}>New (auto-saves)</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginTop: 8
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: 4
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    backgroundColor: '#FFFFFF'
  },
  dropdown: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden'
  },
  dropdownScroll: {
    maxHeight: 150
  },
  optionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  optionRowLast: {
    borderBottomWidth: 0
  },
  optionText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary
  },
  savedBadge: {
    fontSize: 10,
    color: colors.textMuted
  },
  newOptionRow: {
    backgroundColor: '#FFFBEB'
  },
  newOptionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E'
  },
  newBadge: {
    fontSize: 10,
    fontWeight: '600',
    color: '#92400E'
  }
});
