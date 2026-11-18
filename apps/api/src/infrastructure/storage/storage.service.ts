import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LocalDriver } from './drivers/local.driver';
import { S3Driver } from './drivers/s3.driver';
import { UPLOAD_CONFIGS, DEFAULT_DISK } from '../../config/filesystem';
import type { UploadContext, DiskDriver } from '../../config/filesystem';
import type { UploadConfig } from '@ahansk/shared';

export interface UploadedFile {
  fieldname: string;
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
}

export interface UploadOptions {
  disk?: DiskDriver;
}

export interface StoragePathOptions {
  context?: UploadContext;
  disk?: DiskDriver;
}

export interface StorageDriver {
  upload(file: UploadedFile, context: UploadContext): Promise<string>;
  delete(filePath: string): Promise<void>;
}

@Injectable()
export class StorageService {
  constructor(
    private readonly config: ConfigService,
    private readonly localDriver: LocalDriver,
    private readonly s3Driver: S3Driver,
  ) {}

  get defaultDisk(): DiskDriver {
    return this.config.get<DiskDriver>('app.storage.disk', DEFAULT_DISK);
  }

  /**
   * Infer upload context from a relative storage path using the longest matching prefix.
   */
  resolveContextFromPath(filePath: string): UploadContext | undefined {
    const cleanPath = filePath.replace(/^\/+/, '');
    const entries = Object.entries(UPLOAD_CONFIGS) as Array<
      [UploadContext, UploadConfig]
    >;

    let matchedContext: UploadContext | undefined;
    let longestPrefixLen = -1;

    for (const [context, cfg] of entries) {
      const prefix = cfg.prefix.replace(/^\/+|\/+$/g, '');
      const matches =
        cleanPath === prefix || cleanPath.startsWith(`${prefix}/`);
      if (matches && prefix.length > longestPrefixLen) {
        matchedContext = context;
        longestPrefixLen = prefix.length;
      }
    }

    return matchedContext;
  }

  /**
   * Resolve target disk by priority:
   * 1. Explicit diskOverride from caller
   * 2. Per-context override in UPLOAD_CONFIGS[context].disk
   * 3. Global app.storage.disk from ConfigService
   */
  resolveDisk(context: UploadContext, diskOverride?: DiskDriver): DiskDriver {
    if (diskOverride) return diskOverride;
    const contextDisk = (UPLOAD_CONFIGS[context] as { disk?: DiskDriver }).disk;
    if (contextDisk) return contextDisk;
    return this.defaultDisk;
  }

  /**
   * Resolve target disk from a relative file path (inferring context if matched).
   */
  resolveDiskByPath(filePath: string, diskOverride?: DiskDriver): DiskDriver {
    if (diskOverride) return diskOverride;
    const context = this.resolveContextFromPath(filePath);
    if (context) return this.resolveDisk(context);
    return this.defaultDisk;
  }

  private resolveDriver(
    context: UploadContext,
    diskOverride?: DiskDriver,
  ): StorageDriver {
    const disk = this.resolveDisk(context, diskOverride);
    return disk === 's3' ? this.s3Driver : this.localDriver;
  }

  private parseOptions(
    diskOrOptions?: DiskDriver | StoragePathOptions,
  ): StoragePathOptions {
    if (!diskOrOptions) return {};
    if (typeof diskOrOptions === 'string') return { disk: diskOrOptions };
    return diskOrOptions;
  }

  private isExternalOrEmpty(filePath: string): boolean {
    return (
      filePath === '' ||
      filePath.startsWith('http://') ||
      filePath.startsWith('https://') ||
      filePath.startsWith('data:')
    );
  }

  private buildS3FallbackUrl(cleanPath: string): string {
    const endpoint = this.config.get<string>('app.storage.s3.endpoint', '');
    const bucket = this.config.get<string>('app.storage.s3.bucket', '');
    const usePathStyle = this.config.get<boolean>(
      'app.storage.s3.usePathStyle',
      true,
    );

    if (!usePathStyle && endpoint) {
      try {
        const parsed = new URL(endpoint);
        const basePath = parsed.pathname.replace(/\/+$/, '');
        return `${parsed.protocol}//${bucket}.${parsed.host}${basePath}/${cleanPath}`;
      } catch {
        // Fall back to path-style formatting if endpoint is not a full URL
      }
    }

    return `${endpoint.replace(/\/+$/, '')}/${bucket}/${cleanPath}`;
  }

  /**
   * Upload file to storage (local or s3) and return relative DB path.
   */
  async upload(
    file: UploadedFile,
    context: UploadContext,
    options?: UploadOptions,
  ): Promise<string> {
    return this.resolveDriver(context, options?.disk).upload(file, context);
  }

  /**
   * Build full public URL for a stored relative path.
   * External URLs and data URIs are returned untouched.
   */
  getUrl(
    filePath: string,
    diskOrOptions?: DiskDriver | StoragePathOptions,
  ): string;
  getUrl(
    filePath: null | undefined,
    diskOrOptions?: DiskDriver | StoragePathOptions,
  ): null;
  getUrl(
    filePath: string | null | undefined,
    diskOrOptions?: DiskDriver | StoragePathOptions,
  ): string | null;
  getUrl(
    filePath: string | null | undefined,
    diskOrOptions?: DiskDriver | StoragePathOptions,
  ): string | null {
    if (filePath === null || filePath === undefined) return null;
    if (this.isExternalOrEmpty(filePath)) return filePath;

    const { context, disk: diskOverride } = this.parseOptions(diskOrOptions);
    const cleanPath = filePath.replace(/^\/+/, '');
    const disk = context
      ? this.resolveDisk(context, diskOverride)
      : this.resolveDiskByPath(cleanPath, diskOverride);

    if (disk === 's3') {
      const s3PublicUrl = this.config.get<string>('app.storage.s3.publicUrl');
      if (s3PublicUrl) {
        return `${s3PublicUrl.replace(/\/+$/, '')}/${cleanPath}`;
      }
      return this.buildS3FallbackUrl(cleanPath);
    }

    const localPublicUrl = this.config.get<string>(
      'app.storage.local.publicUrl',
      'http://ahansk.test/storage',
    );
    return `${localPublicUrl.replace(/\/+$/, '')}/${cleanPath}`;
  }

  /**
   * Delete file from resolved storage driver.
   * Ignores empty strings and external URLs (e.g. OAuth avatars).
   */
  async delete(
    filePath: string,
    diskOrOptions?: DiskDriver | StoragePathOptions,
  ): Promise<void> {
    if (!filePath || this.isExternalOrEmpty(filePath)) return;

    const { context, disk: diskOverride } = this.parseOptions(diskOrOptions);
    const cleanPath = filePath.replace(/^\/+/, '');
    const disk = context
      ? this.resolveDisk(context, diskOverride)
      : this.resolveDiskByPath(cleanPath, diskOverride);

    if (disk === 's3') {
      await this.s3Driver.delete(cleanPath);
      return;
    }

    await this.localDriver.delete(cleanPath);
  }
}
