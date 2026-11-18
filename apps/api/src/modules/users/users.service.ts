import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { UsersRepository } from './users.repository';
import { AuthRepository } from '../auth/auth.repository';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { messages } from '@ahansk/shared';
import type {
  CreateUserDto,
  UpdateUserDto,
  UpdateProfileDto,
  ChangePasswordDto,
} from '@ahansk/shared';
import { buildPaginationMeta } from '@ahansk/shared';
import type { UploadedFile } from '../../infrastructure/storage/storage.service';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly repo: UsersRepository,
    private readonly authRepo: AuthRepository,
    private readonly storage: StorageService,
  ) {}

  private formatUser<T extends { avatar?: string | null }>(user: T): T {
    if (!user) return user;
    return {
      ...user,
      avatar: this.storage.getUrl(user.avatar, { context: 'avatar' }),
    };
  }

  async findAll(query: import('./users.dto').UserQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const result = await this.repo.findAll(query);
    const items = result.data.map((user) => this.formatUser(user));
    return { items, meta: buildPaginationMeta(result.total, page, limit) };
  }

  async findById(id: number | bigint) {
    const user = await this.repo.findById(id);
    if (!user) throw new NotFoundException(messages.users.notFound);
    return this.formatUser(user);
  }

  async create(dto: CreateUserDto) {
    const exists = await this.repo.findByEmail(dto.email);
    if (exists) throw new ConflictException(messages.auth.emailAlreadyExists);
    const password = dto.password ? await argon2.hash(dto.password) : undefined;
    const created = await this.repo.createUser({ ...dto, password });
    return this.formatUser(created);
  }

  async update(
    id: number | bigint,
    dto: UpdateUserDto,
    currentAdminId?: number | bigint,
  ) {
    const user = await this.findById(id);
    if (
      currentAdminId &&
      Number(id) === Number(currentAdminId) &&
      dto.role &&
      dto.role !== 'ADMIN'
    ) {
      throw new BadRequestException(
        'You cannot demote your own administrator account.',
      );
    }
    if (dto.role && dto.role !== 'ADMIN' && user.role === 'ADMIN') {
      const adminCount = await this.repo.countAdmins();
      if (adminCount <= 1) {
        throw new BadRequestException(
          'Cannot demote the last remaining administrator.',
        );
      }
    }
    const data: import('@prisma/client').Prisma.UserUpdateInput = { ...dto };
    if (data.password && typeof data.password === 'string') {
      data.password = await argon2.hash(data.password);
    }
    const updated = await this.repo.updateUser(id, data);
    return this.formatUser(updated);
  }

  async delete(
    id: number | bigint,
    currentAdminId?: number | bigint,
  ): Promise<void> {
    if (currentAdminId && BigInt(id) === BigInt(currentAdminId)) {
      throw new BadRequestException(
        'You cannot delete your own administrator account.',
      );
    }
    const user = await this.repo.findById(id);
    if (!user) throw new NotFoundException(messages.users.notFound);
    if (user.role === 'ADMIN') {
      const adminCount = await this.repo.countAdmins();
      if (adminCount <= 1) {
        throw new BadRequestException(
          'Cannot delete the last remaining administrator.',
        );
      }
    }
    const restriction = await this.repo.checkRestrictedRelations(id);
    if (restriction) {
      throw new ConflictException(restriction);
    }
    await this.repo.deleteById(id);
    if (user.avatar) {
      await this.storage
        .delete(user.avatar, { context: 'avatar' })
        .catch((err: unknown) => {
          this.logger.warn(
            `Failed to delete avatar for deleted user ${String(id)}: ${String(err)}`,
          );
        });
    }
  }

  async updateProfile(
    id: number | bigint,
    dto: UpdateProfileDto,
    avatarFile?: UploadedFile,
  ) {
    const existing = await this.repo.findById(id);
    if (!existing) throw new NotFoundException(messages.users.notFound);

    let avatarPath: string | undefined;
    if (avatarFile) {
      avatarPath = await this.storage.upload(avatarFile, 'avatar');
    }

    let updated: Awaited<ReturnType<UsersRepository['updateUser']>>;
    try {
      updated = await this.repo.updateUser(id, {
        ...dto,
        ...(avatarPath ? { avatar: avatarPath } : {}),
      });
    } catch (err) {
      if (avatarPath) {
        await this.storage
          .delete(avatarPath, { context: 'avatar' })
          .catch((delErr: unknown) => {
            this.logger.warn(
              `Failed to rollback uploaded avatar ${avatarPath}: ${String(delErr)}`,
            );
          });
      }
      throw err;
    }

    if (avatarPath && existing.avatar && existing.avatar !== avatarPath) {
      await this.storage
        .delete(existing.avatar, { context: 'avatar' })
        .catch((err: unknown) => {
          this.logger.warn(
            `Failed to delete previous avatar ${existing.avatar}: ${String(err)}`,
          );
        });
    }

    return this.formatUser(updated);
  }

  async changePassword(
    id: number | bigint,
    dto: ChangePasswordDto,
  ): Promise<{ message: string }> {
    const user = await this.authRepo.findUserById(id);
    if (!user) throw new NotFoundException(messages.users.notFound);
    if (!user.password)
      throw new BadRequestException('No password set. Use social login.');

    const valid = await argon2.verify(user.password, dto.currentPassword);
    if (!valid) throw new UnauthorizedException(messages.auth.invalidPassword);

    const newHash = await argon2.hash(dto.newPassword);
    await this.authRepo.updateUser(id, { password: newHash });
    return { message: 'Password updated successfully.' };
  }

  async getActiveSessions(userId: number | bigint) {
    await this.findById(userId);
    return this.repo.findActiveSessions(userId);
  }

  async revokeSession(
    userId: number | bigint,
    tokenId: number | bigint,
  ): Promise<void> {
    await this.findById(userId);
    await this.repo.revokeSession(tokenId);
  }

  async revokeAllSessions(userId: number | bigint): Promise<void> {
    await this.findById(userId);
    await this.repo.revokeAllSessions(userId);
  }

  async getActivityLog(userId: number | bigint) {
    await this.findById(userId);
    return this.repo.findActivityByUser(userId);
  }
}
