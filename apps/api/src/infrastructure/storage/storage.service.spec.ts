import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { StorageService, UploadedFile } from './storage.service';
import { LocalDriver } from './drivers/local.driver';
import { S3Driver } from './drivers/s3.driver';

describe('StorageService', () => {
  let service: StorageService;
  let mockLocalDriver: { upload: jest.Mock; delete: jest.Mock };
  let mockS3Driver: { upload: jest.Mock; delete: jest.Mock };
  let configValues: Record<string, unknown>;
  let mockConfigService: { get: jest.Mock };

  const dummyFile: UploadedFile = {
    fieldname: 'avatar',
    originalname: 'test.png',
    mimetype: 'image/png',
    buffer: Buffer.from('test'),
    size: 4,
  };

  beforeEach(async () => {
    mockLocalDriver = {
      upload: jest.fn().mockResolvedValue('avatars/local-file.png'),
      delete: jest.fn().mockResolvedValue(undefined),
    };

    mockS3Driver = {
      upload: jest.fn().mockResolvedValue('avatars/s3-file.png'),
      delete: jest.fn().mockResolvedValue(undefined),
    };

    configValues = {
      'app.storage.disk': 'local',
      'app.storage.local.publicUrl': 'http://ahansk.test/storage',
      'app.storage.s3.publicUrl': 'https://s3.mycdn.com',
      'app.storage.s3.endpoint': 'https://s3.endpoint.com',
      'app.storage.s3.bucket': 'my-bucket',
      'app.storage.s3.usePathStyle': true,
    };

    mockConfigService = {
      get: jest.fn((key: string, defaultVal?: unknown) =>
        key in configValues ? configValues[key] : defaultVal,
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StorageService,
        { provide: ConfigService, useValue: mockConfigService },
        { provide: LocalDriver, useValue: mockLocalDriver },
        { provide: S3Driver, useValue: mockS3Driver },
      ],
    }).compile();

    service = module.get<StorageService>(StorageService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('resolveDisk', () => {
    it('should read default disk dynamically from ConfigService', () => {
      expect(service.defaultDisk).toBe('local');
      configValues['app.storage.disk'] = 's3';
      expect(service.defaultDisk).toBe('s3');
      expect(service.resolveDisk('avatar')).toBe('s3');
    });

    it('should infer context from relative storage path', () => {
      expect(service.resolveContextFromPath('avatars/user1.png')).toBe(
        'avatar',
      );
      expect(
        service.resolveContextFromPath('unknown/file.png'),
      ).toBeUndefined();
    });
  });

  describe('upload', () => {
    it('should use default disk (local) when no override is given', async () => {
      const result = await service.upload(dummyFile, 'avatar');
      expect(result).toBe('avatars/local-file.png');
      expect(mockLocalDriver.upload).toHaveBeenCalledWith(dummyFile, 'avatar');
      expect(mockS3Driver.upload).not.toHaveBeenCalled();
    });

    it('should use s3 driver when global disk config is s3', async () => {
      configValues['app.storage.disk'] = 's3';
      const result = await service.upload(dummyFile, 'avatar');
      expect(result).toBe('avatars/s3-file.png');
      expect(mockS3Driver.upload).toHaveBeenCalledWith(dummyFile, 'avatar');
      expect(mockLocalDriver.upload).not.toHaveBeenCalled();
    });

    it('should use s3 driver when disk override is s3', async () => {
      const result = await service.upload(dummyFile, 'avatar', { disk: 's3' });
      expect(result).toBe('avatars/s3-file.png');
      expect(mockS3Driver.upload).toHaveBeenCalledWith(dummyFile, 'avatar');
      expect(mockLocalDriver.upload).not.toHaveBeenCalled();
    });
  });

  describe('getUrl', () => {
    it('should return full URL for local file', () => {
      const url = service.getUrl('avatars/avatar.png', 'local');
      expect(url).toBe('http://ahansk.test/storage/avatars/avatar.png');
    });

    it('should return full URL for s3 file using publicUrl', () => {
      const url = service.getUrl('avatars/avatar.png', 's3');
      expect(url).toBe('https://s3.mycdn.com/avatars/avatar.png');
    });

    it('should build path-style and virtual-hosted-style fallback URLs when s3.publicUrl is unset', () => {
      configValues['app.storage.s3.publicUrl'] = '';
      expect(
        service.getUrl('avatars/avatar.png', { context: 'avatar', disk: 's3' }),
      ).toBe('https://s3.endpoint.com/my-bucket/avatars/avatar.png');

      configValues['app.storage.s3.usePathStyle'] = false;
      expect(service.getUrl('avatars/avatar.png', 's3')).toBe(
        'https://my-bucket.s3.endpoint.com/avatars/avatar.png',
      );
    });

    it('should return unchanged external URLs', () => {
      const googleAvatar = 'https://lh3.googleusercontent.com/a/test';
      expect(service.getUrl(googleAvatar)).toBe(googleAvatar);
    });

    it('should return empty string for empty input', () => {
      expect(service.getUrl('')).toBe('');
    });
  });

  describe('delete', () => {
    it('should delete from specific disk when override is provided', async () => {
      await service.delete('avatars/test.png', 's3');
      expect(mockS3Driver.delete).toHaveBeenCalledWith('avatars/test.png');
      expect(mockLocalDriver.delete).not.toHaveBeenCalled();
    });

    it('should delete from active global disk (s3) when no override is provided', async () => {
      configValues['app.storage.disk'] = 's3';
      await service.delete('avatars/test.png', { context: 'avatar' });
      expect(mockS3Driver.delete).toHaveBeenCalledWith('avatars/test.png');
      expect(mockLocalDriver.delete).not.toHaveBeenCalled();
    });

    it('should delete from local disk when active disk is local', async () => {
      await service.delete('/avatars/test.png');
      expect(mockLocalDriver.delete).toHaveBeenCalledWith('avatars/test.png');
      expect(mockS3Driver.delete).not.toHaveBeenCalled();
    });

    it('should ignore external URLs and empty paths', async () => {
      await service.delete('https://lh3.googleusercontent.com/a/test');
      await service.delete('');
      expect(mockLocalDriver.delete).not.toHaveBeenCalled();
      expect(mockS3Driver.delete).not.toHaveBeenCalled();
    });
  });
});
