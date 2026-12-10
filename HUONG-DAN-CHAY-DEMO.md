# Hướng dẫn chạy demo FamilyConnect trên VS Code

Tài liệu này dành cho máy đã được cài sẵn (xem mục 1). Không cần Docker, không cần mạng.

---

## 1. Đã cài gì trên máy

| Thành phần | Đường dẫn | Ghi chú |
|---|---|---|
| PostgreSQL 18.6 (bản portable) | `C:\Users\ADMIN\pgsql` | dữ liệu ở `C:\Users\ADMIN\pgsql\data`, cổng **5432** |
| Node.js 22.14 + npm | `C:\Users\ADMIN\nodejs` | đã thêm vào `PATH` |
| Database + schema | — | 6 database của 6 service + `community_test` (test) + `community_demo` (demo) |

Tài khoản PostgreSQL: **postgres / postgres**

> Nếu VS Code đang mở từ trước, hãy **thoát hẳn và mở lại** để nhận `PATH` mới (để gõ được `node`, `npm`, `psql` trong terminal).

Kiểm tra nhanh trong terminal VS Code:

```bat
node -v
npm -v
psql --version
```

Kết quả mong đợi: `v22.14.0`, `10.9.2`, `psql (PostgreSQL) 18.6`.

---

## 2. Bật PostgreSQL

Chạy 1 trong 2 cách:

- **Cách A (nhanh):** nháy đúp `C:\Users\ADMIN\pgsql\start-pg.cmd`
- **Cách B (trong VS Code):** `Ctrl+Shift+P` → `Tasks: Run Task` → **DB: bat PostgreSQL**

Tắt: `C:\Users\ADMIN\pgsql\stop-pg.cmd` (hoặc task **DB: tat PostgreSQL**).

Kiểm tra đang chạy:

```bat
psql -h localhost -U postgres -c "select version()"
```

> PostgreSQL chỉ cần bật **một lần**; dữ liệu vẫn còn sau khi tắt máy.

---

## 3. Mở project trong VS Code

`File → Open Folder…` → chọn:

```
C:\Users\ADMIN\Documents\Dự án mặc định\familyconnect
```

Thư mục này đã có sẵn cấu hình `.vscode/launch.json` (nút Run & Debug) và `.vscode/tasks.json` (Tasks).

---

## 4. DEMO 1 — API thật của 4 thẻ FMLCN-45 → 48

Đây là phần đã nộp: `community-service` chạy thật, gọi API thật, in từng dòng kết quả để chụp ảnh bằng chứng.

### Cách A — dùng nút Run & Debug (dễ nhất)

1. Bấm biểu tượng **Run and Debug** (Ctrl+Shift+D).
2. Ở ô chọn phía trên, chọn một trong:
   - `DEMO API - FMLCN-45 (CRUD bài viết)`
   - `DEMO API - FMLCN-46 (phân quyền)`
   - `DEMO API - FMLCN-47 (thống kê)`
   - `DEMO API - FMLCN-48 (nhật ký)`
3. Bấm ▶ (F5). Kết quả in ra ở panel **Terminal**.

### Cách B — gõ lệnh trong terminal

```bat
cd "C:\Users\ADMIN\Documents\Dự án mặc định\familyconnect"
node demo\demo-api.mjs 45
node demo\demo-api.mjs 46
node demo\demo-api.mjs 47
node demo\demo-api.mjs 48
```

Mỗi lần chạy, script tự:

1. xoá và tạo lại 3 bảng `post`, `comment`, `reaction` trong database **community_demo**;
2. dựng `genealogy-service` và `report-service` **giả** (cùng tiến trình, không cần chạy service thật);
3. chạy `community-service` **thật** ở cổng **3903**;
4. gọi API và in kết quả.

Kết quả mong đợi (rút gọn):

```
FMLCN-45 - community-service | code trong repo | ...
user 5   POST /api/posts -> 201  (kỳ vọng 201)
...
user 5   GET  /api/posts/1 -> 404  (kỳ vọng 404)

FMLCN-48 ...
Sự kiện report-service nhận được: 9
Đủ 5 trường: ĐẠT
Không chứa nội dung bài viết: ĐẠT
```

> Cổng 3903 chỉ dùng trong lúc demo. Nếu báo `EADDRINUSE`, tắt cửa sổ demo cũ rồi chạy lại (hoặc đặt biến `DEMO_PORT=3904`).

---

## 5. DEMO 2 — Giao diện web (dữ liệu mẫu)

Giao diện web có 2 chế độ:

- **Dữ liệu mẫu (mục này):** không cần Docker/DB, xem nhanh giao diện.
- **API thật bằng Docker:** đăng nhập, gia phả, bảng tin lấy từ PostgreSQL thật — xem `familyconnect\docs\demo-web-docker.md`.

Phần dưới đây là chế độ dữ liệu mẫu (`USE_MOCKS`), không sửa file nào trong repo.

### Cách A — Run & Debug

Chọn `DEMO Web (dữ liệu mẫu, cổng 4173)` → F5. Trình duyệt tự mở.

### Cách B — terminal

```bat
cd "C:\Users\ADMIN\Documents\Dự án mặc định\familyconnect"
node demo\web-demo.mjs
```

Mở: **http://127.0.0.1:4173/index.html**

Đăng nhập:

```
Email:    admin@familyconnect.local
Mật khẩu: 12345678
```

Các trang xem được: **Tổng quan**, **Cây gia phả**, **Danh bạ**, **Bảng tin**, **Sự kiện**, **Di sản số**, **Quản trị**.

> Script copy `familyconnect/web` sang thư mục tạm, bật `USE_MOCKS: true` rồi phục vụ tĩnh. Bản trong repo vẫn giữ `USE_MOCKS: false`.

---

## 6. DEMO 3 — Chạy 3 service thật (genealogy + report + community)

Chỉ dùng khi cần xem service chạy độc lập (ví dụ để gọi bằng Postman/curl).

1. Bật PostgreSQL (mục 2).
2. `Ctrl+Shift+D` → chọn compound **`DEMO: 3 service (genealogy + report + community)`** → F5.

Ba service lắng nghe:

| Service | Cổng | Database |
|---|---|---|
| genealogy-service | 3002 | `genealogy_db` |
| report-service | 3007 | `report_db` |
| community-service | 3003 | `community_db` |

Gọi thử (phải gửi **cả hai** header `X-User-Id` và `X-User-Role`; thiếu role sẽ bị coi là `GUEST` → 403):

```bat
curl -H "X-User-Id: 5" -H "X-User-Role: FAMILY_MEMBER" "http://localhost:3003/api/posts?family_id=1"
curl "http://localhost:3002/internal/memberships?user_id=5"
```

> Bình thường gateway (cổng 8080) kiểm tra token rồi tự gắn hai header này; khi gọi thẳng service để test thì phải tự gửi.

Dừng: bấm nút ■ (Stop) — compound đặt `stopAll: true` nên tắt cả 3.

---

## 7. Chạy test của community-service (18 ca + 60 ca FMLCN-71)

**Bộ 18 ca của FMLCN-45 → 48:** `Ctrl+Shift+P` → `Tasks: Run Task` → **`npm test: community-service`**

Hoặc gõ tay:

```bat
cd familyconnect\services\community-service
set TEST_DATABASE_URL=postgres://community_svc:community_dev_pw@localhost:5432/community_test
npm test
```

Kết quả mong đợi:

```
# tests 18
# pass 18
# fail 0
```

**Bộ 60 ca của FMLCN-71** (đúng / sai / phân quyền / dữ liệu không hợp lệ, có bảng kết quả):

```bat
familyconnect\services\community-service\test\chay-fmlcn-71.cmd
```

hoặc task **`Test: FMLCN-71 (60 ca, có bảng kết quả)`**. Chi tiết cách làm và comment Jira: xem `familyconnect\docs\kiem-thu-fmlcn-71.md`.

---

## 8. Bảng lệnh nhanh

| Việc cần làm | Lệnh |
|---|---|
| Bật PostgreSQL | `C:\Users\ADMIN\pgsql\start-pg.cmd` |
| Tắt PostgreSQL | `C:\Users\ADMIN\pgsql\stop-pg.cmd` |
| Tạo lại database + schema + dữ liệu mẫu | `familyconnect\db\dev\setup-db.cmd` |
| Demo API 1 thẻ | `node demo\demo-api.mjs 45` |
| Demo web (dữ liệu mẫu) | `node demo\web-demo.mjs` |
| Web thật bằng Docker | `docker compose up --build -d` → http://localhost:3000 |
| Dừng stack Docker | `docker compose down` |
| Chạy 3 service | compound trong Run & Debug |
| Chạy test | task `npm test: community-service` |

> `setup-db.cmd` chạy lại nhiều lần vẫn an toàn: database/bảng đã có thì bỏ qua.

---

## 9. Sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| `node`/`psql` không nhận diện | Thoát hẳn VS Code rồi mở lại (PATH mới chỉ áp dụng cho tiến trình mới) |
| `Khong ket noi duoc PostgreSQL` | Chưa bật PostgreSQL → chạy `start-pg.cmd`; hoặc cổng 5432 bị chương trình khác chiếm |
| `password authentication failed` | Dùng đúng mật khẩu trong bảng database (mỗi service một user riêng, xem mục 6) |
| `EADDRINUSE 3903` / `4173` | Đang có tiến trình cũ: tắt cửa sổ demo cũ, hoặc `DEMO_PORT=3904`, `node demo\web-demo.mjs 4174` |
| `database "community_demo" does not exist` | Chạy `familyconnect\db\dev\setup-db.cmd` |
| Trang web báo "Chưa có dữ liệu mẫu cho …" | Đang mở bản web trong repo (`USE_MOCKS: false`). Dùng `node demo\web-demo.mjs` |
| `psql: ... No such file or directory` với đường dẫn có dấu | Không truyền đường dẫn tuyệt đối chứa tiếng Việt cho `psql`; `cd` vào thư mục rồi truyền tên file (các script đã làm sẵn) |
| Gọi API trực tiếp bị `403 FORBIDDEN` dù đúng thành viên | Thiếu header `X-User-Role: FAMILY_MEMBER` (mặc định là `GUEST`) |

---

## 10. Ghi chú kỹ thuật

- **Docker Desktop đã cài** (Engine 29.10.1). Có 2 cách chạy: (a) PostgreSQL portable + Node.js như tài liệu này; (b) toàn bộ stack bằng `docker compose` — xem `familyconnect\docs\demo-web-docker.md`.
- `auth-service` tự tạo bảng `users` và seed tài khoản khi khởi động nên **đăng nhập thật được**. `event-service`, `heritage-service` vẫn mới có khung (`40-event.sql`, `50-heritage.sql` chỉ có chú thích) nên 2 trang Sự kiện / Di sản số chưa dùng được.
- Database dùng cho từng mục:
  - `community_demo` — demo API (bị xoá/tạo lại bảng mỗi lần chạy)
  - `community_test` — `npm test`
  - `community_db` — service chạy ở cổng 3003
  - `genealogy_db` — có sẵn 4 thành viên mẫu (user 5, 6, 7, 8) do `db/dev/seed-demo.sql` nạp
