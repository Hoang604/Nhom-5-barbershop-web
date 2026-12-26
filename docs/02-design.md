# 02. Phân tích & Thiết kế Hệ thống (System Analysis & Design)

Tài liệu này mô tả kiến trúc tổng thể, sơ đồ máy trạng thái, sơ đồ hoạt động, sơ đồ tuần tự và luồng màn hình cho **Barbershop Web** (21 endpoint), bám sát [01-srs.md](./01-srs.md).

---

## 1. Kiến trúc hệ thống (System Architecture)

### 1.1. Kiến trúc tổng quan Client – Server

```mermaid
flowchart LR
    subgraph Browser["Trình duyệt người dùng (Client)"]
        ReactApp["React 19 SPA (Vite 8)<br/>client/"]
        LocalStore["localStorage<br/>(Lưu bookingCode + phone cho Guest)"]
        ReactApp <--> LocalStore
    end

    subgraph Shared["Gói dùng chung (@barbershop/shared)"]
        ZodSchemas["Zod Schemas & Domain Types<br/>shared/"]
    end

    subgraph Backend["Máy chủ API (Node.js >= 22 + Express 5)"]
        direction TB
        Router["Routes Layer<br/>(/api/v1/*)"]
        MW["Middleware Layer<br/>(CORS, JSON 100kb, Auth/RBAC, Zod Validation, Error Handler)"]
        Ctrl["Controllers Layer"]
        Svc["Services Layer<br/>(Slot, Transition, Conflict, Lock; BarberAvailabilityPolicy)"]
        Repo["Repositories Layer<br/>(mysql2/promise, SQL tham số hóa)"]
        Router --> MW --> Ctrl --> Svc --> Repo
    end

    subgraph Database["Docker Container (barbershop-mysql)"]
        MySQL[("MySQL 8.4 InnoDB<br/>Port 3306")]
    end

    ReactApp -->|"HTTP/JSON (REST API)"| Router
    ZodSchemas -.->|"Import kiểu & schema"| ReactApp
    ZodSchemas -.->|"Import kiểu & validate đầu vào"| MW
    Repo -->|"TCP / SQL Transactions"| MySQL
```

### 1.2. Nguyên tắc phân tầng phía Backend (`server/`)
- **Middleware Layer**: Xác thực phiên server-side qua cookie `HttpOnly`, phân quyền RBAC theo `users.role`, kiểm tra `is_active = true`, validate payload bằng schema từ `@barbershop/shared`.
- **Controllers Layer**: Đọc dữ liệu đã validate từ `req`, gọi Service, trả mã HTTP/JSON chuẩn; không chứa logic slot hay SQL.
- **Services Layer**: Chứa bất biến nghiệp vụ (`BR-01`, `BR-02`, `BR-03`, `BR-04`, `BR-05`, `BR-06`, `BR-07`, `BR-08`) và transaction đặt lịch:
  - **BarberAvailabilityPolicy**: đọc dữ liệu seed `shop_config`, `shop_holidays`, `barber_weekly_schedules`, `barber_time_offs` để suy dẫn khung giờ hiệu lực và kiểm tra interval hợp lệ.
  - **Booking Lifecycle**: dùng `BarberAvailabilityPolicy` để sinh lưới slot, khóa dòng thợ chống double-booking khi đặt lịch, kiểm tra tự trùng lịch, tra cứu Guest/Customer và cập nhật trạng thái bởi Thợ.
- **Repositories Layer**: Truy vấn SQL tham số hóa qua `mysql2/promise`.

---

## 2. Sơ đồ máy trạng thái lịch hẹn (State Machine Diagram)

Vòng đời `bookings.status` trong [001_initial_schema.sql](../server/db/migrations/001_initial_schema.sql):

```mermaid
stateDiagram-v2
    [*] --> CONFIRMED : Khách đặt lịch hợp lệ\n(Instant Auto-Confirm)

    CONFIRMED --> IN_PROGRESS : Barber [now >= start_time]
    CONFIRMED --> COMPLETED : Barber [now >= start_time]
    CONFIRMED --> NO_SHOW : Barber [now >= start_time]

    IN_PROGRESS --> COMPLETED : Barber [now >= start_time]

    COMPLETED --> [*]
    NO_SHOW --> [*]
```

> **Ghi chú**:
> - Chỉ Thợ (`BARBER`) được cập nhật trạng thái từ `start_time` trở đi.
> - Admin chỉ xem và lọc lịch hẹn.
> - Chỉ `CONFIRMED` và `IN_PROGRESS` được tính là lịch đang hoạt động (chiếm slot trên lưới giờ và tham gia kiểm tra trùng lịch).

---

## 3. Các sơ đồ hoạt động (Activity Diagrams)

### 3.1. Luồng tính khung giờ Trống/Bận và Đặt lịch hẹn (`UC-01`, `UC-02`)

```mermaid
flowchart TD
    Start(("Bắt đầu")) --> Choose["Khách chọn (serviceId, barberId, date)"]
    Choose --> CheckShop{"Ngày thuộc work_days\nvà KHÔNG thuộc shop_holidays seed?"}
    CheckShop -- "Không" --> AllBusy["Trả toàn bộ lưới là Bận / Quán nghỉ"]
    AllBusy --> End1(("Kết thúc"))

    CheckShop -- "Có" --> LoadData["Đọc shop_config, lịch làm theo thứ,\nlịch nghỉ seed giao cắt ngày và bookings active của thợ"]
    LoadData --> GenGrid["Suy dẫn khung giờ hiệu lực = (Lịch cố định ∩ Giờ quán) \\ Lịch nghỉ\nvà sinh các mốc t theo bước 15 phút"]
    GenGrid --> EvalSlot{"Mỗi mốc t thỏa đồng thời:\n1. [t, t+dur] nằm trọn trong khung giờ hiệu lực\n2. t >= now + min_advance và <= max_days\n3. [t, t+dur] không giao lịch active của thợ?"}
    EvalSlot -- "Đúng" --> MarkFree["Đánh dấu AVAILABLE"]
    EvalSlot -- "Sai" --> MarkBusy["Đánh dấu UNAVAILABLE (disable)"]
    MarkFree --> RenderGrid["Hiển thị lưới Trống / Bận trên UI"]
    MarkBusy --> RenderGrid

    RenderGrid --> Submit["Khách chọn 1 mốc Trống + nhập tên/SĐT\nvà nhấn Đặt lịch"]
    Submit --> BeginTx["Mở MySQL Transaction\nKhóa dòng thợ (SELECT ... FOR UPDATE)"]
    BeginTx --> ReCheck{"Kiểm tra lại gói active, thợ active,\n4 điều kiện slot & không tự trùng lịch khách?"}
    ReCheck -- "Vi phạm" --> Rollback["ROLLBACK & trả 409 Conflict\nUI làm mới lưới giờ"]
    Rollback --> End2(("Kết thúc"))

    ReCheck -- "Hợp lệ" --> InsertBooking["INSERT bookings (CONFIRMED + snapshot gói\n+ sinh bookingCode duy nhất)"]
    InsertBooking --> Commit["COMMIT Transaction"]
    Commit --> IsGuest{"Người đặt là Guest?"}
    IsGuest -- "Có" --> SaveLocal["Lưu (bookingCode, phoneNumber)\nvào localStorage trình duyệt"]
    IsGuest -- "Không" --> ShowDone["Hiển thị xác nhận lịch & mã đặt lịch"]
    SaveLocal --> ShowDone
    ShowDone --> End3(("Kết thúc"))
```

### 3.2. Luồng tra cứu lịch Guest / xem lịch Customer (`UC-03`)

```mermaid
flowchart TD
    Start(("Bắt đầu")) --> Who{"Người dùng đã đăng nhập?"}

    Who -- "Không (Guest)" --> GuestInput["Đọc (bookingCode, phoneNumber) từ localStorage\nhoặc nhập thủ công"]
    GuestInput --> GuestLookup["POST /bookings/guest/lookup"]
    GuestLookup --> Verify{"Khớp đồng thời\nbookingCode + phoneNumber?"}
    Verify -- "Không" --> RejectGuest["Trả 404 GUEST_VERIFICATION_FAILED"]
    Verify -- "Có" --> ShowDetail["Hiển thị chi tiết lịch"]

    Who -- "Có (Customer)" --> MeBookings["GET /me/bookings\n(lọc status/from/to)"]
    MeBookings --> ListBookings["Hiển thị danh sách lịch của tài khoản"]

    RejectGuest --> End1(("Kết thúc"))
    ShowDetail --> End2(("Kết thúc"))
    ListBookings --> End3(("Kết thúc"))
```

### 3.3. Luồng Thợ cập nhật trạng thái thực hiện (`UC-05`)

```mermaid
flowchart TD
    Start(("Bắt đầu")) --> Pick["Thợ chọn lịch hẹn & trạng thái đích\n(IN_PROGRESS / COMPLETED / NO_SHOW)"]
    Pick --> Load["Đọc booking theo id"]
    Load --> Found{"Tồn tại và thuộc thợ hiện tại?"}
    Found -- "Không tồn tại" --> NotFound["404 NOT_FOUND"]
    Found -- "Thuộc thợ khác" --> Forbidden["403 FORBIDDEN"]
    Found -- "Hợp lệ" --> Started{"now >= start_time?"}
    Started -- "Chưa tới giờ" --> ErrNotStarted["409 BOOKING_NOT_STARTED"]
    Started -- "Đã tới giờ" --> Transition{"Cạnh chuyển hợp lệ theo BR-06?"}
    Transition -- "Không" --> ErrInvalid["409 INVALID_STATUS_TRANSITION"]
    Transition -- "Có" --> Update["UPDATE bookings WHERE id AND status hiện tại"]
    Update --> Done["200 OK"]

    NotFound --> End2(("Kết thúc"))
    Forbidden --> End3(("Kết thúc"))
    ErrNotStarted --> End4(("Kết thúc"))
    ErrInvalid --> End5(("Kết thúc"))
    Done --> End6(("Kết thúc"))
```

---

## 4. Các sơ đồ tuần tự (Sequence Diagrams)

### 4.1. Đặt lịch hẹn có khóa đồng thời chống Double-Booking

```mermaid
sequenceDiagram
    actor Guest as Khách hàng (Browser)
    participant UI as React SPA
    participant API as Express API (BookingController)
    participant Svc as BookingService
    participant DB as MySQL 8.4 (InnoDB)

    Guest->>UI: Chọn gói, thợ, mốc giờ Trống & nhấn Đặt lịch
    UI->>API: POST /api/v1/bookings {serviceId, barberId, startTime, customerName, phoneNumber}
    API->>API: Validate payload bằng Zod (@barbershop/shared)
    API->>Svc: createBooking(dto, currentUser?)

    Svc->>DB: BEGIN TRANSACTION
    Svc->>DB: SELECT id, is_active FROM users WHERE id = ? AND role = 'BARBER' FOR UPDATE
    Note over Svc,DB: Khóa dòng thợ tuần tự hóa mọi giao dịch đặt lịch cùng thợ

    Svc->>DB: Kiểm tra shop_config, shop_holidays, services(is_active), lịch tuần & lịch nghỉ seed
    Svc->>DB: Kiểm tra overlap lịch active của thợ
    Svc->>DB: Kiểm tra tự trùng lịch của khách theo SĐT / customer_id

    alt Khung giờ vừa bị đặt hoặc tự trùng lịch
        Svc->>DB: ROLLBACK
        Svc-->>API: Throw ConflictError (BOOKING_CONFLICT / CUSTOMER_OVERLAP)
        API-->>UI: 409 Conflict { code, message }
        UI->>API: GET /api/v1/availability (Tự làm mới lưới Trống/Bận)
        UI-->>Guest: Thông báo khung giờ vừa được đặt, vui lòng chọn lại
    else Tất cả bất biến thỏa mãn
        Svc->>DB: INSERT INTO bookings (booking_code, snapshot gói, status='CONFIRMED', ...)
        Svc->>DB: COMMIT
        Svc-->>API: Trả về Booking
        API-->>UI: 201 Created { booking }
        opt Nếu là Guest (chưa đăng nhập)
            UI->>UI: Lưu { bookingCode, phoneNumber } vào localStorage
        end
        UI-->>Guest: Hiển thị xác nhận lịch, mã đặt lịch & giá dự kiến trả tại quán
    end
```

### 4.2. Guest tra cứu lịch và Customer xem danh sách lịch

```mermaid
sequenceDiagram
    actor User as Khách hàng
    participant UI as React SPA + localStorage
    participant API as Express API
    participant DB as MySQL 8.4

    Note over User,UI: Kịch bản A: Guest tra cứu lịch
    User->>UI: Mở trang "Lịch của tôi"
    UI->>UI: Đọc danh sách { bookingCode, phoneNumber } từ localStorage
    UI->>API: POST /api/v1/bookings/guest/lookup { bookingCode, phoneNumber }
    API->>DB: SELECT * FROM bookings WHERE booking_code = ? AND customer_phone_number = ?
    alt Khớp
        DB-->>API: Bản ghi booking
        API-->>UI: 200 OK { booking }
        UI-->>User: Hiển thị chi tiết lịch
    else Không khớp
        API-->>UI: 404 Not Found { code: "GUEST_VERIFICATION_FAILED" }
        UI-->>User: Báo không tìm thấy lịch phù hợp
    end

    Note over User,UI: Kịch bản B: Customer xem danh sách lịch
    User->>UI: Đăng nhập Customer & mở "Lịch của tôi"
    UI->>API: GET /api/v1/me/bookings?status=&from=&to= (kèm Auth cookie)
    API->>DB: SELECT * FROM bookings WHERE customer_id = ?
    DB-->>API: Danh sách booking
    API-->>UI: 200 OK { bookings }
    UI-->>User: Hiển thị danh sách lịch của tài khoản
```

### 4.3. Thợ cập nhật trạng thái thực hiện lịch hẹn

```mermaid
sequenceDiagram
    actor Barber as Thợ cắt tóc
    participant UI as Barber Portal (React)
    participant API as Express API (RBAC: BARBER)
    participant Svc as BookingService
    participant DB as MySQL 8.4

    Barber->>UI: Nhấn chuyển trạng thái lịch (vd: IN_PROGRESS / COMPLETED / NO_SHOW)
    UI->>API: PATCH /api/v1/barber/bookings/:id/status { status }
    API->>API: Kiểm tra Auth & role == 'BARBER' & Zod schema
    API->>Svc: updateStatusByBarber(bookingId, barberId, targetStatus)
    Svc->>DB: SELECT * FROM bookings WHERE id = ?

    alt booking.barber_id != barberId
        Svc-->>API: 403 Forbidden
    else now < booking.start_time
        Svc-->>API: 409 BOOKING_NOT_STARTED
    else Chuyển đổi trạng thái không hợp lệ
        Svc-->>API: 409 INVALID_STATUS_TRANSITION
    else Hợp lệ
        Svc->>DB: UPDATE bookings SET status = ? WHERE id = ? AND status = ?
        Svc-->>API: 200 OK { booking }
        API-->>UI: Cập nhật hiển thị trạng thái mới
    end
```

---

## 5. Thiết kế Sitemap & Luồng giao diện (UI / Navigation Flow)

### 5.1. Sitemap theo vai trò

```mermaid
flowchart TB
    Root["/ (Trang chủ & Đặt lịch nhanh)"]

    subgraph PublicArea["Khu vực Công khai & Khách hàng"]
        P_Services["/services — Danh mục gói dịch vụ & giá"]
        P_Book["/book — Chọn Gói → Thợ → Ngày & Lưới giờ Trống/Bận → Xác nhận"]
        P_MyBookings["/my-bookings — Lịch của tôi (localStorage / Tra cứu Mã+SĐT / Lịch sử Customer)"]
        P_Auth["/login & /register — Đăng nhập / Đăng ký Customer"]
    end

    subgraph BarberArea["Cổng Thợ cắt tóc (Role: BARBER)"]
        B_Bookings["/barber/bookings — Lịch hẹn được giao theo ngày & Cập nhật trạng thái"]
    end

    subgraph AdminArea["Cổng Quản trị (Role: ADMIN)"]
        A_Bookings["/admin/bookings — Xem & lọc toàn bộ lịch hẹn"]
        A_Services["/admin/services — Quản lý & bật/tắt gói dịch vụ"]
        A_Barbers["/admin/barbers — Tạo & cập nhật tài khoản Thợ"]
    end

    Root --> P_Services
    Root --> P_Book
    Root --> P_MyBookings
    Root --> P_Auth
    P_Auth -.->|"Nếu role = BARBER"| B_Bookings
    P_Auth -.->|"Nếu role = ADMIN"| A_Bookings
    A_Bookings --- A_Services
    A_Bookings --- A_Barbers
```

### 5.2. Quy chuẩn màn hình chọn khung giờ & lưu trữ Guest
1. **Lưới khung giờ Trống / Bận**:
   - Hiển thị đầy đủ các mốc từ `open_time` đến trước `close_time` theo bước cố định **15 phút**.
   - Ô **Trống** (`status = "AVAILABLE"`): nền rõ ràng, focus/click được, thể hiện trạng thái đang chọn.
   - Ô **Bận / Không khả dụng** (`status = "UNAVAILABLE"`): màu trung tính, nhãn "Bận"/lý do ngắn, thuộc tính `disabled`.
2. **Lưu trữ trình duyệt (`localStorage`) cho Guest**:
   - Khóa: `barbershop_guest_bookings_v1`.
   - Cấu trúc mảng JSON tối thiểu: `Array<{ bookingCode: string; phoneNumber: string; createdAt: string }>`.
   - Dữ liệu hiển thị (trạng thái mới nhất, tên thợ, giờ hẹn) luôn tải trực tiếp từ server qua `POST /bookings/guest/lookup`.
