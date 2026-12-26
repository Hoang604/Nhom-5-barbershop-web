# Đầu việc 1 — Core, DB, `@barbershop/shared`, Auth & QA Lead (Người 1)

> Quay về [Tổng quan phân chia công việc](./README.md).

## 1. Vai trò & Phạm vi sở hữu

Bạn đóng vai trò **Platform / Core & QA Lead**:
- Mở khóa toàn bộ 4 thành viên ở **Giai đoạn 0** bằng cách chốt nền tảng DB, các hợp đồng `@barbershop/shared`, khung Express + Auth/RBAC và interface nội bộ `BarberAvailabilityPolicy` cho BE-2.
- Ở **Giai đoạn 1–2**, kiểm soát hợp đồng `shared/`, giữ `npm run typecheck && npm run build` xanh và xây bộ test theo [05-testing.md](../05-testing.md).

**Thư mục & file sở hữu**:
- Root & workspace wiring: `package.json`, `server/package.json`, `client/package.json`.
- Shared: `shared/src/**`.
- Database: `server/db/migrations/**`, `server/src/db/**`.
- Server Core & Auth: `server/src/config.ts`, `server/src/app.ts`, `server/src/server.ts`, `server/src/errors/**`, `server/src/middleware/**`, `server/src/modules/contracts.ts`, `server/src/modules/auth/**`.
- Kiểm thử: `server/tests/**` và cập nhật trạng thái tại [05-testing.md](../05-testing.md).

**Phạm vi**: tổng hệ thống 21 endpoints (5 endpoint lõi + 16 endpoint nghiệp vụ); dữ liệu `shop_config`, `shop_holidays`, lịch làm tuần/lịch nghỉ thợ và tài khoản ADMIN được seed trong `server/src/db/seed.ts`.

---

## 2. Giai đoạn 0 — Foundation Gate

### 2.1. Sửa các điểm nền tảng đang thiếu trong repo
- [ ] Khai báo `"@barbershop/shared": "*"` vào `dependencies` của [server/package.json](../../server/package.json) và [client/package.json](../../client/package.json), chạy `npm install`.
- [ ] Sửa script `dev` ở [package.json](../../package.json#L15): đổi `-n server,client` thành `-n shared,server,client`.
- [ ] Sửa [server/src/config.ts](../../server/src/config.ts#L47): sửa thông báo lỗi `MYSQL_PORT` ghi nhầm `PORT`, bổ sung cấu hình `SESSION_TTL_HOURS` cho phiên đăng nhập.
- [ ] Tách [server/src/server.ts](../../server/src/server.ts) thành:
  - `server/src/app.ts`: export `createApp()` để test tích hợp gọi không cần mở port.
  - `server/src/server.ts`: gọi `createApp().listen(config.port, ...)`.
  - Bật `cors({ origin: config.clientOrigin, credentials: true })`.

### 2.2. Hoàn thiện tầng Database (`server/db/` & `server/src/db/`)
- [ ] Thêm migration `server/db/migrations/002_sessions.sql` theo [03-database.md](../03-database.md): bảng `sessions` (`id`, `token_hash` UNIQUE, `user_id` FK, `expires_at`, `revoked_at`, `created_at`) và chỉ mục `idx_sessions_user_id`, `idx_sessions_expires_at`.
- [ ] Viết `server/src/db/pool.ts`: pool `mysql2/promise` cấu hình `timezone: '+07:00'`; export `withTransaction` và `lockBarbersForUpdate` (loại trùng + sắp `barberIds` tăng dần trước `SELECT ... FOR UPDATE`).
- [ ] Viết `server/src/db/seed.ts` kèm script `npm run db:seed`:
  - Idempotent: chèn `shop_config` dòng `id = 1` (giờ mở cửa, ngày làm việc, min advance/max days), 1 tài khoản `ADMIN`, 2–3 tài khoản `BARBER` kèm `barber_weekly_schedules` mặc định, 3–4 gói `services` mẫu.
  - Có thể chèn sẵn 1 vài `shop_holidays`/`barber_time_offs` mẫu hoặc để trống; đây là các bảng chỉ đọc/seed trong hệ thống.

### 2.3. Hoàn thiện `@barbershop/shared`
Tổ chức theo module nhỏ và re-export tại `shared/src/index.ts`:

- [ ] `constants.ts`: `SLOT_STEP_MINUTES = 15`, `SHOP_TIMEZONE_OFFSET = '+07:00'`, `GUEST_BOOKINGS_STORAGE_KEY`, `USER_ROLES`, `BOOKING_STATUSES`, `ACTIVE_BOOKING_STATUSES`, `BARBER_TARGET_BOOKING_STATUSES`, `DAYS_OF_WEEK`, `SLOT_STATUSES`, `SLOT_UNAVAILABLE_REASONS`, `ERROR_CODES`.
- [ ] `primitives.ts`: `positiveIntIdSchema`, `phoneNumberSchema`, `dateStringSchema`, `timeStringSchema`, `isoDateTimeSchema`, `durationMinutesSchema`, `nonNegativePriceSchema`, `errorCodeSchema`, `validationIssueSchema`.
- [ ] `envelope.ts`: kiểu/schema cho `{ data: T }` và `{ error: { code, message, details? } }`.
- [ ] Schemas & inferred Types cho các endpoint nghiệp vụ:
  - `auth.ts`: `registerBodySchema`, `loginBodySchema`, `authUserSchema`.
  - `shop.ts`: `shopConfigSchema`, `shopHolidaySchema`, `publicShopInfoSchema`.
  - `catalog.ts`: `serviceSchema`, `createServiceBodySchema`, `updateServiceBodySchema`, `publicBarberSchema`, `adminBarberSchema`, `createBarberBodySchema`, `updateBarberBodySchema`.
  - `booking.ts`: `availabilityQuerySchema`, `availabilitySlotSchema`, `availabilityResponseSchema`, `bookingCodeSchema`, `createBookingBodySchema`, `guestLookupBodySchema`, `listCustomerBookingsQuerySchema`, `listBarberBookingsQuerySchema`, `barberUpdateBookingStatusBodySchema`, `listAdminBookingsQuerySchema`, `bookingResponseSchema`, `guestBookingStorageItemSchema`.
  - `booking-rules.ts`, `time-rules.ts`: phần logic dùng cho lưới slot, trạng thái Barber và kiểm tra giao cắt.

### 2.4. Server Core Middlewares & Module Auth (`5 endpoints`)
- [ ] `server/src/errors/app-error.ts`: lớp `AppError` và `errorHandler` chuẩn hóa lỗi về `{ error: { code, message, details } }` (map `ZodError` → `400 VALIDATION_ERROR`, không rò rỉ stack/DB).
- [ ] `server/src/middleware/validate.ts`: validate `body`, `query`, `params` bằng Zod.
- [ ] `server/src/middleware/auth.ts`: parse cookie phiên, băm SHA-256 so với `sessions.token_hash`, kiểm tra chưa `revoked_at`, chưa hết `expires_at`, user `is_active = true`; export `optionalAuth`, `requireAuth`, `requireRole`.
- [ ] Triển khai **5 endpoints**:
  - `GET /api/v1/health` → `200 { data: { status: "ok" } }` (kiểm tra kết nối DB).
  - `POST /api/v1/auth/register`: validate `{ name, phoneNumber, password }`, không nhận `role` từ client, luôn chèn `role = 'CUSTOMER'` (`BR-01`), băm mật khẩu `crypto.scrypt`, trùng SĐT `409 PHONE_ALREADY_EXISTS`, tạo session + cookie `HttpOnly`, trả `201`.
  - `POST /api/v1/auth/login`: xác thực SĐT + mật khẩu `timingSafeEqual`, chặn tài khoản `is_active = false`, tạo session + cookie, trả `200`.
  - `POST /api/v1/auth/logout` (Authenticated): revoke session, xóa cookie, trả `204`.
  - `GET /api/v1/auth/me` (Authenticated): trả `200 { data: { user } }`.
- [ ] Trong `server/src/modules/contracts.ts`: giữ chữ ký `BarberAvailabilityPolicy` cho BE-1/BE-2.
- [ ] Khung mount router trong `server/src/app.ts` có chỗ cắm cho `be-1` và `be-2`.

---

## 3. Giai đoạn 1 & 2 — Review Hợp đồng & QA Harness

- [ ] Chạy và giữ xanh `npm run typecheck && npm run build` sau mỗi đợt merge.
- [ ] Xây bộ test theo [05-testing.md](../05-testing.md):
  - **Unit Tests**: Zod schema, thuật toán lưới 15 phút (`BR-03`), quy tắc chuyển trạng thái (`BR-06`), kiểm tra giao cắt khoảng thời gian.
  - **Integration Tests (Express + MySQL Docker)**: helper reset DB sạch; các TC `TC-01`..`TC-15`.
  - **Concurrency Test (`TC-05`)**: bắn đồng thời nhiều request `POST /api/v1/bookings` cùng `(barberId, startTime)` bằng `Promise.all` để chứng minh đúng 1 request `201` và còn lại `409 BOOKING_CONFLICT`.

---

## 4. Tiêu chí hoàn thành (DoD)

- `npm run db:up && npm run db:migrate && npm run db:seed` chạy thành công từ DB trống.
- `npm run typecheck && npm run build` xanh trên cả 3 workspace `shared`, `server`, `client`.
- 5 endpoints `health` + `auth/*` chạy đúng đặc tả, qua `TC-10` và `TC-15`.
- Bộ test tự động chạy xanh các kịch bản `TC-01`..`TC-15` sau khi ghép BE-1/BE-2.
