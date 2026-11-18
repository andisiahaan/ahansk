import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs/promises';
import * as syncFs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import type { StorageDriver, UploadedFile } from '../storage.service';
import type { UploadContext } from '../../../config/filesystem';
import { UPLOAD_CONFIGS } from '../../../config/filesystem';

function resolveStorageBasePath(configuredPath = 'storage'): string {
  if (path.isAbsolute(configuredPath)) {
    return configuredPath;
  }
  // Traverse upward to locate the monorepo root (marked by pnpm-workspace.yaml)
  let cur = __dirname;
  while (cur !== path.dirname(cur)) {
    if (syncFs.existsSync(path.join(cur, 'pnpm-workspace.yaml'))) {
      return path.resolve(cur, configuredPath);
    }
    cur = path.dirname(cur);
  }
  cur = process.cwd();
  while (cur !== path.dirname(cur)) {
    if (syncFs.existsSync(path.join(cur, 'pnpm-workspace.yaml'))) {
      return path.resolve(cur, configuredPath);
    }
    cur = path.dirname(cur);
  }
  return path.resolve(process.cwd(), configuredPath);
}

@Injectable()
export class LocalDriver implements StorageDriver {
  private readonly _basePath: string;

  constructor(private readonly config: ConfigService) {
    const configured =
      this.config.get<string>('app.storage.local.path') ||
      this.config.get<string>('app.storage.localPath') ||
      'storage';
    this._basePath = resolveStorageBasePath(configured);
  }

  get basePath(): string {
    return this._basePath;
  }

  async upload(file: UploadedFile, context: UploadContext): Promise<string> {
    const { prefix } = UPLOAD_CONFIGS[context];
    const ext = path.extname(file.originalname).toLowerCase();
    const filename = `${crypto.randomBytes(16).toString('hex')}${ext}`;
    const dir = path.join(this._basePath, prefix);

    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, filename), file.buffer);

    return `${prefix}/${filename}`;
  }

  private resolveSafePath(filePath: string): string {
    const cleanPath = filePath.replace(/^\/+/, '').replace(/\\/g, '/');
    const resolved = path.resolve(this._basePath, cleanPath);
    const baseWithSep = this._basePath.endsWith(path.sep)
      ? this._basePath
      : `${this._basePath}${path.sep}`;
    if (!resolved.startsWith(baseWithSep)) {
      throw new Error('Invalid storage file path');
    }
    return resolved;
  }

  async delete(filePath: string): Promise<void> {
    const safePath = this.resolveSafePath(filePath);
    await fs.rm(safePath, { force: true });
  }
}
