import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  Modal,
  TouchableOpacity,
  ActivityIndicator
} from 'react-native';
import { CheckCircle2, AlertCircle } from 'lucide-react-native';
import { colors } from '../theme/colors';

export interface PaymentVerificationModalState {
  phase: 'checking' | 'success' | 'error';
  eventName?: string;
  message: string;
}

interface PaymentVerificationModalProps {
  state: PaymentVerificationModalState | null;
  onClose: () => void;
}

export const PaymentVerificationModal: React.FC<PaymentVerificationModalProps> = ({
  state,
  onClose
}) => {
  if (!state) return null;

  return (
    <Modal
      visible={!!state}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (state.phase !== 'checking') onClose();
      }}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View
            style={[
              styles.iconCircle,
              state.phase === 'checking' && styles.iconChecking,
              state.phase === 'success' && styles.iconSuccess,
              state.phase === 'error' && styles.iconError
            ]}
          >
            {state.phase === 'checking' && (
              <ActivityIndicator size="small" color="#D97706" />
            )}
            {state.phase === 'success' && (
              <CheckCircle2 size={22} color="#047857" />
            )}
            {state.phase === 'error' && (
              <AlertCircle size={22} color={colors.primary} />
            )}
          </View>

          {state.eventName ? (
            <Text style={styles.eventTitle} numberOfLines={1}>
              {state.eventName}
            </Text>
          ) : null}

          <Text
            style={[
              styles.message,
              state.phase === 'success' && { color: '#065F46' },
              state.phase === 'error' && { color: colors.primary }
            ]}
          >
            {state.message}
          </Text>

          {state.phase !== 'checking' && (
            <TouchableOpacity
              style={[
                styles.okBtn,
                state.phase === 'success'
                  ? { backgroundColor: '#047857' }
                  : { backgroundColor: colors.primary }
              ]}
              onPress={onClose}
              activeOpacity={0.8}
            >
              <Text style={styles.okBtnText}>OK</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24
  },
  card: {
    width: '100%',
    maxWidth: 300,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    gap: 10,
    elevation: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1
  },
  iconChecking: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A'
  },
  iconSuccess: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0'
  },
  iconError: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA'
  },
  eventTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4
  },
  message: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 18
  },
  okBtn: {
    marginTop: 4,
    width: '100%',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center'
  },
  okBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800'
  }
});
