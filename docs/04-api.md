# 04. Đặc tả REST API (API Specification)

Tài liệu này định nghĩa hợp đồng giao tiếp HTTP/JSON giữa **Client (`client/`)** và **Server (`server/`)** của **Barbershop Web** gồm **21 endpoint** (5 endpoint lõi + 9 endpoint BE-1 + 7 endpoint BE-2), thống nhất schema với `@barbershop/shared`.

---

## 1. Quy ước chung

- **Base URL**: `/api/v1` (local dev: `http://localhost:3000/api/v1`).
- **Định dạng dữ liệu**: `Content-Type: application/json; charset=utf-8` (giới hạn body `100kb`).
- **Định dạng ngày giờ**:
  - Ngày: `YYYY-MM-DD`.
  - Giờ trong ngày: `HH:mm` (24h).
  - Thời điểm lịch hẹn/ca làm: ISO-8601 có offset `+07:00` (vd `2026-12-20T09:30:00+07:00`).
- **Xác thực & Phân quyền**:
  - Server-side session lưu trong MySQL (`002_sessions.sql`), cookie `HttpOnly`, `SameSite=Lax`; client gửi `credentials: 'include'`.
  - Server kiểm tra lại `users.is_active = true` và `users.role` ở mọi request cần xác thực.
  - Guest truyền `{ bookingCode, phoneNumber }` trong JSON body (không đưa lên URL query).
- **Cấu trúc phản hồi**:

```json
// Thành công (200 OK / 201 Created)
{
  "data": {}
}

// Lỗi (4xx / 5xx)
{
  "error": {
    "code": "BOOKING_CONFLICT",
    "message": "Khung giờ này vừa được đặt bởi khách hàng khác.",
    "details": []
  }
}
```

> **Dữ liệu seed**: `shop_config`, `shop_holidays`, `barber_weekly_schedules`, `barber_time_offs` và tài khoản `ADMIN` được seed cố định; các bảng cấu hình/lịch nghỉ có thể rỗng.

---

## 2. Danh mục 21 Endpoints

### 2.1. Hệ thống & Xác thực (`5 endpoints`)

| Method | Endpoint | Quyền | Request Body | Response chính |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Public | — | `200` `{ data: { status: "ok" } }` (kiểm tra kết nối DB) |
| `POST` | `/api/v1/auth/register` | Public | `{ name, phoneNumber, password }` *(chỉ tạo `CUSTOMER`)* | `201` `{ user }` + set auth cookie |
| `POST` | `/api/v1/auth/login` | Public | `{ phoneNumber, password }` | `200` `{ user }` + set auth cookie |
| `POST` | `/api/v1/auth/logout` | Authenticated | — | `204 No Content` + xóa cookie |
| `GET` | `/api/v1/auth/me` | Authenticated | — | `200` `{ user: { id, name, phoneNumber, role, isActive } }` |

### 2.2. Nhóm Công khai & Tra cứu khung giờ (`4 endpoints`)

| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/shop/info` | Public | Lấy cấu hình quán (`openTime`, `closeTime`, `workDays`, `minAdvanceBookingMinutes`, `maxAdvanceBookingDays`) và ngày nghỉ sắp tới (`shop_holidays` seed). |
| `GET` | `/api/v1/services` | Public | Lấy danh sách gói dịch vụ đang mở (`is_active = true`). |
| `GET` | `/api/v1/barbers` | Public | Lấy danh sách thợ đang hoạt động (`role = 'BARBER'`, `is_active = true`), không trả `password_hash`. |
| `GET` | `/api/v1/availability` | Public | Tính và trả lưới khung giờ **AVAILABLE / UNAVAILABLE**. |

**Chi tiết `GET /api/v1/availability`**:
- **Query params**: `serviceId`, `barberId`, `date` (`YYYY-MM-DD`).
- **Response (`200 OK`)**:

```json
{
  "data": {
    "date": "2026-12-20",
    "barberId": 2,
    "serviceId": 1,
    "durationMinutes": 45,
    "isShopOpen": true,
    "holidayReason": null,
    "slots": [
      { "startTime": "2026-12-20T08:00:00+07:00", "endTime": "2026-12-20T08:45:00+07:00", "status": "UNAVAILABLE", "reason": "OUTSIDE_SCHEDULE" },
      { "startTime": "2026-12-20T08:30:00+07:00", "endTime": "2026-12-20T09:15:00+07:00", "status": "AVAILABLE", "reason": null },
      { "startTime": "2026-12-20T09:00:00+07:00", "endTime": "2026-12-20T09:45:00+07:00", "status": "UNAVAILABLE", "reason": "BOOKED" }
    ]
  }
}
```

### 2.3. Nhóm Đặt lịch & Quản lý lịch phía Khách (`3 endpoints`)

| Method | Endpoint | Quyền | Request Body / Params | Mô tả & Hành vi |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/bookings` | Public / Customer (`optionalAuth`) | `{ serviceId, barberId, startTime, customerName, phoneNumber, note? }` | Đặt lịch xác nhận ngay (`CONFIRMED`), chụp snapshot gói, sinh `bookingCode`. Nếu Customer đăng nhập thì gắn `customer_id`. Trả `201 Created`. |
| `POST` | `/api/v1/bookings/guest/lookup` | Public (Guest) | `{ bookingCode, phoneNumber }` | Xác thực kép Mã + SĐT, trả chi tiết lịch (`bookingResponseSchema`). Không khớp trả `404 GUEST_VERIFICATION_FAILED`. |
| `GET` | `/api/v1/me/bookings` | `CUSTOMER` | Query: `?status=&from=&to=` | Lấy danh sách lịch gắn `customer_id` hiện tại. |

### 2.4. Nhóm Nghiệp vụ Thợ cắt tóc (`2 endpoints`)

*Toàn bộ nhóm `/api/v1/barber/*` yêu cầu `role = 'BARBER'` và `is_active = true`; dữ liệu giới hạn theo `barber_id = current_user.id`.*

| Method | Endpoint | Request Body / Query | Mô tả & Quy tắc |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/barber/bookings` | Query: `?date=&status=` | Xem danh sách lịch hẹn được giao cho chính thợ, sắp theo `start_time`. |
| `PATCH` | `/api/v1/barber/bookings/:id/status` | `{ status: "IN_PROGRESS" \| "COMPLETED" \| "NO_SHOW" }` | Cập nhật trạng thái từ thời điểm `start_time` trở đi. |

### 2.5. Nhóm Quản trị hệ thống (`7 endpoints`)

#### Quản lý gói dịch vụ (`3 endpoints` — `ADMIN`)

| Method | Endpoint | Request Body | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/admin/services` | — | Xem toàn bộ gói dịch vụ (cả bật và tắt). |
| `POST` | `/api/v1/admin/services` | `{ name, description?, price, durationMinutes, isActive? }` | Tạo gói mới (`durationMinutes` dương, chia hết cho 15; `price >= 0`), trả `201`. |
| `PATCH` | `/api/v1/admin/services/:id` | `{ name?, description?, price?, durationMinutes?, isActive? }` | Sửa/bật-tắt gói, không ảnh hưởng snapshot lịch cũ (`BR-05`). |

#### Quản lý tài khoản Thợ (`3 endpoints` — `ADMIN`)

| Method | Endpoint | Request Body | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/admin/barbers` | — | Xem danh sách tài khoản Thợ (cả active/inactive), không trả `password_hash`. |
| `POST` | `/api/v1/admin/barbers` | `{ name, phoneNumber, password }` | Tạo tài khoản `BARBER` mới; trùng SĐT trả `409 PHONE_ALREADY_EXISTS`. |
| `PATCH` | `/api/v1/admin/barbers/:id` | `{ name?, isActive? }` | Cập nhật tên và/hoặc bật/tắt `isActive` trực tiếp. |

#### Xem lịch hẹn (`1 endpoint` — `ADMIN`)

| Method | Endpoint | Query | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/admin/bookings` | `?date=&from=&to=&barberId=&status=&phone=` | Xem và lọc toàn bộ lịch hẹn của quán (kèm tên thợ). |

---

## 3. Bảng mã lỗi nghiệp vụ (Domain Error Codes)

| HTTP Status | Mã lỗi (`error.code`) | Tình huống xảy ra |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Dữ liệu đầu vào không khớp schema Zod |
| `401` | `UNAUTHORIZED` | Chưa đăng nhập hoặc phiên hết hạn/không hợp lệ |
| `403` | `FORBIDDEN` | Vai trò không đủ quyền hoặc thao tác trên tài nguyên không thuộc sở hữu |
| `404` | `NOT_FOUND` | Không tìm thấy tài nguyên (`service`, `barber`, `booking`) |
| `404` | `GUEST_VERIFICATION_FAILED` | Cặp `bookingCode` + `phoneNumber` không khớp |
| `409` | `PHONE_ALREADY_EXISTS` | Đăng ký hoặc tạo thợ với SĐT đã tồn tại |
| `409` | `BOOKING_CONFLICT` | Khung giờ vừa bị người khác đặt hoặc không còn khả dụng |
| `409` | `CUSTOMER_OVERLAP` | Khách hàng đã có lịch hẹn hoạt động khác chồng chéo thời gian |
| `409` | `BOOKING_NOT_STARTED` | Thợ cố cập nhật trạng thái thực hiện trước thời điểm `start_time` |
| `409` | `INVALID_STATUS_TRANSITION` | Chuyển trạng thái không hợp lệ theo máy trạng thái |
| `422` | `SLOT_UNAVAILABLE` | Khung giờ yêu cầu vi phạm điều kiện mở cửa, cửa sổ đặt lịch, lịch cố định hoặc lịch nghỉ seed |
