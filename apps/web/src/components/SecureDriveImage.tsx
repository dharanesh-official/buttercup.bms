import React, { useEffect, useState } from 'react';
import { DriveUploadKind } from '@buttercup/shared';
import { getSignedDriveUrl } from '../lib/driveClient';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface SecureDriveImageProps {
  kind: DriveUploadKind;
  recordId: string;
  alt: string;
  className?: string;
  fallbackText?: string;
}

export const SecureDriveImage: React.FC<SecureDriveImageProps> = ({
  kind,
  recordId,
  alt,
  className = 'w-full h-auto object-contain',
  fallbackText = 'Unable to load image'
}) => {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    getSignedDriveUrl(kind, recordId, false)
      .then((url) => {
        if (active) {
          setSrc(url);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : fallbackText);
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [kind, recordId, retryCount, fallbackText]);

  if (loading) {
    return (
      <div className="w-full min-h-[120px] bg-gray-100 animate-pulse flex items-center justify-center text-[11px] text-[#6B7280]">
        Loading from Drive...
      </div>
    );
  }

  if (error || !src) {
    return (
      <div className="w-full min-h-[120px] bg-gray-50 border border-dashed border-gray-300 p-3 flex flex-col items-center justify-center gap-1.5 text-center">
        <AlertCircle className="w-4 h-4 text-[#C62828]" />
        <span className="text-[11px] text-[#6B7280]">{error || fallbackText}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setRetryCount((c) => c + 1);
          }}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C62828] hover:underline"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      loading="lazy"
      onError={() => {
        setError('Preview expired or could not load');
      }}
    />
  );
};
