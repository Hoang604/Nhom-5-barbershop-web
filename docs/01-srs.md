# 01. Đặc tả Yêu cầu Phần mềm (SRS — Software Requirements Specification)

Tài liệu này đặc tả hệ thống **Barbershop Web**: 21 endpoint (5 endpoint lõi + 16 endpoint nghiệp vụ), 4 vai trò và dữ liệu cấu hình seed.

---

## 1. Tổng quan bài toán

### 1.1. Mục tiêu
Xây dựng website đặt lịch cắt tóc cho một tiệm (**Single shop**, thanh toán tại quán), giúp:
- **Khách hàng** (kể cả không đăng nhập) xem gói dịch vụ, thợ, lưới giờ trống/bận, đặt lịch xác nhận ngay và tra cứu lại lịch đã đặt.
- **Thợ (Barber)** xem danh sách lịch hẹn được giao và cập nhật trạng thái thực hiện.
- **Quản trị viên (Admin)** quản lý gói dịch vụ, tài khoản thợ và xem/lọc toàn bộ lịch hẹn của quán.
- Cấu hình quán, ngày nghỉ, lịch làm tuần và lịch nghỉ thợ được **seed cố định** trong CSDL.

### 1.2. Phạm vi hệ thống

| Trong phạm vi (In-Scope) | Ngoài phạm vi (Out-of-Scope) |
| :--- | :--- |
| 1 cơ sở duy nhất (Single shop), không chọn chi nhánh. | Quản lý đa chi nhánh (Multi-branch). |
| Guest đặt lịch và tra cứu bằng `(bookingCode, phoneNumber)`; Customer đăng ký/đăng nhập và xem lịch của mình. | Thanh toán trực tuyến, đặt cọc, cổng thanh toán, hoàn tiền. |
| Thanh toán tại quán; website chỉ hiển thị giá và thời lượng. | Gửi thông báo qua Email, SMS, Zalo hoặc OTP. |
| Chọn 1 gói dịch vụ + 1 thợ cụ thể cho mỗi lịch; mọi thợ hoạt động nhận mọi gói đang mở. | Đặt nhiều gói/lịch, chế độ "chọn bất kỳ thợ nào", ma trận kỹ năng theo từng thợ. |
| Admin quản lý gói dịch vụ và tài khoản Thợ; xem/lọc toàn bộ lịch hẹn. | Báo cáo thống kê doanh thu, tính lương/hoa hồng thợ. |
| Thợ xem lịch được giao và cập nhật trạng thái thực hiện từ giờ hẹn. | — |
| Thông báo trạng thái trực tiếp trên Web UI (`localStorage` cho Guest). | — |

Các dữ liệu seed cố định: tài khoản `ADMIN`, `shop_config`, một số `shop_holidays` (có thể rỗng), `barber_weekly_schedules` và `barber_time_offs` mặc định (có thể rỗng), một số gói `services` mẫu ban đầu.

---

## 2. Các tác nhân hệ thống (Actors)

| Tác nhân | Mã | Mô tả vai trò | Cơ chế định danh |
| :--- | :--- | :--- | :--- |
| **Khách vãng lai (Guest)** | `GUEST` | Xem dịch vụ/thợ/khung giờ, đặt lịch bằng tên + SĐT, tra cứu lịch đã đặt bằng Mã + SĐT. | `localStorage` lưu `(bookingCode, phoneNumber)` hoặc nhập thủ công. |
| **Khách hàng (Customer)** | `CUSTOMER` | Kế thừa quyền Guest; đăng ký/đăng nhập, xem danh sách lịch của tài khoản mình. | Tài khoản đăng ký công khai (`role = 'CUSTOMER'`), phiên server-side. |
| **Thợ cắt tóc (Barber)** | `BARBER` | Xem lịch hẹn được giao, cập nhật trạng thái thực hiện lịch hẹn của mình từ giờ hẹn trở đi. | Tài khoản do Admin tạo/quản lý (`role = 'BARBER'`), phiên server-side. |
| **Quản trị viên (Admin)** | `ADMIN` | Quản lý gói dịch vụ, tài khoản Thợ; xem và lọc toàn bộ lịch hẹn. | Tài khoản seed sẵn trong CSDL (`role = 'ADMIN'`), phiên server-side. |

---

## 3. Yêu cầu chức năng (Functional Requirements)

### 3.1. Nhóm Công khai & Tra cứu khung giờ (Guest / Customer)
| Mã | Tên yêu cầu | Mô tả chi tiết | Tác nhân |
| :--- | :--- | :--- | :--- |
| `FR-01` | Xem thông tin quán & gói dịch vụ | Hiển thị giờ mở cửa, ngày làm việc, ngày nghỉ sắp tới (từ seed) và danh sách gói dịch vụ đang mở (`is_active = true`) kèm mô tả, giá, thời lượng. | Guest, Customer |
| `FR-02` | Xem danh sách thợ đang hoạt động | Hiển thị danh sách thợ có `role = 'BARBER'` và `is_active = true` để chọn khi đặt lịch. | Guest, Customer |
| `FR-03` | Xem lưới khung giờ Trống / Bận | Theo `(serviceId, barberId, date)`, hiển thị lưới khung giờ bước cố định **15 phút** với trạng thái **Trống** (chọn được) và **Bận / Không khả dụng** (vô hiệu hóa). | Guest, Customer |

### 3.2. Nhóm Đặt lịch & Tra cứu phía Khách hàng
| Mã | Tên yêu cầu | Mô tả chi tiết | Tác nhân |
| :--- | :--- | :--- | :--- |
| `FR-04` | Đặt lịch hẹn (Instant Auto-Confirm) | Khách chọn 1 gói, 1 thợ, 1 khung giờ trống và nhập tên, SĐT, ghi chú tùy chọn (Customer đăng nhập tự điền tên/SĐT). Hệ thống xác nhận ngay `CONFIRMED`, sinh `bookingCode` duy nhất và snapshot gói. | Guest, Customer |
| `FR-05` | Lưu & hiển thị lịch Guest trên trình duyệt | Sau khi Guest đặt thành công, frontend lưu `(bookingCode, phoneNumber)` vào `localStorage` để lần sau tự hiển thị lịch. | Guest |
| `FR-06` | Tra cứu lịch hẹn của Guest | Tra cứu chi tiết lịch bằng cách khớp đồng thời **Mã đặt lịch + Số điện thoại** (tự động từ `localStorage` hoặc nhập thủ công). | Guest |
| `FR-07` | Đăng ký & Đăng nhập tài khoản Khách | Đăng ký công khai bằng tên, SĐT duy nhất, mật khẩu (chỉ tạo `CUSTOMER`); đăng nhập, đăng xuất, xem tài khoản hiện tại. | Guest, Customer |
| `FR-08` | Xem danh sách lịch hẹn của Customer | Customer đăng nhập xem các lịch có `customer_id` của mình, lọc theo trạng thái/khoảng ngày. | Customer |

### 3.3. Nhóm Nghiệp vụ Thợ cắt tóc (Barber)
| Mã | Tên yêu cầu | Mô tả chi tiết | Tác nhân |
| :--- | :--- | :--- | :--- |
| `FR-09` | Xem danh sách lịch hẹn được giao | Thợ xem các lịch được gán cho chính mình (`barber_id = current_user.id`), lọc theo ngày và trạng thái. | Barber |
| `FR-10` | Cập nhật trạng thái thực hiện lịch hẹn | Từ thời điểm `start_time` trở đi, với lịch của chính mình, thợ chuyển `CONFIRMED -> IN_PROGRESS`, `CONFIRMED/IN_PROGRESS -> COMPLETED` hoặc `CONFIRMED -> NO_SHOW`. | Barber |

### 3.4. Nhóm Quản trị hệ thống (Admin)
| Mã | Tên yêu cầu | Mô tả chi tiết | Tác nhân |
| :--- | :--- | :--- | :--- |
| `FR-11` | Quản lý danh mục gói dịch vụ | Admin xem cả gói bật/tắt, tạo mới và chỉnh sửa (tên, mô tả, giá, thời lượng bội số 15 phút, `is_active`) mà không làm thay đổi snapshot của lịch đã đặt. | Admin |
| `FR-12` | Quản lý tài khoản Thợ | Admin xem danh sách thợ, tạo tài khoản `BARBER` và cập nhật tên/trạng thái `is_active` trực tiếp. Tài khoản `ADMIN` được seed sẵn. | Admin |
| `FR-13` | Xem & lọc toàn bộ lịch hẹn | Admin xem toàn bộ lịch hẹn của quán, lọc theo ngày/khoảng ngày, thợ, trạng thái hoặc SĐT khách. | Admin |

---

## 4. Yêu cầu phi chức năng (Non-Functional Requirements)

| Mã | Nhóm | Yêu cầu cụ thể |
| :--- | :--- | :--- |
| `NFR-01` | Đồng thời & Nhất quán | Chống đặt trùng lịch: khi 2 yêu cầu cùng đặt một khung giờ trống của cùng 1 thợ đồng thời, tối đa 1 yêu cầu thành công; yêu cầu còn lại nhận `409 BOOKING_CONFLICT` và UI tự làm mới lưới giờ. |
| `NFR-02` | Toàn vẹn dữ liệu lịch sử | Mỗi lịch hẹn lưu snapshot tên gói, giá và thời lượng tại thời điểm đặt; không xóa cứng bản ghi thợ/dịch vụ/khách đã phát sinh lịch (`ON DELETE RESTRICT`). |
| `NFR-03` | Bảo mật & Phân quyền | Mật khẩu lưu dạng băm an toàn (`crypto.scrypt`); kiểm soát RBAC ở server theo `ADMIN`, `BARBER`, `CUSTOMER`; đăng ký công khai không chấp nhận `role` từ client. |
| `NFR-04` | Bảo vệ thông tin Guest | Tra cứu lịch Guest bắt buộc khớp đồng thời `bookingCode` và `phoneNumber`; không truyền thông tin nhạy cảm lên URL query log. |
| `NFR-05` | Khả dụng & Trải nghiệm | Giao diện React responsive trên máy tính và di động; lưới giờ phân biệt Trống/Bận và disable ô bận. |
| `NFR-06` | Kiểm soát kiểu & Validation | Mọi dữ liệu đầu vào HTTP được xác thực ở biên bằng `zod` từ `@barbershop/shared`, trả mã lỗi nhất quán. |
| `NFR-07` | Khả năng bảo trì | Tách biệt `client/`, `server/`, `shared/`; CSDL quản lý bằng SQL migration tuần tự (`001_initial_schema.sql`, `002_sessions.sql`). |

---

## 5. Sơ đồ Use-Case (Use-Case Diagrams)

### 5.1. Sơ đồ Use-Case tổng quát

```mermaid
flowchart LR
    Guest["Khách vãng lai (Guest)"]
    Customer["Khách hàng (Customer)"]
    Barber["Thợ cắt tóc (Barber)"]
    Admin["Quản trị viên (Admin)"]

    Customer -.->|"Kế thừa"| Guest

    subgraph System["Hệ thống Barbershop Web (v1)"]
        UC01(["UC-01: Xem dịch vụ, thợ & lưới giờ trống/bận"])
        UC02(["UC-02: Đặt lịch hẹn"])
        UC03(["UC-03: Tra cứu lịch Guest / xem lịch Customer"])
        UC04(["UC-04: Đăng ký & đăng nhập"])
        UC05(["UC-05: Thợ xem lịch & cập nhật trạng thái"])
        UC06(["UC-06: Quản lý gói dịch vụ & tài khoản thợ"])
        UC07(["UC-07: Admin xem & lọc toàn bộ lịch hẹn"])
    end

    Guest --- UC01
    Guest --- UC02
    Guest --- UC03
    Customer --- UC04

    Barber --- UC05
    Admin --- UC06
    Admin --- UC07
```

### 5.2. Sơ đồ Use-Case phân rã — Cụm Khách hàng (Guest & Customer)

```mermaid
flowchart LR
    Guest["Guest"]
    Customer["Customer"]
    Customer -.->|"Kế thừa"| Guest

    subgraph CustomerScope["Phân hệ Khách hàng"]
        UC_Browse(["Xem dịch vụ, thợ & giờ trống/bận"])
        UC_Book(["Đặt lịch hẹn"])
        UC_CheckSlot(["Kiểm tra bất biến slot & chống trùng lịch"])
        UC_SaveLocal(["Lưu mã đặt lịch + SĐT vào localStorage"])
        UC_Lookup(["Tra cứu chi tiết lịch hẹn"])
        UC_VerifyGuest(["Xác thực Mã đặt lịch + SĐT"])
        UC_Auth(["Đăng ký / Đăng nhập tài khoản"])
        UC_History(["Xem lịch sử đặt lịch"])
    end

    Guest --- UC_Browse
    Guest --- UC_Book
    Guest --- UC_Lookup
    Customer --- UC_Auth
    Customer --- UC_History

    UC_Book -.->|"<<include>>"| UC_CheckSlot
    UC_SaveLocal -.->|"<<extend>> (khi là Guest)"| UC_Book
    UC_Lookup -.->|"<<include>> (với Guest)"| UC_VerifyGuest
```

### 5.3. Sơ đồ Use-Case phân rã — Cụm Nội bộ quán (Barber & Admin)

```mermaid
flowchart LR
    Barber["Barber"]
    Admin["Admin"]

    subgraph StaffScope["Phân hệ Nội bộ quán"]
        UC_Login(["Đăng nhập hệ thống"])
        UC_BarberView(["Xem lịch hẹn được giao"])
        UC_BarberStatus(["Cập nhật trạng thái thực hiện"])
        UC_Service(["Quản lý danh mục gói dịch vụ"])
        UC_BarberAcc(["Quản lý tài khoản Thợ"])
        UC_AdminBook(["Xem & lọc toàn bộ lịch hẹn"])
    end

    Barber --- UC_Login
    Barber --- UC_BarberView
    Barber --- UC_BarberStatus

    Admin --- UC_Login
    Admin --- UC_Service
    Admin --- UC_BarberAcc
    Admin --- UC_AdminBook
```

---

## 6. Đặc tả Use-Case chi tiết

### UC-01: Xem gói dịch vụ, thợ và lưới khung giờ Trống / Bận
| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã / Tên** | `UC-01` — Xem gói dịch vụ, thợ và lưới khung giờ Trống / Bận |
| **Tác nhân** | Guest, Customer |
| **Tiền điều kiện** | Đã seed `shop_config`, có ít nhất 1 gói dịch vụ và 1 thợ đang hoạt động. |
| **Hậu điều kiện** | Người dùng thấy lưới giờ của ngày đã chọn với trạng thái `AVAILABLE`/`UNAVAILABLE`. |
| **Luồng chính** | 1. Khách mở trang đặt lịch.<br>2. Hệ thống tải gói dịch vụ đang mở và thợ đang hoạt động.<br>3. Khách chọn 1 gói, 1 thợ, 1 ngày.<br>4. Hệ thống tính các mốc 15 phút trong `[open_time, close_time)` theo `BR-03`.<br>5. UI hiển thị ô Trống (click được) và ô Bận (disable). |
| **Luồng ngoại lệ** | - **E1 (Quán đóng cửa/ngày nghỉ)**: hiển thị trạng thái đóng cửa, lý do nghỉ nếu có.<br>- **E2 (Thợ nghỉ cố định hoặc lịch nghỉ seed)**: khung giờ bị phủ hiển thị Bận.<br>- **E3 (Ngoài cửa sổ đặt lịch)**: các mốc không khả dụng. |

### UC-02: Đặt lịch hẹn
| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã / Tên** | `UC-02` — Đặt lịch hẹn (Instant Auto-Confirm) |
| **Tác nhân** | Guest, Customer |
| **Tiền điều kiện** | Khách đã chọn bộ `(serviceId, barberId, startTime)` đang Trống. |
| **Hậu điều kiện** | Tạo lịch `CONFIRMED` kèm `bookingCode` duy nhất và snapshot gói; Guest lưu `(bookingCode, phoneNumber)` vào `localStorage`. |
| **Luồng chính** | 1. Khách chọn mốc giờ Trống, nhập tên, SĐT (Customer đăng nhập tự điền).<br>2. Khách xác nhận đặt lịch.<br>3. Server mở transaction, khóa dòng thợ, kiểm tra lại slot (`BR-03`), gói/thợ active và không tự trùng lịch (`BR-07`).<br>4. Server chèn booking `CONFIRMED` với snapshot và sinh `bookingCode`, commit.<br>5. UI hiển thị xác nhận; Guest lưu vào `localStorage`. |
| **Luồng ngoại lệ** | - **E1 (Double Booking)**: trả `409 BOOKING_CONFLICT`, UI báo và tự tải lại lưới.<br>- **E2 (Tự trùng lịch)**: trả `409 CUSTOMER_OVERLAP`.<br>- **E3 (Dữ liệu sai/gói hoặc thợ tắt)**: trả `400`/`404`/`422`. |

### UC-03: Tra cứu lịch Guest và xem lịch Customer
| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã / Tên** | `UC-03` — Tra cứu lịch hẹn |
| **Tác nhân** | Guest, Customer |
| **Tiền điều kiện** | Lịch hẹn đã tồn tại trong hệ thống. |
| **Hậu điều kiện** | Hiển thị chi tiết lịch hẹn. |
| **Luồng chính** | **A. Guest**: UI tự đọc `(bookingCode, phoneNumber)` từ `localStorage` và gọi `POST /bookings/guest/lookup`; hoặc nhập thủ công Mã + SĐT. Server xác thực khớp cả hai và trả chi tiết lịch.<br>**B. Customer**: đăng nhập và gọi `GET /me/bookings` để xem danh sách lịch của mình. |
| **Luồng ngoại lệ** | - **E1 (Sai Mã hoặc SĐT)**: trả `404 GUEST_VERIFICATION_FAILED`, không tiết lộ lịch tồn tại.<br>- **E2 (Chưa đăng nhập khi gọi `/me/bookings`)**: trả `401 UNAUTHORIZED`. |

### UC-04: Đăng ký và đăng nhập tài khoản
| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã / Tên** | `UC-04` — Đăng ký / Đăng nhập / Đăng xuất |
| **Tác nhân** | Guest, Customer, Barber, Admin |
| **Tiền điều kiện** | SĐT chưa tồn tại khi đăng ký; đúng SĐT + mật khẩu khi đăng nhập. |
| **Hậu điều kiện** | Tạo tài khoản `CUSTOMER` (khi đăng ký) hoặc thiết lập phiên server-side và cookie `HttpOnly`. |
| **Luồng chính** | 1. Khách đăng ký với `name`, `phoneNumber`, `password` → server hash mật khẩu, tạo `CUSTOMER`, tạo phiên.<br>2. Người dùng đăng nhập bằng SĐT + mật khẩu → server kiểm tra `is_active`, tạo phiên và trả thông tin user.<br>3. Gọi `GET /auth/me` để khôi phục phiên; `POST /auth/logout` để thu hồi phiên. |
| **Luồng ngoại lệ** | - **E1 (Trùng SĐT)**: `409 PHONE_ALREADY_EXISTS`.<br>- **E2 (Sai thông tin/tài khoản bị khóa)**: `401 UNAUTHORIZED`. |

### UC-05: Thợ xem lịch được giao và cập nhật trạng thái thực hiện
| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã / Tên** | `UC-05` — Cập nhật trạng thái thực hiện lịch hẹn |
| **Tác nhân** | Barber |
| **Tiền điều kiện** | Thợ đã đăng nhập và lịch thuộc `barber_id` của chính thợ. |
| **Hậu điều kiện** | Trạng thái lịch hẹn được cập nhật hợp lệ trong `bookings`. |
| **Luồng chính** | 1. Thợ xem danh sách lịch của mình (lọc ngày/trạng thái).<br>2. Tại lịch hẹn, thợ chọn `IN_PROGRESS`, `COMPLETED` hoặc `NO_SHOW`.<br>3. Server kiểm tra quyền sở hữu, `now >= start_time` và cạnh chuyển hợp lệ theo `BR-06`.<br>4. Server cập nhật có điều kiện và trả kết quả. |
| **Luồng ngoại lệ** | - **E1 (Chưa đến giờ hẹn)**: `409 BOOKING_NOT_STARTED`.<br>- **E2 (Lịch không thuộc thợ)**: `403 FORBIDDEN`.<br>- **E3 (Chuyển từ trạng thái kết thúc)**: `409 INVALID_STATUS_TRANSITION`. |

### UC-06 / UC-07: Quản trị gói dịch vụ, tài khoản Thợ và xem toàn bộ lịch (Admin)
| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã / Tên** | `UC-06/UC-07` — Quản trị hệ thống (Admin) |
| **Tác nhân** | Admin |
| **Tiền điều kiện** | Đã đăng nhập tài khoản `role = 'ADMIN'`. |
| **Hậu điều kiện** | Gói dịch vụ/tài khoản Thợ được cập nhật; Admin xem được lịch hẹn toàn quán. |
| **Luồng chính** | 1. **Gói dịch vụ (`UC-06`)**: xem, tạo mới, sửa tên/mô tả/giá/thời lượng/bật-tắt `is_active`.<br>2. **Tài khoản Thợ (`UC-06`)**: xem, tạo tài khoản `BARBER`, sửa tên hoặc bật/tắt `is_active` trực tiếp.<br>3. **Xem lịch (`UC-07`)**: lọc toàn bộ lịch hẹn theo ngày/khoảng ngày, thợ, trạng thái, SĐT khách. |
| **Luồng ngoại lệ** | - **E1 (Trùng SĐT khi tạo thợ)**: `409 PHONE_ALREADY_EXISTS`.<br>- **E2 (Tác nhân không phải Admin)**: `403 FORBIDDEN`.<br>- **E3 (Dữ liệu gói/thợ không hợp lệ)**: `400 VALIDATION_ERROR`/`404 NOT_FOUND`. |

---

## 7. Tổng hợp Quy tắc nghiệp vụ & Bất biến (Business Rules & Invariants)

| Mã | Tên quy tắc | Nội dung bất biến | Truy vết thiết kế |
| :--- | :--- | :--- | :--- |
| `BR-01` | Cấp phát tài khoản đặc quyền | Chỉ Admin được tạo/cập nhật tài khoản `BARBER`; đăng ký công khai chỉ tạo `CUSTOMER`; tài khoản `ADMIN` chỉ seed. | `04-api.md`, `05-testing.md` |
| `BR-02` | Xác thực kép cho Guest | Tra cứu lịch của Guest bắt buộc khớp cả `bookingCode` và `phoneNumber`. | `02-design.md`, `04-api.md` |
| `BR-03` | 4 điều kiện khung giờ Trống | Với `(service, barber, date)`, mốc `t` là **Trống** khi và chỉ khi: (1) ngày đó quán mở cửa (thuộc `work_days`, không nằm trong `shop_holidays` seed), (2) `[t, t + duration]` nằm trọn trong khung giờ hiệu lực của thợ `(lịch cố định thứ đó ∩ giờ mở cửa quán) \ lịch nghỉ seed`, (3) `t` thỏa `min_advance_booking_minutes` và `max_advance_booking_days`, (4) `[t, t + duration]` không giao cắt lịch `CONFIRMED`/`IN_PROGRESS` nào của thợ. | `02-design.md`, `03-database.md` |
| `BR-04` | Chống đặt trùng lịch | 2 yêu cầu đồng thời vào cùng khung giờ của cùng 1 thợ chỉ có tối đa 1 yêu cầu thành công. | `02-design.md`, `03-database.md` |
| `BR-05` | Snapshot dữ liệu lịch sử | Lịch hẹn lưu bản chụp `service_name`, `service_price`, `duration_minutes` lúc đặt; sửa/ẩn gói sau đó không ảnh hưởng lịch cũ. | `03-database.md` |
| `BR-06` | Vòng đời trạng thái & Quyền chuyển | Trạng thái hợp lệ: `CONFIRMED`, `IN_PROGRESS`, `COMPLETED`, `NO_SHOW`. Thợ chỉ chuyển `IN_PROGRESS`/`COMPLETED`/`NO_SHOW` cho lịch của mình từ `start_time` trở đi. | `02-design.md`, `03-database.md` |
| `BR-07` | Chống tự trùng lịch của cùng 1 khách | Một khách hàng (cùng `customer_id` hoặc cùng `customer_phone_number`) không được giữ đồng thời 2 lịch `CONFIRMED`/`IN_PROGRESS` có khoảng thời gian giao cắt nhau. | `02-design.md`, `03-database.md` |
| `BR-08` | Mọi thợ làm mọi gói | Mọi thợ có `is_active = true` đều có thể nhận mọi gói dịch vụ có `is_active = true`. | `03-database.md` |
