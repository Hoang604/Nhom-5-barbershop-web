# Đầu việc 3 — Backend 2 (BE-2): Slot Engine & Booking Lifecycle (Người 3)

> Quay về [Tổng quan phân chia công việc](./README.md).

## 1. Vai trò & Phạm vi sở hữu

Bạn phụ trách thuật toán lưới khung giờ 15 phút, tạo lịch hẹn, tra cứu lịch Guest/Customer, thợ xem và cập nhật trạng thái lịch, Admin xem toàn bộ lịch — gồm **7 endpoints**.

**Thư mục sở hữu**:
- `server/src/modules/bookings/` (`slot-engine.ts`, `state-machine.ts`, `booking.repository.ts`, `booking.service.ts`, `booking.controller.ts`, `booking.routes.ts`).

**Phụ thuộc đầu vào**:
- Từ **Người 1**: `@barbershop/shared`, `pool`, `withTransaction`, `lockBarbersForUpdate`, `validate`, `optionalAuth`, `requireAuth`, `requireRole`, `AppError`.
- Từ **BE-1**: `BarberAvailabilityPolicy` (`getEffectiveWorkingWindows`, `assertIntervalWithinWorkingHours`).

**Dữ liệu seed**: `shop_config`, lịch làm tuần và lịch nghỉ thợ lấy từ `server/src/db/seed.ts`.

---

## 2. Danh sách 7 Endpoints cần triển khai

### 2.1. Thuật toán lưới khung giờ Trống / Bận (`1 endpoint`)

| Method | Endpoint | Quyền | Yêu cầu triển khai |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/availability` | Public | Query: `serviceId`, `barberId`, `date` (`YYYY-MM-DD`).<br>1. Kiểm tra gói dịch vụ (`is_active = true`) và thợ (`role = 'BARBER'`, `is_active = true`); không tồn tại/đã tắt trả `404 NOT_FOUND`.<br>2. Gọi `BarberAvailabilityPolicy.getEffectiveWorkingWindows(conn, barberId, date)`.<br>3. Đọc các lịch `CONFIRMED`/`IN_PROGRESS` của `barberId` giao cắt ngày `date`.<br>4. Sinh các mốc `t` từ `open_time` đến trước `close_time` theo bước cố định **15 phút**, đánh giá 4 điều kiện `BR-03`: quán mở cửa, `[t, t + duration]` nằm trong khoảng hiệu lực của thợ, thỏa cửa sổ `min_advance_booking_minutes`/`max_advance_booking_days`, không giao lịch active nào của thợ.<br>5. Trả `availabilityResponseSchema` với `status: "AVAILABLE" \| "UNAVAILABLE"` và `reason`. |

### 2.2. Đặt lịch & Tra cứu phía Khách (`3 endpoints`)

| Method | Endpoint | Quyền | Yêu cầu triển khai & Bất biến |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/bookings` | `optionalAuth` (Guest / Customer) | Mở transaction:<br>1. Gọi `lockBarbersForUpdate(conn, [barberId])`; nếu thợ không tồn tại hoặc `is_active = false` → `404`/`422`.<br>2. Đọc `services` với `id = serviceId AND is_active = true`; không có → `404`/`422`.<br>3. Tính `endTime = startTime + duration_minutes`; kiểm tra `startTime` căn lưới 15 phút, thỏa cửa sổ `[min_advance, max_days]`, gọi `assertIntervalWithinWorkingHours(...)`.<br>4. Kiểm tra giao cắt lịch active của thợ (`BOOKING_CONFLICT` nếu trùng).<br>5. Kiểm tra tự trùng lịch của cùng khách theo `customer_phone_number` **và** `customer_id` (nếu Customer đăng nhập) → trùng trả `409 CUSTOMER_OVERLAP` (`BR-07`).<br>6. Sinh `booking_code` duy nhất (vd `BB-XXXXXX`), chụp snapshot `service_name`, `service_price`, `duration_minutes` (`BR-05`), gắn `customer_id = req.user?.role === 'CUSTOMER' ? req.user.id : null`, chèn `status = 'CONFIRMED'` và commit. Trả `201 Created`. |
| `POST` | `/api/v1/bookings/guest/lookup` | Public (Guest) | Khớp đồng thời `bookingCode` và `phoneNumber` (`BR-02`). Không khớp trả `404 GUEST_VERIFICATION_FAILED`. Nếu khớp trả chi tiết lịch theo `bookingResponseSchema`. |
| `GET` | `/api/v1/me/bookings` | `requireRole('CUSTOMER')` | Trả toàn bộ lịch có `customer_id = req.user.id`, hỗ trợ lọc `?status=&from=&to=`. |

### 2.3. Vận hành lịch phía Barber & Admin (`3 endpoints`)

| Method | Endpoint | Quyền | Yêu cầu triển khai & Bất biến |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/barber/bookings` | `requireRole('BARBER')` | Trả lịch có `barber_id = req.user.id`, lọc theo `?date=&status=`, sắp theo `start_time`. |
| `PATCH` | `/api/v1/barber/bookings/:id/status` | `requireRole('BARBER')` | 1. Không thấy → `404 NOT_FOUND`; `booking.barber_id !== req.user.id` → `403 FORBIDDEN`.<br>2. `now < booking.start_time` → `409 BOOKING_NOT_STARTED`.<br>3. Chỉ chấp nhận `CONFIRMED -> IN_PROGRESS \| COMPLETED \| NO_SHOW`, `IN_PROGRESS -> COMPLETED`; sai → `409 INVALID_STATUS_TRANSITION`.<br>4. Cập nhật có điều kiện `WHERE id = ? AND status = ?` và trả `200 OK`. |
| `GET` | `/api/v1/admin/bookings` | `requireRole('ADMIN')` | Trả toàn bộ lịch của quán (kèm tên thợ), hỗ trợ lọc `?date=&from=&to=&barberId=&status=&phone=`. Admin chỉ xem và lọc lịch. |

---

## 3. Ràng buộc Transaction & Dữ liệu

1. **Tạo lịch** là thao tác ghi duy nhất trong phạm vi BE-2 cần transaction: khóa dòng thợ bằng `lockBarbersForUpdate`, kiểm tra lại dữ liệu, chèn booking và commit; lỗi bất kỳ thì rollback.
2. **Cập nhật trạng thái thợ** dùng `UPDATE ... WHERE id = ? AND status = ?` để tránh ghi đè cạnh tranh.
3. Các thao tác ghi khác trong hệ thống là quản lý gói dịch vụ/tài khoản Thợ bởi Admin; mọi truy vấn dùng SQL tham số hóa.

---

## 4. Tiêu chí hoàn thành (DoD)

- Thuật toán sinh lưới 15 phút tách thành hàm thuần để test độc lập không cần DB.
- Chạy đồng thời 2+ request `POST /bookings` cùng slot chỉ 1 request `201`, còn lại `409 BOOKING_CONFLICT` (`TC-05`).
- Truy vết kiểm thử: `TC-01`..`TC-09`, `TC-11`..`TC-13`.
- 7 endpoints chạy đúng đặc tả.
