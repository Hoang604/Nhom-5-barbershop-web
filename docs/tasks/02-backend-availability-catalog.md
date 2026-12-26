# Đầu việc 2 — Backend 1 (BE-1): Availability Policy, Catalog & Admin Accounts (Người 2)

> Quay về [Tổng quan phân chia công việc](./README.md).

## 1. Vai trò & Phạm vi sở hữu

Bạn phụ trách dữ liệu công khai của quán, quản lý gói dịch vụ/tài khoản thợ và Deep Module `BarberAvailabilityPolicy` gồm **9 endpoints**.

**Thư mục sở hữu**:
- `server/src/modules/shop/` — chỉ đọc `shop_config` và `shop_holidays` cho `GET /shop/info`.
- `server/src/modules/catalog/` — gói dịch vụ (`services`), danh sách thợ công khai.
- `server/src/modules/barber-schedule/` — chỉ chứa `BarberAvailabilityPolicy` (đọc dữ liệu seed `barber_weekly_schedules`, `barber_time_offs`).
- `server/src/modules/admin-staff/` — quản lý tài khoản `role = 'BARBER'`.

**Phụ thuộc đầu vào**:
- Từ **Người 1**: `@barbershop/shared`, `pool`, `withTransaction`, `validate`, `requireAuth`, `requireRole`, `AppError`, `hashPassword`.

**Dữ liệu seed**:
- `shop_config`, `shop_holidays`, `barber_weekly_schedules`, `barber_time_offs` được seed cố định trong `server/src/db/seed.ts` (có thể để trống `shop_holidays`/`barber_time_offs`).
- Tài khoản `ADMIN` được seed sẵn.
- `BarberAvailabilityPolicy` đọc các bảng trên để tính khung giờ hiệu lực.

---

## 2. Danh sách 9 Endpoints cần triển khai

### 2.1. Nhóm Công khai Read-Only (`3 endpoints`)

| Method | Endpoint | Quyền | Yêu cầu triển khai |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/shop/info` | Public | Trả cấu hình `shop_config` (`openTime`, `closeTime`, `workDays`, `minAdvanceBookingMinutes`, `maxAdvanceBookingDays`) và danh sách `shop_holidays` sắp tới (`closed_date >= CURDATE()`, sắp tăng dần). |
| `GET` | `/api/v1/services` | Public | Trả danh sách `services` có `is_active = true`. |
| `GET` | `/api/v1/barbers` | Public | Trả danh sách `users` có `role = 'BARBER'` và `is_active = true` (tuyệt đối không trả `password_hash`). |

### 2.2. Nhóm Quản trị gói dịch vụ (`3 endpoints` — `requireRole('ADMIN')`)

| Method | Endpoint | Yêu cầu triển khai |
| :--- | :--- | :--- |
| `GET` | `/api/v1/admin/services` | Trả toàn bộ gói dịch vụ (cả `is_active = true` và `false`). |
| `POST` | `/api/v1/admin/services` | Tạo gói mới (`name`, `description?`, `price >= 0`, `durationMinutes > 0 && durationMinutes % 15 === 0`), trả `201`. |
| `PATCH` | `/api/v1/admin/services/:id` | Sửa `name`, `description`, `price`, `durationMinutes`, `isActive`; không sửa snapshot của `bookings` cũ (`BR-05`). Không tìm thấy trả `404 NOT_FOUND`. |

### 2.3. Nhóm Quản trị tài khoản thợ (`3 endpoints` — `requireRole('ADMIN')`)

| Method | Endpoint | Yêu cầu triển khai |
| :--- | :--- | :--- |
| `GET` | `/api/v1/admin/barbers` | Trả toàn bộ tài khoản `role = 'BARBER'` (cả active và inactive), không lộ `password_hash`. |
| `POST` | `/api/v1/admin/barbers` | Tạo tài khoản `role = 'BARBER'` với mật khẩu băm bằng `hashPassword`; trùng SĐT trả `409 PHONE_ALREADY_EXISTS` (`BR-01`). |
| `PATCH` | `/api/v1/admin/barbers/:id` | Cập nhật `name` và/hoặc `isActive` trực tiếp. Nếu không tìm thấy trả `404 NOT_FOUND`. |

---

## 3. Hợp đồng nội bộ cung cấp cho BE-2 (`BarberAvailabilityPolicy`)

Triển khai theo đúng interface ở `server/src/modules/contracts.ts`:

1. **`getEffectiveWorkingWindows(conn, barberId, date)`**:
   - Đọc `shop_config`, kiểm tra `date` thuộc `work_days` và không nằm trong `shop_holidays`. Nếu đóng cửa, trả `{ isShopOpen: false, closedReason, holidayReason, shopConfig, windows: [] }`.
   - Đọc `barber_weekly_schedules` theo `day_of_week` của `date`. Nếu không có hoặc `is_working = false`, trả `windows: []`.
   - Tính giao `(lịch cố định thứ đó ∩ [shop.open_time, shop.close_time])` rồi trừ các khoảng `barber_time_offs` giao cắt ngày `date` (nếu bảng rỗng thì bỏ qua).
   - Trả `windows: Array<{ start: DateTime, end: DateTime }>` đã chuẩn hóa và sắp xếp tăng dần.
2. **`assertIntervalWithinWorkingHours(conn, barberId, startTime, endTime)`**:
   - Xác nhận `[startTime, endTime)` nằm trọn trong một khoảng của `windows` và ngày đó quán mở cửa. Nếu không thỏa, ném `AppError(422, 'SLOT_UNAVAILABLE', ...)`.

---

## 4. Tiêu chí hoàn thành (DoD)

- Mọi câu SQL dùng tham số hóa (`?`) qua `mysql2/promise`.
- 9 endpoints trên chạy đúng đặc tả; `PATCH /admin/barbers/:id` cập nhật trực tiếp.
- Truy vết kiểm thử: `TC-14`, `TC-15` (và phần lọc dữ liệu công khai của `TC-07`).
