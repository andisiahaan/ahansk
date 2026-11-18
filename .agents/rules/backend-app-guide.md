---
trigger: always_on
description: Standar dan aturan khusus NestJS backend — routing, auth, validasi, cache, dan lainnya
---

> **INSTRUKSI AGENT**: Setiap kali ada kesepakatan baru terkait backend (library baru, pola baru, gotcha baru, atau keputusan arsitektur NestJS) — **langsung perbarui file ini** sebelum lanjut ke pekerjaan lain.

# Backend App Guide — NestJS

App: `apps/api` — domain `api.domain.com`

## Stack & Library

- **ORM**: Prisma — akses DB **hanya** lewat `*.repository.ts`, bukan dari service/controller langsung.
- **Validasi**: Zod v4 via `ZodValidationPipe` yang berjalan sebagai **Global Pipe**. Semua DTO wajib direpresentasikan sebagai `class` menggunakan `createZodDto()` kustom.
- **Auth**: `@nestjs/jwt` + `@nestjs/passport`. Token di **httpOnly cookie**. Dilengkapi dengan perlindungan CSRF (Double-Submit Cookie).
- **Cache**: `@nestjs/cache-manager` + `@keyv/redis` (default import), Redis DB 1 (`REDIS_CACHE_DB`, default: 1), namespace `cache:`.
- **Queue**: BullMQ + Redis DB 0 (`REDIS_QUEUE_DB`, default: 0).
- **Logger**: `pino` via `nestjs-pino`. **Tidak boleh ada `console.*` di production code.**
- **Rate limit**: `@nestjs/throttler`.
- **Password**: `argon2` (Argon2id).
- **2FA**: `otplib` — **bukan speakeasy**.
- **Cookie parsing**: `cookie-parser` di `main.ts` — gunakan `import cookieParser = require('cookie-parser')`.

## Zod v4 Gotchas

- `ZodTypeAny` **dihapus** → gunakan `ZodType`.
- `.error.errors` **diganti** → `.error.issues`.
- `$ZodIssue.path` bertipe `PropertyKey[]` (bisa symbol) → gunakan `.map(String)` saat stringify.
- `@keyv/redis` → default import: `import KeyvAdapter from '@keyv/redis'`.

## Routing

- **Tidak ada prefix `/api`**. Backend di domain `api.domain.com`.
- Route structure:
  - (tanpa prefix) → route internal untuk Frontend user-facing (`apps/web`)
  - `/admin/*` → route untuk Admin Panel. **Prefix ini hanya di backend** — halaman Next.js admin tidak pakai `/admin/` di URL.
  - `/v1/*` → external API, auth pakai Personal Access Token
  - `/webhooks/*` → selalu POST, wajib verifikasi signature, tanpa CORS
- **CORS** tidak boleh wildcard `*` untuk route dengan auth/cookie. Origin frontend dan admin didaftarkan eksplisit.
- **CRUD hanya di 1 tempat (Service)**. Controller admin, user, `/v1/*` memanggil service yang sama.
- Struktur modul: `*.dto.ts` → `*.repository.ts` → `*.service.ts` → `*.controller.ts` → `*.module.ts`.
- Controller hanya orchestrator: terima request → validasi → panggil service → return response.
- Public route: `@Public()`. Admin route: `@Roles('ADMIN')`.

## Format Response API

Semua response lewat **interceptor global** (`response.interceptor.ts`):

```typescript
// Sukses
{ success: true, message: string, data: T | null }
// Gagal
{ success: false, message: string, error?: Record<string, string[]> }
```

Error handling lewat **Exception Filter global** (`http-exception.filter.ts`).

## HTTP Status

| Kode | Kasus |
|---|---|
| 200 | Read / update berhasil |
| 201 | Resource baru dibuat |
| 204 | Delete tanpa body |
| 400 | Input tidak valid |
| 401 | Belum login / token tidak valid |
| 403 | Tidak punya izin |
| 404 | Resource tidak ditemukan |
| 409 | Konflik |
| 422 | Validasi Zod gagal |
| 500 | Server error |

## Auth Token Strategy (Cookie-based)

- **Access token**: JWT, httpOnly cookie `access_token`, 15 menit.
- **Refresh token**: random 40-byte hex, httpOnly cookie `refresh_token` (path `/`), 7 hari. Hash SHA-256 di DB.
- Pengaturan cookie disentralisasi di `auth-cookie.helper.ts` (SSOT) agar konsisten di seluruh endpoint auth.
- `JwtAuthGuard` secara otomatis mencoba silent refresh jika access token kedaluwarsa tetapi cookie `refresh_token` masih valid.
- `jwt.strategy.ts` mengekstrak dari cookie `access_token` dulu, fallback ke `Authorization: Bearer`.
- Logout: `clearAuthCookies` membersihkan kedua cookie (termasuk legacy path `/auth/refresh`).
- Frontend/Admin **tidak boleh simpan token di localStorage**.
- **CSRF Protection**: Semua request yang merubah state (POST, PUT, PATCH, DELETE) **wajib** menyertakan header `X-CSRF-Token` yang nilainya sama dengan cookie `csrf_token` (Double-Submit Cookie). Pengecekan CSRF dikecualikan khusus untuk endpoint `/auth/refresh`.

## Alur Keamanan Change Email (4-Step Verification)

Dilarang keras mengizinkan perubahan email hanya dengan verifikasi password! Wajib alur 4 langkah berjenjang:
1. `POST /auth/email-change/request-current-otp` ({ password }): Validasi password saat ini via Argon2 -> Kirim OTP 6-digit ke **email lama**.
2. `POST /auth/email-change/verify-current-otp` ({ otp }): Verifikasi OTP email lama -> Terbitkan tiket acak 32-byte hex yang disimpan di Redis Cache (`email_change_ticket:<ticket>`, TTL 15 menit).
3. `POST /auth/email-change/request-new-otp` ({ ticket, new_email }): Validasi tiket -> Pastikan email baru belum digunakan & berbeda dari email lama -> Kirim OTP 6-digit ke **email baru**.
4. `POST /auth/email-change/confirm` ({ ticket, new_email, otp }): Validasi tiket & OTP email baru -> Update `user.email` di DB -> Hapus tiket -> Kirim notifikasi keamanan.

## Caching

- Redis DB 1 (`REDIS_CACHE_DB`, default: 1), `CacheService` di `infrastructure/cache/`. Namespace `cache:`.
- Redis DB 0 (`REDIS_QUEUE_DB`, default: 0) **khusus** BullMQ — jangan dipakai cache.
- Cache di-invalidate **eksplisit saat write**, bukan andalkan TTL pendek.

## Prisma Migrations

- Setiap ubah `schema.prisma`: `npx prisma migrate dev --name <nama>`.
- Dilarang menjalankan db push langsung ya 

## Personal Access Token & Secret

- PAT: plaintext dikembalikan **satu kali saja**. Yang disimpan di DB: hash SHA-256.
- Semua token/secret lain: **selalu hash**, tidak pernah plaintext.

## Pagination

Semua endpoint list pakai shape dari `@ahansk/shared`:

```
GET /posts?page=1&limit=20&sort=createdAt&order=desc
→ { items: T[], meta: { total, page, limit, totalPages, hasNext, hasPrev } }
```

Gunakan `PaginatedResponse<T>` dan `buildPaginationMeta()`.

## Testing

- Jest + Supertest. Unit test fokus di `*.service.ts` dan `*.repository.ts`. Coverage target: 70%.
- E2E: happy path auth flow dan endpoint CRUD utama.
- Test file di sebelah file yang ditest: `auth.service.spec.ts`.

## File Upload & Storage System

- Gunakan `StorageService` dan `@StorageUploadInterceptor(context)` (validasi size, MIME, ekstensi, dan magic bytes buffer). Konfigurasi upload (MIME type, ukuran, prefix folder, optional disk override) berada di `packages/shared/src/upload-configs.ts` (`UPLOAD_CONFIGS`, di-reexport oleh `src/config/filesystem.ts`) sebagai SSOT — bukan inline di module/controller.
- **Dua pilihan driver (`DISK=local|s3`)**:
  - `local`: Mengunggah ke folder root monorepo di `/storage` (`<root>/storage`), bukan di dalam `apps/api/uploads`. File disajikan langsung secara statis oleh web server (misal: Laragon `http://ahansk.test/storage` atau subdomain `storage.domain.com`) atau fallback via `GET /storage/*filepath`.
  - `s3`: S3-compatible (AWS, MinIO, Cloudflare R2) via `S3_*` env vars (termasuk `S3_USE_PATH_STYLE`).
- **PUBLIC URL**:
  - Baik `local` maupun `s3` memiliki public URL di `.env` (`STORAGE_PUBLIC_URL` untuk local, `S3_PUBLIC_URL` untuk s3).
  - Gunakan `storageService.getUrl(relativePath, { context?, disk? })` (atau `diskOverride` langsung) untuk mendapatkan full URL dan `storageService.delete(relativePath, { context?, disk? })` untuk menghapus file lama/orphan.
- **Simpan path relatif ke DB** (misal: `avatars/abc12345.webp`), bukan full URL.
- **Transformasi URL Response**: Backend bertanggung jawab mentransformasikan path relatif DB menjadi Full Public URL (via `storageService.getUrl(path)`) sebelum data dikembalikan ke client (Frontend/Admin). Frontend & Admin tidak boleh merangkai/join URL file sendiri dan harus selalu menerima field file/avatar dalam bentuk Full URL yang siap pakai.
- **Isolasi Controller**: Controller tidak pernah menentukan path fisik (tidak ada `../../storage`). Penentuan disk terpusat di `StorageService`, dengan dukungan opsional parameter override disk: `storageService.upload(file, context, { disk?: 'local' | 's3' })`.

## Fitur Opsional (tambah hanya jika project membutuhkan)

- **Google Login**: `google-auth-library` — Google ID token selalu diverifikasi di server. Google One Tap di `frontend`, bukan admin.
- **Captcha System (Dual Provider: Google & Turnstile)**:
  - Menggunakan `CaptchaService` (`src/infrastructure/captcha/captcha.service.ts`), modul global `CaptchaModule`.
  - Pilihan provider via `.env`: `CAPTCHA_PROVIDER=google|turnstile` dan `CAPTCHA_SECRET_KEY`.
  - Jika kosong, verifikasi otomatis dilewati (disabled).
  - Legacy `RECAPTCHA_SECRET_KEY` dan `RecaptchaService` tetap didukung sebagai fallback.
- **Realtime**: `@nestjs/websockets` + `platform-socket.io`. Tambah ke dependencies hanya jika dibutuhkan.

## TypeScript

- **Dilarang `any`** — gunakan `unknown` + type narrowing.
- Gunakan tipe Prisma (`@prisma/client`) untuk semua entitas DB.
- Semua fungsi async wajib return type eksplisit.
- Semua DTO: Zod schema, derive type via `createZodDto(Schema)` lalu export sebagai `class`, bukan `type alias`.

## Checklist Backend

- [ ] Tidak ada prefix `/api` di route?
- [ ] Query Prisma hanya di `*.repository.ts`?
- [ ] Business logic hanya di `*.service.ts`?
- [ ] Input divalidasi Zod di controller?
- [ ] Auth endpoints set cookies via `res` (bukan return token di body)?
- [ ] Webhook ada verifikasi signature?
- [ ] Error lewat Exception Filter global?
- [ ] Tidak ada `any`? Tidak ada `console.*`?
- [ ] `.env.example` sinkron dengan `.env`?
- [ ] Prisma migration di-generate dan di-commit?