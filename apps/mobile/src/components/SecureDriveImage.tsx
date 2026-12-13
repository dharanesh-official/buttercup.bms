import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageStyle,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { DriveUploadKind } from '@buttercup/shared';
import { getMobileSignedDriveUrl } from '../lib/driveClient';
import { colors } from '../theme/colors';

interface SecureDriveImageProps {
  kind: DriveUploadKind;
  recordId: string;
  aspectRatio?: number;
  style?: StyleProp<ImageStyle>;
  resizeMode?: 'contain' | 'cover';
}

export const SecureDriveImage: React.FC<SecureDriveImageProps> = ({
  kind,
  recordId,
  aspectRatio,
  style,
  resizeMode = 'contain'
}) => {
  const [uri, setUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    getMobileSignedDriveUrl(kind, recordId, false)
      .then((signedUrl) => {
        if (active) {
          setUri(signedUrl);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load image');
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [kind, recordId, retryCount]);

  if (loading) {
    return (
      <View style={[styles.placeholder, aspectRatio ? { aspectRatio } : { height: 180 }]}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.placeholderText}>Loading from Google Drive...</Text>
      </View>
    );
  }

  if (error || !uri) {
    return (
      <View style={[styles.placeholder, { height: 140 }]}>
        <Text style={styles.errorText}>{error || 'Failed to load image'}</Text>
        <TouchableOpacity
          style={styles.retryBtn}
          onPress={() => setRetryCount((c) => c + 1)}
        >
          <Text style={styles.retryText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <Image
      source={{ uri }}
      style={[
        aspectRatio ? { width: '100%', aspectRatio } : { width: '100%', height: 220 },
        style
      ]}
      resizeMode={resizeMode}
      onError={() => setError('Preview expired or could not load.')}
    />
  );
};

const styles = StyleSheet.create({
  placeholder: {
    width: '100%',
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    padding: 12
  },
  placeholderText: {
    fontSize: 11,
    color: colors.textSecondary
  },
  errorText: {
    fontSize: 11,
    color: colors.primary,
    textAlign: 'center'
  },
  retryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border
  },
  retryText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary
  }
});
