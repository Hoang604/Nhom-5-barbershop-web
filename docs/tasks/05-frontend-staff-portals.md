# Đầu việc 5 — Frontend 2 (FE-2): Barber Portal & Admin Portal (Người 5)

> Quay về [Tổng quan phân chia công việc](./README.md).

## 1. Vai trò & Phạm vi sở hữu

Bạn phụ trách giao diện vận hành nội bộ cho `BARBER` và `ADMIN` — **4 màn hình**.

**Thư mục sở hữu**:
- `client/src/features/barber/**` — 1 màn hình Barber Portal.
- `client/src/features/admin/**` — 3 màn hình Admin Portal.

**Phụ thuộc đầu vào**:
- Từ **Người 1**: `@barbershop/shared`.
- Từ **FE-1**: khung `client/` gồm `apiClient`, `AuthContext`, `ProtectedRoute`, `AppLayout`, `format.ts`, UI primitives (`BookingStatusBadge`, `ErrorBanner`, `ConfirmModal`, `LoadingSpinner`, `EmptyState`).

---

## 2. Cổng Thợ cắt tóc — Barber Portal (`1 màn hình`, `allowedRoles={['BARBER']}`)

### 2.1. Danh sách lịch hẹn được giao `/barber/bookings` (`FR-09`, `FR-10`)
- [ ] Gọi `GET /api/v1/barber/bookings` kèm bộ lọc theo **ngày** (mặc định hôm nay) và **trạng thái** (`Tất cả`, `CONFIRMED`, `IN_PROGRESS`, `COMPLETED`, `NO_SHOW`).
- [ ] Hiển thị bảng/thẻ lịch hẹn: khung giờ (`startTime`–`endTime`), mã lịch, tên khách, SĐT, gói dịch vụ (snapshot tên, giá, thời lượng), ghi chú của khách cho thợ (`note`), và `BookingStatusBadge`.
- [ ] Các nút chuyển trạng thái gọi `PATCH /api/v1/barber/bookings/:id/status` đúng máy trạng thái Thợ (`BR-06`):
  - Khi `CONFIRMED`: hiển thị **"Bắt đầu làm"** (`IN_PROGRESS`), **"Hoàn thành"** (`COMPLETED`), **"Khách không đến"** (`NO_SHOW`).
  - Khi `IN_PROGRESS`: hiển thị **"Hoàn thành"** (`COMPLETED`).
  - Khi nhận `409 BOOKING_NOT_STARTED`: hiển thị rõ chỉ được cập nhật trạng thái từ giờ hẹn trở đi.

---

## 3. Cổng Quản trị — Admin Portal (`3 màn hình`, `allowedRoles={['ADMIN']}`)

### 3.1. Xem toàn bộ lịch hẹn `/admin/bookings` (`FR-13`)
- [ ] Gọi `GET /api/v1/admin/bookings` và `GET /api/v1/admin/barbers` (đổ dropdown chọn thợ).
- [ ] Thanh bộ lọc hỗ trợ đồng bộ qua URL search params:
  - `date` (1 ngày cụ thể) hoặc khoảng `from`–`to`, `barberId`, `status`, `phone` (tìm theo SĐT khách).
- [ ] Hiển thị danh sách lịch kèm trạng thái.

### 3.2. Quản lý danh mục gói dịch vụ `/admin/services` (`FR-11`)
- [ ] Gọi `GET /api/v1/admin/services` hiển thị cả gói đang mở và đã tắt.
- [ ] Modal/Form **Tạo gói mới** (`POST /api/v1/admin/services`) và **Chỉnh sửa** (`PATCH /api/v1/admin/services/:id`):
  - Validate bằng `@barbershop/shared`: `name`, `description` (tùy chọn), `price` (VND nguyên không âm), `durationMinutes` (bội số 15 phút).
  - Ghi chú nhẹ cho Admin: sửa/tắt gói không làm thay đổi thông tin các lịch đã đặt trước đó (`BR-05`).
- [ ] Nút bật/tắt nhanh `isActive` trực tiếp trên từng dòng.

### 3.3. Quản lý tài khoản Thợ `/admin/barbers` (`FR-12`)
- [ ] Gọi `GET /api/v1/admin/barbers` hiển thị danh sách thợ (họ tên, SĐT, trạng thái hoạt động).
- [ ] Modal/Form **Tạo tài khoản Thợ mới** (`POST /api/v1/admin/barbers` gồm `name`, `phoneNumber`, `password`), xử lý lỗi `409 PHONE_ALREADY_EXISTS`.
- [ ] Cho phép sửa tên và bật/tắt `isActive` (`PATCH /api/v1/admin/barbers/:id`).

---

## 4. Tiêu chí hoàn thành (DoD)

- Tất cả màn hình dùng `apiClient`, `AuthContext`, `ProtectedRoute`, `BookingStatusBadge` và component nền từ FE-1.
- Hoạt động mượt trên desktop và mobile, đặc biệt bảng lịch hẹn của Thợ.
- Xử lý rõ các mã lỗi: `PHONE_ALREADY_EXISTS`, `BOOKING_NOT_STARTED`, `INVALID_STATUS_TRANSITION`, `VALIDATION_ERROR`.
- `npm run typecheck && npm run build` trên `client/` xanh; kiểm tra đầu-cuối các luồng UI: `TC-11`..`TC-15`.
