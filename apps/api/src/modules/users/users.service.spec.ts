import { Test, TestingModule } from '@nestjs/testing';
import { UsersService } from './users.service';
import { UsersRepository } from './users.repository';
import { AuthRepository } from '../auth/auth.repository';
import { StorageService } from '../../infrastructure/storage/storage.service';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';

// Mock argon2
jest.mock('argon2', () => ({
  hash: jest.fn().mockResolvedValue('hashed_password'),
  verify: jest.fn(),
}));

describe('UsersService', () => {
  let service: UsersService;

  const mockUsersRepo = {
    findAll: jest.fn(),
    findById: jest.fn(),
    findByEmail: jest.fn(),
    createUser: jest.fn(),
    updateUser: jest.fn(),
    deleteById: jest.fn(),
    countAdmins: jest.fn(),
    checkRestrictedRelations: jest.fn(),
    findActiveSessions: jest.fn(),
    revokeSession: jest.fn(),
    revokeAllSessions: jest.fn(),
    findActivityByUser: jest.fn(),
  };

  const mockAuthRepo = {
    findUserById: jest.fn(),
    updateUser: jest.fn(),
  };

  const mockStorage = {
    upload: jest.fn(),
    delete: jest.fn().mockResolvedValue(undefined),
    getUrl: jest.fn((path) =>
      path ? `http://ahansk.test/storage/${path}` : null,
    ),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: UsersRepository, useValue: mockUsersRepo },
        { provide: AuthRepository, useValue: mockAuthRepo },
        { provide: StorageService, useValue: mockStorage },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findById', () => {
    it('should throw NotFoundException if user is not found', async () => {
      mockUsersRepo.findById.mockResolvedValue(null);
      await expect(service.findById(123)).rejects.toThrow(NotFoundException);
    });

    it('should return user if found', async () => {
      const user = { id: 123, email: 'test@example.com', avatar: null };
      mockUsersRepo.findById.mockResolvedValue(user);
      const result = await service.findById(123);
      expect(result).toEqual(user);
    });
  });

  describe('create', () => {
    it('should throw ConflictException if email exists', async () => {
      mockUsersRepo.findByEmail.mockResolvedValue({ id: 123 });
      await expect(
        service.create({
          email: 'test@example.com',
          name: 'Test',
          password: 'pw',
          role: 'USER',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should hash password and create admin', async () => {
      mockUsersRepo.findByEmail.mockResolvedValue(null);
      mockUsersRepo.createUser.mockResolvedValue({
        id: 123,
        email: 'admin@example.com',
        role: 'ADMIN',
      });
      const result = await service.create({
        email: 'admin@example.com',
        name: 'Admin',
        password: 'password123',
        role: 'ADMIN',
      });
      expect(result).toHaveProperty('id');
      expect(result.role).toBe('ADMIN');
    });

    it('should create user', async () => {
      mockUsersRepo.findByEmail.mockResolvedValue(null);
      mockUsersRepo.createUser.mockResolvedValue({
        id: 124,
        email: 'user@example.com',
        role: 'USER',
      });
      const result = await service.create({
        email: 'user@example.com',
        name: 'User',
        password: 'password123',
        role: 'USER',
      });
      expect(result.role).toBe('USER');
    });
  });

  describe('changePassword', () => {
    it('should throw BadRequestException if user has no password', async () => {
      mockAuthRepo.findUserById.mockResolvedValue({ id: 123, password: null });
      await expect(
        service.changePassword(123, {
          currentPassword: 'old',
          newPassword: 'new',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('updateProfile', () => {
    const file = {
      fieldname: 'avatar',
      originalname: 'new.png',
      mimetype: 'image/png',
      buffer: Buffer.from('png'),
      size: 3,
    };

    it('should upload new avatar and delete previous relative avatar', async () => {
      mockUsersRepo.findById.mockResolvedValue({
        id: 1,
        name: 'Old',
        avatar: 'avatars/old.png',
      });
      mockStorage.upload.mockResolvedValue('avatars/new.png');
      mockUsersRepo.updateUser.mockResolvedValue({
        id: 1,
        name: 'New',
        avatar: 'avatars/new.png',
      });

      const result = await service.updateProfile(1, { name: 'New' }, file);

      expect(mockStorage.upload).toHaveBeenCalledWith(file, 'avatar');
      expect(mockStorage.delete).toHaveBeenCalledWith('avatars/old.png', {
        context: 'avatar',
      });
      expect(result.avatar).toBe('http://ahansk.test/storage/avatars/new.png');
    });

    it('should rollback newly uploaded avatar if DB update fails', async () => {
      mockUsersRepo.findById.mockResolvedValue({
        id: 1,
        name: 'Old',
        avatar: 'avatars/old.png',
      });
      mockStorage.upload.mockResolvedValue('avatars/new.png');
      mockUsersRepo.updateUser.mockRejectedValue(new Error('DB error'));

      await expect(
        service.updateProfile(1, { name: 'New' }, file),
      ).rejects.toThrow('DB error');

      expect(mockStorage.delete).toHaveBeenCalledWith('avatars/new.png', {
        context: 'avatar',
      });
      expect(mockStorage.delete).not.toHaveBeenCalledWith('avatars/old.png', {
        context: 'avatar',
      });
    });
  });

  describe('delete', () => {
    it('should delete user avatar from storage after removing DB record', async () => {
      mockUsersRepo.findById.mockResolvedValue({
        id: 2,
        role: 'USER',
        avatar: 'avatars/user2.png',
      });
      mockUsersRepo.checkRestrictedRelations.mockResolvedValue(null);
      mockUsersRepo.deleteById.mockResolvedValue(undefined);

      await service.delete(2, 1);

      expect(mockUsersRepo.deleteById).toHaveBeenCalledWith(2);
      expect(mockStorage.delete).toHaveBeenCalledWith('avatars/user2.png', {
        context: 'avatar',
      });
    });
  });
});
