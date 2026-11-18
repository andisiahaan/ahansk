import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UseInterceptors,
  applyDecorators,
  mixin,
  type Type,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { UPLOAD_CONFIGS } from '@ahansk/shared';
import type { UploadContext } from '@ahansk/shared';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import type { Observable } from 'rxjs';
import {
  validateFileMetadata,
  validateFileSignature,
} from './file-validation.util';
import type { UploadedFile } from './storage.service';

function createSignatureInterceptor(
  context: UploadContext,
  multiple: boolean,
): Type<NestInterceptor> {
  @Injectable()
  class FileSignatureInterceptor implements NestInterceptor {
    intercept(
      execContext: ExecutionContext,
      next: CallHandler,
    ): Observable<unknown> {
      const req = execContext.switchToHttp().getRequest<{
        file?: UploadedFile;
        files?: UploadedFile[];
      }>();
      const config = UPLOAD_CONFIGS[context];
      const files = multiple
        ? Array.isArray(req.files)
          ? req.files
          : []
        : req.file
          ? [req.file]
          : [];

      for (const file of files) {
        validateFileSignature(file, config);
      }

      return next.handle();
    }
  }

  return mixin(FileSignatureInterceptor);
}

export function StorageUploadInterceptor(
  context: UploadContext,
  multiple = false,
): MethodDecorator {
  const config = UPLOAD_CONFIGS[context];

  if (!config) {
    throw new Error(`Upload config not found for context: ${context}`);
  }

  const multerOptions: MulterOptions = {
    limits: {
      fileSize: config.maxSizeBytes,
      files: config.maxFiles,
    },
    fileFilter: (_req, file, cb) => {
      try {
        validateFileMetadata(file, config);
        cb(null, true);
      } catch (err) {
        cb(err as Error, false);
      }
    },
  };

  const multerInterceptor = multiple
    ? FilesInterceptor(config.fieldName, config.maxFiles, multerOptions)
    : FileInterceptor(config.fieldName, multerOptions);

  return applyDecorators(
    UseInterceptors(
      multerInterceptor,
      createSignatureInterceptor(context, multiple),
    ),
  );
}
