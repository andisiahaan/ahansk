import { BadRequestException } from '@nestjs/common';
import * as path from 'path';
import type { UploadConfig } from '@ahansk/shared';
import type { UploadedFile } from './storage.service';

const MIME_TO_EXTENSIONS: Record<string, readonly string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'application/pdf': ['.pdf'],
};

const MAGIC_SIGNATURES: Record<string, (buf: Buffer) => boolean> = {
  'image/jpeg': (buf) =>
    buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  'image/png': (buf) =>
    buf.length >= 8 &&
    buf
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (buf) =>
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP',
  'image/gif': (buf) => {
    if (buf.length < 6) return false;
    const header = buf.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  },
  'application/pdf': (buf) =>
    buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-',
};

/** Extract lowercase file extension including leading dot, or empty string. */
export function getFileExtension(filename: string): string {
  return path.extname(filename).toLowerCase();
}

/** Validate declared MIME type, file extension, and MIME/extension pairing. */
export function validateFileMetadata(
  file: Pick<UploadedFile, 'mimetype' | 'originalname'>,
  config: UploadConfig,
): void {
  if (!config.allowedMimeTypes.includes(file.mimetype)) {
    throw new BadRequestException(
      `Invalid file type. Allowed types: ${config.allowedMimeTypes.join(', ')}`,
    );
  }

  const ext = getFileExtension(file.originalname);
  if (!ext || !config.allowedExtensions.includes(ext)) {
    throw new BadRequestException(
      `Invalid file extension. Allowed extensions: ${config.allowedExtensions.join(', ')}`,
    );
  }

  const expectedExts = MIME_TO_EXTENSIONS[file.mimetype];
  if (expectedExts && !expectedExts.includes(ext)) {
    throw new BadRequestException(
      `File extension ${ext} does not match declared MIME type ${file.mimetype}.`,
    );
  }
}

/** Validate buffered file size and binary magic-byte signature against declared MIME. */
export function validateFileSignature(
  file: Pick<UploadedFile, 'mimetype' | 'originalname' | 'buffer'>,
  config: UploadConfig,
): void {
  validateFileMetadata(file, config);

  if (!file.buffer || file.buffer.length === 0) {
    throw new BadRequestException('Uploaded file is empty.');
  }

  if (file.buffer.length > config.maxSizeBytes) {
    throw new BadRequestException(
      `File exceeds maximum allowed size of ${config.maxSizeBytes} bytes.`,
    );
  }

  const signatureCheck = MAGIC_SIGNATURES[file.mimetype];
  if (signatureCheck && !signatureCheck(file.buffer)) {
    throw new BadRequestException(
      'File content does not match the declared file type.',
    );
  }
}
