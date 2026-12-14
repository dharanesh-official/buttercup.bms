import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { AlertTriangle, XCircle } from 'lucide-react-native';
import { colors } from '../theme/colors';

interface CircularUploadProgressProps {
  progress: number;
  label?: string;
  warningText?: string;
  onConfirmCancel?: () => void;
  blocking?: boolean;
  cancelPromptOpen?: boolean;
  onCancelPromptChange?: (open: boolean) => void;
}

export const UPLOAD_DO_NOT_CLOSE_WARNING =
  'Please do not refresh or close this page until the upload is complete.';

/**
 * Circular loading spinner + determinate percentage progress ring with warning banner,
 * full-screen interaction lock, and cancel confirmation prompt.
 */
export const CircularUploadProgress: React.FC<CircularUploadProgressProps> = ({
  progress,
  label = 'Uploading securely to Google Drive...',
  warningText = UPLOAD_DO_NOT_CLOSE_WARNING,
  onConfirmCancel,
  blocking = true,
  cancelPromptOpen,
  onCancelPromptChange
}) => {
  const [internalConfirm, setInternalConfirm] = useState(false);
  const confirmingCancel =
    cancelPromptOpen !== undefined ? cancelPromptOpen : internalConfirm;

  const setConfirmingCancel = (open: boolean) => {
    setInternalConfirm(open);
    onCancelPromptChange?.(open);
  };

  const spinAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 1100,
        easing: Easing.linear,
        useNativeDriver: true
      })
    );
    loop.start();
    return () => loop.stop();
  }, [spinAnim]);

  const spin = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg']
  });

  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const size = 80;
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  const card = (
    <View style={blocking ? styles.blockingCard : styles.card}>
      <View style={styles.centerBlock}>
        <View style={styles.circleWrap}>
          <Animated.View style={[styles.spinnerRing, { transform: [{ rotate: spin }] }]} />
          <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke="#E5E7EB"
              strokeWidth={strokeWidth}
              fill="none"
            />
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke={colors.primary}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              fill="none"
            />
          </Svg>
          <Text style={styles.percentText}>{clamped}%</Text>
        </View>

        <View style={styles.textCol}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.subText}>
            {clamped >= 100
              ? 'Finalizing upload...'
              : `Upload progress: ${clamped}%`}
          </Text>
        </View>
      </View>

      <View style={styles.warningBox}>
        <AlertTriangle size={15} color="#B45309" style={{ marginTop: 1 }} />
        <Text style={styles.warningText}>{warningText}</Text>
      </View>

      {onConfirmCancel ? (
        confirmingCancel ? (
          <View style={styles.confirmBox}>
            <Text style={styles.confirmTitle}>
              Are you sure you want to cancel this upload? Any partial progress will be lost.
            </Text>
            <View style={styles.confirmBtnsRow}>
              <TouchableOpacity
                style={styles.keepBtn}
                onPress={() => setConfirmingCancel(false)}
              >
                <Text style={styles.keepBtnText}>Continue Upload</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.abortBtn}
                onPress={() => {
                  setConfirmingCancel(false);
                  onConfirmCancel();
                }}
              >
                <Text style={styles.abortBtnText}>Yes, Cancel Upload</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.cancelUploadBtn}
            onPress={() => setConfirmingCancel(true)}
          >
            <XCircle size={14} color={colors.primary} />
            <Text style={styles.cancelUploadBtnText}>Cancel Upload</Text>
          </TouchableOpacity>
        )
      ) : null}
    </View>
  );

  if (!blocking) {
    return card;
  }

  return (
    <View style={styles.blockingBackdrop} pointerEvents="auto">
      {card}
    </View>
  );
};

const styles = StyleSheet.create({
  blockingBackdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 999,
    elevation: 24,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20
  },
  blockingCard: {
    width: '100%',
    maxWidth: 360,
    padding: 18,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12
  },
  card: {
    marginTop: 10,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10
  },
  centerBlock: {
    alignItems: 'center',
    gap: 10
  },
  circleWrap: {
    width: 80,
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative'
  },
  spinnerRing: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 2,
    borderColor: '#FEE2E2',
    borderTopColor: colors.primary
  },
  percentText: {
    position: 'absolute',
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary
  },
  textCol: {
    alignItems: 'center',
    gap: 2
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center'
  },
  subText: {
    fontSize: 11,
    color: colors.textSecondary,
    textAlign: 'center'
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D'
  },
  warningText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: '#92400E',
    lineHeight: 15
  },
  cancelUploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    alignSelf: 'center'
  },
  cancelUploadBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary
  },
  confirmBox: {
    padding: 10,
    borderRadius: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 10
  },
  confirmTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#991B1B',
    lineHeight: 16,
    textAlign: 'center'
  },
  confirmBtnsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8
  },
  keepBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border
  },
  keepBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary
  },
  abortBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
    backgroundColor: colors.primary
  },
  abortBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF'
  }
});
