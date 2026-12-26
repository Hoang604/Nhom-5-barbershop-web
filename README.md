# barbershop-web

Website quản lý và đặt lịch trực tuyến cho tiệm cắt tóc (**Single shop**, mô hình thanh toán tại quán), xây dựng trên **Node.js**, **Express**, **React** và **MySQL**.

## Phạm vi hệ thống

Hệ thống gồm **21 endpoint** (`/api/v1`):
- **5 endpoint lõi**: `health` + `auth/register`, `auth/login`, `auth/logout`, `auth/me`.
- **9 endpoint BE-1**: `shop/info`, `services`, `barbers`; quản trị `admin/services` (GET/POST/PATCH) và `admin/barbers` (GET/POST/PATCH).
- **7 endpoint BE-2**: `availability`, `POST /bookings`, `bookings/guest/lookup`, `me/bookings`, `barber/bookings` (GET + PATCH status), `admin/bookings` (GET).
- Giao diện gồm **9 nhóm màn hình**: `/`, `/services`, `/book`, `/my-bookings`, `/login` & `/register`, `/barber/bookings`, `/admin/bookings`, `/admin/services`, `/admin/barbers`.
- Cấu hình quán, ngày nghỉ, lịch làm tuần/lịch nghỉ thợ và tài khoản `ADMIN` được seed cố định trong `server/src/db/seed.ts`; Admin quản lý gói dịch vụ và tài khoản Thợ, Thợ chỉ xem lịch được giao và cập nhật trạng thái thực hiện.

---

## Tài liệu hệ thống (`docs/`)

Toàn bộ đặc tả yêu cầu, sơ đồ phân tích thiết kế, lược đồ CSDL, đặc tả REST API và kịch bản kiểm thử được tổ chức tại thư mục `docs/`:

| Tài liệu | Nội dung chính |
| :--- | :--- |
| [01. Đặc tả Yêu cầu Phần mềm (SRS)](./docs/01-srs.md) | Mục tiêu, phạm vi hệ thống, tác nhân (`Guest`, `Customer`, `Barber`, `Admin`), bảng FR/NFR, sơ đồ & đặc tả Use-Case, quy tắc nghiệp vụ. |
| [02. Phân tích & Thiết kế Hệ thống](./docs/02-design.md) | Kiến trúc Client–Server & phân tầng Backend, sơ đồ máy trạng thái (State), sơ đồ hoạt động (Activity), sơ đồ tuần tự (Sequence), Sitemap & luồng giao diện. |
| [03. Thiết kế Cơ sở Dữ liệu](./docs/03-database.md) | Sơ đồ ERD, lược đồ vật lý & từ điển dữ liệu MySQL 8.4 (khớp [001_initial_schema.sql](./server/db/migrations/001_initial_schema.sql) và [002_sessions.sql](./server/db/migrations/002_sessions.sql)), cơ chế migration & khóa chống trùng lịch. |
| [04. Đặc tả REST API](./docs/04-api.md) | Quy ước chuẩn `/api/v1`, cơ chế Auth/RBAC & xác thực kép Guest, danh mục **21 endpoint** và bảng mã lỗi nghiệp vụ. |
| [05. Kế hoạch & Kịch bản Kiểm thử](./docs/05-testing.md) | Chiến lược kiểm thử (Unit, Integration, Concurrency, E2E) và **15 kịch bản Test Cases**. |
| [Kế hoạch phân chia công việc](./docs/tasks/README.md) | Phân công 5 thành viên (Core/QA, BE-1, BE-2, FE-1, FE-2). |

---

## Công nghệ sử dụng (Tech Stack)

- **Runtime & Quản lý gói**: Node.js `>= 22`, `npm` workspaces (`client`, `server`, `shared`), ESM (`"type": "module"`), TypeScript `^7.0.2`.
- **Frontend (`client/`)**: React `^19.3.1`, Vite `^8.4.1`.
- **Backend (`server/`)**: Express `^5.3.0`, `mysql2` `^3.26.0`, `cors`, `dotenv`, `tsx`.
- **Dùng chung (`shared/`)**: `@barbershop/shared` với `zod` `^4.6.7` để chia sẻ schema validation và kiểu dữ liệu giữa client và server.
- **Cơ sở dữ liệu**: MySQL `8.4` chạy qua Docker Compose ([compose.yaml](./compose.yaml)).

---

## Cấu trúc thư mục

```text
barbershop-web/
├── client/                     # Frontend React + Vite (port 5173)
├── server/                     # Backend Express API (port 3000)
│   ├── db/migrations/          # Các file SQL migration tuần tự
│   └── src/                    # Mã nguồn server & migration runner
├── shared/                     # Gói @barbershop/shared (Zod schemas & types)
├── docs/                       # Bộ tài liệu SRS, UML, Database, API, Testing
├── compose.yaml                # Cấu hình Docker MySQL 8.4
├── .env.example                # Mẫu biến môi trường
└── package.json                # Cấu hình npm workspaces & scripts gốc
```

---

## Khởi chạy phát triển (Local Setup)

### Yêu cầu môi trường
- **Node.js** `>= 22.0.0` và **npm**
- **Docker** (kèm Docker Compose) để chạy MySQL `8.4`

### Các bước cài đặt & chạy

```bash
# 1. Tạo file biến môi trường từ mẫu
cp .env.example .env

# 2. Cài dependencies cho toàn bộ workspace (client, server, shared)
npm install

# 3. Khởi động MySQL 8.4 bằng Docker (port 3306)
npm run db:up

# 4. Chạy migration để khởi tạo các bảng CSDL
npm run db:migrate

# 5. Seed dữ liệu mẫu (shop_config, tài khoản demo, gói dịch vụ, lịch làm mặc định)
npm run db:seed

# 6. Chạy đồng thời shared (watch), server (port 3000) và client (port 5173)
npm run dev
```

### Các lệnh thường dùng

| Lệnh | Tác dụng |
| :--- | :--- |
| `npm run dev` | Chạy chế độ phát triển cho `shared`, `server` và `client` |
| `npm run build` | Build toàn bộ `shared`, `server` và `client` |
| `npm run typecheck` | Kiểm tra kiểu TypeScript trên cả 3 workspace |
| `npm run db:up` / `npm run db:down` | Bật / tắt container MySQL Docker |
| `npm run db:migrate` | Áp dụng các file SQL migration mới trong `server/db/migrations/` |
| `npm run db:seed` | Seed dữ liệu mẫu (tài khoản demo, cấu hình quán, gói dịch vụ, lịch làm) |
| `npm run db:logs` / `npm run db:shell` | Xem log hoặc mở MySQL CLI vào database đang chạy |

### Tài khoản demo sau khi seed

| Vai trò | Số điện thoại | Mật khẩu |
| :--- | :--- | :--- |
| Admin | `0900000001` | `admin123` |
| Barber | `0900000002` | `barber123` |
| Barber | `0900000003` | `barber123` |

Khách hàng có thể tự đăng ký qua `/register` hoặc đặt lịch với tư cách Guest.
