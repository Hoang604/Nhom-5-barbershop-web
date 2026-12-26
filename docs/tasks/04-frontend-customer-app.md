# Đầu việc 4 — Frontend 1 (FE-1): FE Foundation & Cụm Khách hàng (Người 4)

> Quay về [Tổng quan phân chia công việc](./README.md).

## 1. Vai trò & Phạm vi sở hữu

Bạn đảm nhiệm **khung nền tảng Frontend dùng chung** (mở khóa cho FE-2) và toàn bộ **trải nghiệm phía Khách hàng** (Public, Guest, Customer + trang Đăng nhập/Đăng ký chung cho cả 3 vai trò).

**Thư mục & file sở hữu**:
- Entry & Shell: `client/index.html`, `client/vite.config.ts`, `client/src/main.tsx`, `client/src/App.tsx`, `client/src/router.tsx`.
- Hạ tầng FE dùng chung: `client/src/lib/**` (`api.ts`, `format.ts`, `guest-storage.ts`), `client/src/auth/**` (`AuthContext.tsx`, `ProtectedRoute.tsx`), `client/src/components/**`.
- Tính năng sở hữu: `client/src/features/auth/**`, `client/src/features/public/**`, `client/src/features/booking/**`, `client/src/features/customer/**`.

**Phụ thuộc đầu vào**:
- Từ **Người 1**: `@barbershop/shared` (Zod schemas, types, `ERROR_CODES`, `GUEST_BOOKINGS_STORAGE_KEY`).

---

## 2. Giai đoạn 0 — Khung Frontend dùng chung

- [ ] Khởi tạo `client/index.html`, `src/main.tsx`, cấu hình router và CSS.
- [ ] Viết `client/src/lib/api.ts`:
  - Fetch wrapper mặc định gửi `credentials: 'include'` và `Content-Type: application/json`.
  - Đọc envelope `{ data }` / `{ error: { code, message, details } }`, ném `ApiClientError(status, code, message, details)`.
- [ ] Viết `client/src/lib/format.ts`: tiền tệ VND, ngày `DD/MM/YYYY`/`YYYY-MM-DD`, giờ `HH:mm`, nhãn thứ tiếng Việt, nhãn `BookingStatus`.
- [ ] Viết `client/src/auth/AuthContext.tsx` và `ProtectedRoute.tsx`:
  - Gọi `GET /api/v1/auth/me` khi khởi động app để khôi phục phiên.
  - Cung cấp `user`, `isLoading`, `login`, `register`, `logout`.
  - `ProtectedRoute` hỗ trợ `allowedRoles`: chưa đăng nhập chuyển về `/login`; sai role thông báo hoặc chuyển về trang chính của role.
- [ ] Dựng UI primitives responsive trong `client/src/components/`: `AppLayout` (menu theo role), `BookingStatusBadge`, `ErrorBanner`, `ConfirmModal`, `LoadingSpinner`, `EmptyState`.
- [ ] Khai báo placeholder các route `/barber/*`, `/admin/*` trong `src/router.tsx` để FE-2 cắm component: `/barber/bookings`, `/admin/bookings`, `/admin/services`, `/admin/barbers`.

---

## 3. Chi tiết 5 nhóm màn hình phụ trách

### 3.1. Trang chủ `/` & Danh mục dịch vụ `/services` (`FR-01`, `FR-02`)
- [ ] Gọi `GET /api/v1/shop/info`, `GET /api/v1/services`, `GET /api/v1/barbers`.
- [ ] Hiển thị giờ mở/đóng cửa, ngày làm việc, ngày nghỉ lễ sắp tới (nếu có) và ghi chú **thanh toán tại quán**.
- [ ] Thẻ gói dịch vụ hiển thị tên, mô tả, giá (VND), thời lượng (phút) và nút **"Đặt ngay"** dẫn sang `/book?serviceId=...`.

### 3.2. Luồng Đặt lịch `/book` (`FR-03`, `FR-04`, `FR-05`)
- [ ] Component tái sử dụng `AvailabilitySlotGrid`:
  - Nhận `(serviceId, barberId, date)` → gọi `GET /api/v1/availability`.
  - Hiển thị lưới khung giờ bước **15 phút** từ `open_time` đến trước `close_time`.
  - Ô `AVAILABLE`: cho phép click/focus, thể hiện trạng thái đang chọn.
  - Ô `UNAVAILABLE`: đặt `disabled`, màu trung tính, nhãn ngắn ("Bận" / "Ngoài ca" / "Đã qua giờ").
  - Khi `isShopOpen === false`: hiển thị thông báo đóng cửa kèm `holidayReason` (nếu có), không cho chọn giờ.
- [ ] Bước xác nhận liên hệ: `customerName`, `phoneNumber`, `note` (tùy chọn); nếu Customer đăng nhập thì tự điền tên/SĐT. Validate bằng schema `@barbershop/shared`.
- [ ] Xử lý `POST /api/v1/bookings`:
  - `201`: hiển thị xác nhận gồm `bookingCode`, tên gói/giá/thời lượng, tên thợ, giờ hẹn. Nếu là Guest, lưu `{ bookingCode, phoneNumber, createdAt }` vào `localStorage` qua `guest-storage.ts`.
  - `409 BOOKING_CONFLICT`: báo khung giờ vừa bị người khác đặt và tự gọi lại `GET /api/v1/availability` để làm mới lưới.
  - `409 CUSTOMER_OVERLAP`: báo khách đã có lịch trùng giờ.

### 3.3. Lịch của tôi `/my-bookings` (`FR-05`, `FR-06`, `FR-08`)
- [ ] **Chế độ Guest**:
  - Đọc danh sách `(bookingCode, phoneNumber)` từ `localStorage` và gọi `POST /api/v1/bookings/guest/lookup` để tải chi tiết mới nhất từ server.
  - Cung cấp form **Tra cứu thủ công** nhập `Mã đặt lịch + SĐT`; khi gặp `404 GUEST_VERIFICATION_FAILED` hiển thị thông báo chung không tìm thấy lịch khớp.
- [ ] **Chế độ Customer** (đã đăng nhập): gọi `GET /api/v1/me/bookings` kèm bộ lọc trạng thái và khoảng ngày.

### 3.4. Đăng nhập `/login` & Đăng ký `/register` (`FR-07`)
- [ ] Form đăng nhập (`phoneNumber`, `password`) dùng chung cho cả 3 vai trò; sau khi đăng nhập điều hướng:
  - `ADMIN` → `/admin/bookings`
  - `BARBER` → `/barber/bookings`
  - `CUSTOMER` → `/my-bookings` (hoặc trang trước đó).
- [ ] Form đăng ký Customer (`name`, `phoneNumber`, `password`, nhập lại mật khẩu) validate bằng `@barbershop/shared`, hiển thị rõ `409 PHONE_ALREADY_EXISTS`.

---

## 4. Tiêu chí hoàn thành (DoD)

- Giao diện hiển thị tốt trên di động và máy tính, đặc biệt lưới giờ 15 phút ở `/book`.
- Không lưu thông tin nhạy cảm vào URL query; Guest chỉ lưu bộ tối thiểu vào `localStorage`.
- `npm run typecheck && npm run build` trên `client/` không lỗi.
- Kiểm tra đầu-cuối các luồng UI: `TC-01`..`TC-10`.
