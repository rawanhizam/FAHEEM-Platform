import React from 'react';

export const FAHEEM_OFFICIAL_LOGO_URL =
  '/assets/aistudio/file_0000000053b882088a0d401a53839f57_a06ee953.png';

export const FAHEEM_APP_ICON_URL = '/pwa-192x192.png';

export type BrandLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';

interface BrandLogoProps {
  size?: BrandLogoSize;
  className?: string;
  alt?: string;
  framed?: boolean;
}

const SIZE_CLASSES: Record<BrandLogoSize, string> = {
  xs: 'w-8 h-8 rounded-lg p-0.5',
  sm: 'w-10 h-10 rounded-xl p-0.5',
  md: 'w-11 h-11 rounded-xl p-0.5',
  lg: 'w-16 h-16 rounded-2xl p-1',
  xl: 'w-20 h-20 rounded-2xl p-1.5',
  hero: 'w-24 h-24 sm:w-28 sm:h-28 rounded-3xl p-2',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  className = '',
  alt = 'الشعار الرسمي لمنصة فَهيم | FAHEEM AI',
  framed = true,
}) => {
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 overflow-hidden select-none ${
        framed ? 'faheem-logo-frame' : ''
      } ${SIZE_CLASSES[size]} ${className}`.trim()}
    >
      <img
        src={FAHEEM_OFFICIAL_LOGO_URL}
        alt={alt}
        className="w-full h-full object-contain"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    </span>
  );
};
