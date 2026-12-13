import React from 'react';

interface ThaliIconProps {
  size?: number;
  className?: string;
  title?: string;
}

/**
 * Custom SVG icon representing a traditional South Indian Thali / Thirumangalyam
 * (sacred yellow cord with golden Thali pendant), used to mark Muhurtham dates.
 */
export const ThaliIcon: React.FC<ThaliIconProps> = ({
  size = 15,
  className = '',
  title = 'Subha Muhurtham'
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block shrink-0 ${className}`}
      aria-label={title}
    >
      {title ? <title>{title}</title> : null}
      {/* Sacred turmeric cord (Manjal Kayiru) */}
      <path
        d="M4 4.5C5.5 11 8.5 13.5 12 13.5C15.5 13.5 18.5 11 20 4.5"
        stroke="#D97706"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      {/* Side auspicious gold beads (Gundu) */}
      <circle cx="8.2" cy="14.2" r="1.6" fill="#F59E0B" stroke="#92400E" strokeWidth="0.8" />
      <circle cx="15.8" cy="14.2" r="1.6" fill="#F59E0B" stroke="#92400E" strokeWidth="0.8" />
      {/* Central Thali / Thirumangalyam pendant */}
      <path
        d="M12 12.2C10.1 12.2 9 13.7 9 15.8C9 18.4 10.4 20.6 12 21.5C13.6 20.6 15 18.4 15 15.8C15 13.7 13.9 12.2 12 12.2Z"
        fill="#FBBF24"
        stroke="#92400E"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Traditional kumkum / sacred center motif */}
      <circle cx="12" cy="16.4" r="1.15" fill="#B91C1C" />
    </svg>
  );
};
