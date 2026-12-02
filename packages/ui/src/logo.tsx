import { getBrandIconUrl } from './favicon';

interface LogoProps {
  /** URL of the frontend root — icon.png is always at {frontendUrl}/icon.png */
  frontendUrl?: string;
  /** Width in px */
  width?: number;
  /** Height in px */
  height?: number;
  /** Alt text */
  alt?: string;
  className?: string;
}

/**
 * Brand logo component — always serves from web root /icon.png.
 * SSOT: icon.png lives only in apps/web/public/icon.png
 * Web, app, and admin consume the same asset via absolute URL.
 */
export function Logo({
  frontendUrl,
  width = 140,
  height = 36,
  alt = 'Logo',
  className = '',
}: LogoProps) {
  const src = getBrandIconUrl(frontendUrl);

  return (
    <img
      src={src}
      alt={alt}
      style={{ height, width: 'auto', maxWidth: width || '100%' }}
      className={`object-contain ${className}`.trim()}
    />
  );
}
