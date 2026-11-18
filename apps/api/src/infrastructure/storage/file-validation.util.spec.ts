import { BadRequestException } from '@nestjs/common';
import { UPLOAD_CONFIGS } from '@ahansk/shared';
import {
  getFileExtension,
  validateFileMetadata,
  validateFileSignature,
} from './file-validation.util';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const WEBP_HEADER = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');

describe('file-validation.util', () => {
  const avatarConfig = UPLOAD_CONFIGS.avatar;

  describe('getFileExtension', () => {
    it('extracts lowercase extension only when dot is present', () => {
      expect(getFileExtension('photo.JPG')).toBe('.jpg');
      expect(getFileExtension('png')).toBe('');
      expect(getFileExtension('photo.')).toBe('.');
    });
  });

  describe('validateFileMetadata', () => {
    it('accepts valid metadata', () => {
      expect(() =>
        validateFileMetadata(
          { mimetype: 'image/png', originalname: 'avatar.png' },
          avatarConfig,
        ),
      ).not.toThrow();
    });

    it('rejects files without dot in filename even if name equals extension', () => {
      expect(() =>
        validateFileMetadata(
          { mimetype: 'image/png', originalname: 'png' },
          avatarConfig,
        ),
      ).toThrow(BadRequestException);
    });

    it('rejects extension mismatched with declared MIME type', () => {
      expect(() =>
        validateFileMetadata(
          { mimetype: 'image/jpeg', originalname: 'fake.png' },
          avatarConfig,
        ),
      ).toThrow(BadRequestException);
    });
  });

  describe('validateFileSignature', () => {
    it('accepts valid JPEG, PNG, and WebP buffers', () => {
      expect(() =>
        validateFileSignature(
          {
            mimetype: 'image/png',
            originalname: 'avatar.png',
            buffer: PNG_HEADER,
          },
          avatarConfig,
        ),
      ).not.toThrow();

      expect(() =>
        validateFileSignature(
          {
            mimetype: 'image/jpeg',
            originalname: 'avatar.jpg',
            buffer: JPEG_HEADER,
          },
          avatarConfig,
        ),
      ).not.toThrow();

      expect(() =>
        validateFileSignature(
          {
            mimetype: 'image/webp',
            originalname: 'avatar.webp',
            buffer: WEBP_HEADER,
          },
          avatarConfig,
        ),
      ).not.toThrow();
    });

    it('rejects spoofed content with mismatched magic bytes', () => {
      expect(() =>
        validateFileSignature(
          {
            mimetype: 'image/png',
            originalname: 'evil.png',
            buffer: Buffer.from('<script>alert(1)</script>'),
          },
          avatarConfig,
        ),
      ).toThrow(BadRequestException);
    });

    it('rejects empty buffers', () => {
      expect(() =>
        validateFileSignature(
          {
            mimetype: 'image/png',
            originalname: 'empty.png',
            buffer: Buffer.alloc(0),
          },
          avatarConfig,
        ),
      ).toThrow(BadRequestException);
    });
  });
});
