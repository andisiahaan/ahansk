import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersAdminController } from './users.admin.controller';
import { UsersService } from './users.service';
import { UsersRepository } from './users.repository';
import { BanService } from './ban.service';
import { BanRepository } from './ban.repository';
import { NotificationModule } from '../notifications/notification.module';
import { AuthRepository } from '../auth/auth.repository';

@Module({
  imports: [NotificationModule],
  controllers: [UsersController, UsersAdminController],
  providers: [
    UsersService,
    UsersRepository,
    AuthRepository,
    BanService,
    BanRepository,
  ],
  exports: [BanService, UsersRepository, UsersService],
})
export class UsersModule {}
