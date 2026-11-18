import { Controller, Get, Param, Res, NotFoundException } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import type { Response } from 'express';
import * as path from 'path';
import * as fs from 'fs/promises';
import { LocalDriver } from './drivers/local.driver';
import { S3Driver } from './drivers/s3.driver';
import { StorageService } from './storage.service';

function sanitizeStorageKey(rawPath: string | string[]): string {
  const raw = Array.isArray(rawPath) ? rawPath.join('/') : rawPath;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    throw new NotFoundException('File not found');
  }

  const segments = decoded
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0);

  if (
    segments.length === 0 ||
    segments.some(
      (segment) =>
        segment === '.' || segment === '..' || segment.includes('\0'),
    )
  ) {
    throw new NotFoundException('File not found');
  }

  return segments.join('/');
}

@Controller('storage')
export class StorageController {
  constructor(
    private readonly storage: StorageService,
    private readonly localDriver: LocalDriver,
    private readonly s3Driver: S3Driver,
  ) {}

  @Get('*filepath')
  @Public()
  async serveFile(
    @Param('filepath') filepath: string | string[],
    @Res() res: Response,
  ): Promise<void> {
    const key = sanitizeStorageKey(filepath);
    const disk = this.storage.resolveDiskByPath(key);

    if (disk === 's3') {
      try {
        const file = await this.s3Driver.getObject(key);
        if (file.contentType) res.setHeader('Content-Type', file.contentType);
        if (file.contentLength)
          res.setHeader('Content-Length', file.contentLength);
        file.stream.on('error', () => {
          if (!res.headersSent) {
            res.status(404).end();
          } else {
            res.end();
          }
        });
        file.stream.pipe(res);
        return;
      } catch {
        throw new NotFoundException('File not found');
      }
    }

    const basePath = this.localDriver.basePath;
    const resolved = path.resolve(basePath, key);
    const baseWithSep = basePath.endsWith(path.sep)
      ? basePath
      : `${basePath}${path.sep}`;

    if (!resolved.startsWith(baseWithSep)) {
      throw new NotFoundException('File not found');
    }

    try {
      const stat = await fs.stat(resolved);
      if (!stat.isFile()) {
        throw new NotFoundException('File not found');
      }
    } catch {
      throw new NotFoundException('File not found');
    }

    res.sendFile(resolved);
  }
}
