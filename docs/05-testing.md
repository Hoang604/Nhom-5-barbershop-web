# 05. Kế hoạch & Kịch bản Kiểm thử (Test Plan & Test Cases)

Tài liệu này xác định phạm vi kiểm thử cho hệ thống **Barbershop Web** (21 endpoint), bám sát [01-srs.md](./01-srs.md) và [04-api.md](./04-api.md).

---

## 1. Chiến lược & Phạm vi kiểm thử

| Cấp độ kiểm thử | Mục tiêu | Trọng tâm kiểm chứng |
| :--- | :--- | :--- |
| **Unit Test** | Kiểm tra hàm thuần & Zod schema | Thuật toán sinh lưới khung giờ 15 phút (`BR-03`), quy tắc chuyển trạng thái Barber (`BR-06`), kiểm tra giao cắt khoảng thời gian. |
| **Integration Test (API + MySQL)** | Kiểm tra luồng đầu-cuối qua Express + MySQL Docker | Xác thực/RBAC, đặt lịch + snapshot gói, chống tự trùng lịch, Guest lookup, Thợ cập nhật trạng thái, Admin quản lý gói/thợ và xem lịch. |
| **Concurrency Test** | Kiểm tra tranh chấp đồng thời | Bắn đồng thời nhiều `POST /api/v1/bookings` cùng `(barberId, startTime)` bằng `Promise.all` để xác nhận tối đa 1 lịch thành công (`BR-04`). |
| **E2E / UI Test** | Kiểm tra trải nghiệm trình duyệt | Lưới giờ disable đúng ô Bận, Guest lưu/đọc lại lịch từ `localStorage`, Customer xem lịch của mình, Barber đổi trạng thái, Admin quản lý gói/thợ. |

- **Môi trường kiểm thử**: Node.js `>= 22`, MySQL `8.4` qua `docker compose up -d`; schema áp dụng bằng `npm run db:migrate` và seed bằng `npm run db:seed`.
- **Thư mục test**: `server/tests/**` (dùng `node:test` hoặc runner thống nhất trong workspace).

---

## 2. Danh sách Kịch bản Kiểm thử (Test Cases)

### 2.1. Nhóm Lưới khung giờ Trống / Bận & Đặt lịch

| Mã TC | Mô tả kịch bản | Điều kiện / Đầu vào | Kết quả mong đợi | Truy vết | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-01` | Xem lưới giờ ngày mở cửa có lịch cố định, lịch nghỉ seed & lịch đã đặt | Quán mở 08:30–20:30, bước 15p, gói 45p, thợ làm 09:00–19:00, có lịch nghỉ seed 12:00–13:30 và 1 lịch active 10:00–10:45 | Chỉ các mốc 15p thỏa `[t, t+45p]` nằm trong lịch cố định, không giao lịch nghỉ và lịch đã đặt là `AVAILABLE`; các mốc còn lại `UNAVAILABLE` và bị disable trên UI. | `FR-03`, `BR-03` | Chưa chạy |
| `TC-02` | Xem lưới giờ vào ngày nghỉ lễ seed | Chọn ngày có trong `shop_holidays` (seed) | `isShopOpen = false`, hiển thị lý do nghỉ, không có khung giờ chọn được. | `FR-03`, `BR-03` | Chưa chạy |
| `TC-03` | Xem lưới giờ quá khứ / sát giờ hơn `min_advance` / vượt `max_days` | Mốc `< now + min_advance_booking_minutes` hoặc ngày `> today + max_advance_booking_days` | Các mốc vi phạm đều `UNAVAILABLE`, không thể chọn hoặc đặt. | `FR-03`, `BR-03` | Chưa chạy |
| `TC-04` | Guest đặt lịch thành công | Chọn slot `AVAILABLE`, nhập tên + SĐT hợp lệ | Trả `201`, `status = CONFIRMED`, `customer_id = NULL`, có `bookingCode` duy nhất, lưu snapshot gói; trình duyệt lưu `(bookingCode, phoneNumber)` vào `localStorage`. | `FR-04`, `FR-05`, `BR-05` | Chưa chạy |
| `TC-05` | Chống đặt trùng lịch đồng thời (Concurrency) | Gửi đồng thời 2 request `POST /api/v1/bookings` cùng `barberId`, cùng `startTime` trống bởi 2 SĐT khác nhau | Đúng **1 request trả `201 Created`**, request còn lại trả **`409 BOOKING_CONFLICT`**; DB chỉ có 1 bản ghi cho khung giờ đó. | `NFR-01`, `BR-04` | Chưa chạy |
| `TC-06` | Chặn cùng 1 khách đặt 2 lịch chồng giờ với 2 thợ khác nhau | SĐT `0901234567` đã có lịch 10:00–11:00 với Thợ A; đặt tiếp 10:30–11:00 với Thợ B | Server từ chối **`409 CUSTOMER_OVERLAP`**, không tạo bản ghi thứ 2. | `FR-04`, `BR-07` | Chưa chạy |
| `TC-07` | Đặt lịch với gói hoặc thợ đã bị tắt (`is_active = false`) | Gửi `serviceId` hoặc `barberId` có `is_active = false` | Server từ chối (`404`/`422`), không tạo lịch; danh sách công khai `/services` hoặc `/barbers` cũng không trả mục đã tắt. | `FR-01`, `FR-02`, `BR-08` | Chưa chạy |

### 2.2. Nhóm Tra cứu lịch & Tài khoản Khách

| Mã TC | Mô tả kịch bản | Điều kiện / Đầu vào | Kết quả mong đợi | Truy vết | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-08` | Guest tra cứu đúng cặp Mã đặt lịch + SĐT | Gửi `POST /bookings/guest/lookup` khớp cả `bookingCode` và `phoneNumber` | Trả `200 OK` cùng đầy đủ chi tiết lịch. | `FR-06`, `BR-02` | Chưa chạy |
| `TC-09` | Guest tra cứu sai SĐT hoặc chỉ có SĐT | Gửi đúng `bookingCode` nhưng sai `phoneNumber` (hoặc ngược lại) | Server từ chối **`404 GUEST_VERIFICATION_FAILED`**, không rò rỉ dữ liệu lịch. | `FR-06`, `BR-02`, `NFR-04` | Chưa chạy |
| `TC-10` | Đăng ký công khai cố truyền `role: "ADMIN"` | Gửi `POST /auth/register` kèm trường `role: "ADMIN"` | Server bỏ qua hoặc từ chối; tài khoản tạo ra luôn chỉ có `role = 'CUSTOMER'`. | `FR-07`, `BR-01`, `NFR-03` | Chưa chạy |

### 2.3. Nhóm Nghiệp vụ Thợ cắt tóc (Barber)

| Mã TC | Mô tả kịch bản | Điều kiện / Đầu vào | Kết quả mong đợi | Truy vết | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-11` | Thợ cập nhật trạng thái thực hiện hợp lệ từ giờ hẹn trở đi | `now >= start_time`, lịch của chính thợ: `CONFIRMED -> IN_PROGRESS -> COMPLETED` (hoặc `CONFIRMED -> NO_SHOW`) | Cập nhật thành công (`200 OK`). | `FR-10`, `BR-06` | Chưa chạy |
| `TC-12` | Chặn thợ cập nhật trạng thái trước giờ hẹn | `now < start_time`, thợ chuyển sang `IN_PROGRESS`/`NO_SHOW` | Server từ chối **`409 BOOKING_NOT_STARTED`**. | `FR-10`, `BR-06` | Chưa chạy |
| `TC-13` | Chặn thợ sửa lịch của thợ khác hoặc gửi trạng thái không hợp lệ | Thợ A gửi `status: "CONFIRMED"` hoặc gọi PATCH trên lịch của Thợ B | Server từ chối: `status` ngoài tập cho phép trả `400 VALIDATION_ERROR`; sửa lịch của thợ khác trả `403 FORBIDDEN`. | `FR-10`, `BR-06` | Chưa chạy |

### 2.4. Nhóm Quản trị Admin & Toàn vẹn dữ liệu

| Mã TC | Mô tả kịch bản | Điều kiện / Đầu vào | Kết quả mong đợi | Truy vết | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-14` | Bảo toàn snapshot gói khi Admin sửa giá/tên hoặc tắt gói | Có lịch `CONFIRMED` đặt gói "Cắt gội" 100k / 45p; Admin sửa thành 150k / 60p rồi đặt `isActive = false` qua `PATCH /admin/services/:id` | Lịch đã đặt vẫn giữ `service_name = "Cắt gội"`, `service_price = 100000`, `duration_minutes = 45`, `end_time` không đổi; gói bị ẩn khỏi `/services`. | `FR-11`, `BR-05`, `NFR-02` | Chưa chạy |
| `TC-15` | Kiểm soát phân quyền RBAC trên API Admin | Customer hoặc Barber gọi `POST /admin/services`, `PATCH /admin/barbers/:id` hoặc `GET /admin/bookings` | Server từ chối **`403 FORBIDDEN`**; chỉ `ADMIN` gọi thành công. | `NFR-03`, `BR-01` | Chưa chạy |

---

## 3. Tổng hợp phạm vi

Tổng cộng **15 Test Case**: `TC-01`..`TC-15`.
