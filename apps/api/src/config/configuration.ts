import { registerAs } from '@nestjs/config';
import type { Env } from './env.validation';

export default registerAs('app', () => {
  const env = process.env as unknown as Env;
  const rawUsePathStyle = process.env['S3_USE_PATH_STYLE'];
  const s3UsePathStyle =
    rawUsePathStyle === undefined || rawUsePathStyle.trim() === ''
      ? true
      : !['false', '0'].includes(rawUsePathStyle.trim().toLowerCase());
  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    database: { url: env.DATABASE_URL },
    jwt: {
      accessSecret: env.JWT_ACCESS_SECRET,
      refreshSecret: env.JWT_REFRESH_SECRET,
      accessExpires: env.JWT_ACCESS_EXPIRES || '15m',
      refreshExpiresDays: Number(env.JWT_REFRESH_EXPIRES_DAYS) || 7,
    },
    redis: {
      url: env.REDIS_URL,
      queueDb: env.REDIS_QUEUE_DB,
      cacheDb: env.REDIS_CACHE_DB,
    },
    google: { clientId: env.GOOGLE_CLIENT_ID },
    captcha: {
      provider:
        env.CAPTCHA_PROVIDER || (env.RECAPTCHA_SECRET_KEY ? 'google' : ''),
      secretKey: env.CAPTCHA_SECRET_KEY || env.RECAPTCHA_SECRET_KEY || '',
    },
    recaptcha: {
      secretKey: env.CAPTCHA_SECRET_KEY || env.RECAPTCHA_SECRET_KEY || '',
    },
    cors: {
      frontendUrl: env.FRONTEND_URL,
      appUrl: env.APP_URL,
      adminUrl: env.ADMIN_URL,
    },
    smtp: {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
      fromName: env.SMTP_FROM_NAME,
      fromAddress: env.SMTP_FROM_ADDRESS,
    },
    vapid: {
      publicKey: env.VAPID_PUBLIC_KEY,
      privateKey: env.VAPID_PRIVATE_KEY,
      contactEmail: env.VAPID_CONTACT_EMAIL,
    },
    storage: {
      disk: env.DISK,
      localPath: env.STORAGE_LOCAL_PATH,
      local: {
        path: env.STORAGE_LOCAL_PATH,
        publicUrl: env.STORAGE_PUBLIC_URL || 'http://ahansk.test/storage',
      },
      s3: {
        endpoint: env.S3_ENDPOINT,
        bucket: env.S3_BUCKET,
        region: env.S3_REGION,
        key: env.S3_KEY || env.S3_ACCESS_KEY_ID,
        secret: env.S3_SECRET || env.S3_SECRET_ACCESS_KEY,
        usePathStyle: s3UsePathStyle,
        publicUrl: env.S3_PUBLIC_URL,
      },
    },
  };
});
