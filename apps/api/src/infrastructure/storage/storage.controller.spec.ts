import {
  Controller,
  INestApplication,
  Patch,
  UploadedFile,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import { StorageController } from './storage.controller';
import { StorageService } from './storage.service';
import { LocalDriver } from './drivers/local.driver';
import { S3Driver } from './drivers/s3.driver';
import { StorageUploadInterceptor } from './upload.interceptor';

@Controller('test-upload')
class TestUploadController {
  @Patch('avatar')
  @StorageUploadInterceptor('avatar')
  uploadAvatar(@UploadedFile() file?: Express.Multer.File) {
    return { hasFile: Boolean(file), size: file?.size ?? 0 };
  }
}

describe('StorageController & StorageUploadInterceptor', () => {
  let app: INestApplication;
  let tmpDir: string;
  let mockStorageService: { resolveDiskByPath: jest.Mock };
  let mockS3Driver: { getObject: jest.Mock };

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ahansk-storage-test-'));
    await fs.mkdir(path.join(tmpDir, 'avatars'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'blog', 'covers'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'avatars', 'test.txt'), 'avatar-ok');
    await fs.writeFile(
      path.join(tmpDir, 'blog', 'covers', 'cover.txt'),
      'nested-ok',
    );

    mockStorageService = {
      resolveDiskByPath: jest.fn().mockReturnValue('local'),
    };
    mockS3Driver = {
      getObject: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [StorageController, TestUploadController],
      providers: [
        { provide: StorageService, useValue: mockStorageService },
        { provide: LocalDriver, useValue: { basePath: tmpDir } },
        { provide: S3Driver, useValue: mockS3Driver },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockStorageService.resolveDiskByPath.mockReturnValue('local');
  });

  describe('StorageController GET /storage/*filepath', () => {
    it('serves flat local files', async () => {
      const res = await request(app.getHttpServer())
        .get('/storage/avatars/test.txt')
        .expect(200);
      expect(res.text).toBe('avatar-ok');
    });

    it('serves multi-segment nested local paths', async () => {
      const res = await request(app.getHttpServer())
        .get('/storage/blog/covers/cover.txt')
        .expect(200);
      expect(res.text).toBe('nested-ok');
    });

    it('blocks path traversal attempts', async () => {
      await request(app.getHttpServer())
        .get('/storage/avatars/..%2F..%2Fpackage.json')
        .expect(404);
    });

    it('returns 404 for directories', async () => {
      await request(app.getHttpServer()).get('/storage/avatars').expect(404);
    });

    it('streams from S3 when resolved disk is s3', async () => {
      mockStorageService.resolveDiskByPath.mockReturnValue('s3');
      mockS3Driver.getObject.mockResolvedValue({
        stream: Readable.from(['s3-stream-data']),
        contentType: 'text/plain',
      });

      const res = await request(app.getHttpServer())
        .get('/storage/avatars/remote.txt')
        .expect(200);
      expect(mockS3Driver.getObject).toHaveBeenCalledWith('avatars/remote.txt');
      expect(res.text).toBe('s3-stream-data');
    });
  });

  describe('StorageUploadInterceptor', () => {
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]);

    it('allows requests with no file attached', async () => {
      const res = await request(app.getHttpServer())
        .patch('/test-upload/avatar')
        .expect(200);
      expect(res.body).toEqual({ hasFile: false, size: 0 });
    });

    it('accepts valid PNG upload matching magic bytes', async () => {
      const res = await request(app.getHttpServer())
        .patch('/test-upload/avatar')
        .attach('avatar', validPng, {
          filename: 'avatar.png',
          contentType: 'image/png',
        })
        .expect(200);
      expect(res.body).toEqual({ hasFile: true, size: validPng.length });
    });

    it('rejects spoofed PNG content with 400 BadRequestException', async () => {
      await request(app.getHttpServer())
        .patch('/test-upload/avatar')
        .attach('avatar', Buffer.from('not-a-real-png'), {
          filename: 'evil.png',
          contentType: 'image/png',
        })
        .expect(400);
    });
  });
});
