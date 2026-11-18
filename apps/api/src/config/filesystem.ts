/**
 * Disk driver configuration — backend only.
 *
 * Runtime default disk is resolved dynamically via ConfigService ('app.storage.disk').
 * All upload configs (fieldName, prefix, constraints, per-context disk override)
 * live in: packages/shared/src/upload-configs.ts -> UPLOAD_CONFIGS
 */
import { UPLOAD_CONFIGS } from '@ahansk/shared';
export { UPLOAD_CONFIGS };
export type { UploadContext } from '@ahansk/shared';

export type DiskDriver = 'local' | 's3';

/** Fallback driver constant when ConfigService does not define app.storage.disk. */
export const DEFAULT_DISK: DiskDriver = 'local';
