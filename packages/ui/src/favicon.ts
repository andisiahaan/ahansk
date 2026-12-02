const BRAND_ICON_PATH = '/icon.png';

/**
 * Normalizes the frontend base URL and returns the canonical brand icon URL
 * served from apps/web/public/icon.png.
 */
export function getBrandIconUrl(frontendUrl?: string): string {
  const rawBase = frontendUrl ?? process.env.NEXT_PUBLIC_FRONTEND_URL ?? '';
  const base = rawBase.replace(/\/+$/, '');
  return `${base}${BRAND_ICON_PATH}`;
}

/**
 * Returns Next.js Metadata icons config pointing to the web app's icon.png.
 * SSOT: icon.png lives in apps/web/public/icon.png
 *
 * Usage in layout.tsx:
 *   import { getBrandIcons } from '@ahansk/ui';
 *   export const metadata: Metadata = {
 *     ...getBrandIcons(process.env.NEXT_PUBLIC_FRONTEND_URL),
 *   };
 */
export function getBrandIcons(frontendUrl?: string) {
  const iconUrl = getBrandIconUrl(frontendUrl);

  return {
    icons: {
      icon: [{ url: iconUrl, type: 'image/png' }],
      shortcut: [{ url: iconUrl, type: 'image/png' }],
      apple: [{ url: iconUrl, type: 'image/png' }],
    },
  };
}

/**
 * Returns the canonical favicon URL.
 */
export function getFaviconUrl(frontendUrl?: string): string {
  return getBrandIconUrl(frontendUrl);
}
