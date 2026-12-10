# Chạy web thật bằng Docker (PostgreSQL + gateway + service)

Tài liệu này hướng dẫn dựng **toàn bộ stack bằng Docker** và mở giao diện web
dùng **API thật** (không phải dữ liệu mẫu).

Khác với `node demo\web-demo.mjs` (web đọc `mocks/*.json`), cách này chạy:

```
Trình duyệt → web (nginx :3000) → gateway (:8080) → auth / genealogy / community / ...
                                                        ↓
                                                  PostgreSQL (db)
```

---

## 1. Chuẩn bị

- Docker Desktop đang chạy (kiểm tra: `docker version`).
- Đứng tại thư mục gốc repo:

```powershell
cd "C:\Users\ADMIN\Documents\Dự án mặc định\familyconnect\familyconnect"
```

> Đúng thư mục có `docker-compose.yml`, **không phải** thư mục cha.

---

## 2. Dựng stack

```powershell
docker compose up --build -d
```

Lần đầu mất vài phút vì build 9 image. Kiểm tra:

```powershell
docker compose ps
```

Kết quả mong đợi (rút gọn):

```
familyconnect-db-1                  Up (healthy)   5432/tcp
familyconnect-gateway-1             Up             127.0.0.1:8080->8080/tcp
familyconnect-auth-service-1        Up             3001/tcp
familyconnect-genealogy-service-1   Up             3002/tcp
familyconnect-community-service-1   Up             3003/tcp
familyconnect-event-service-1       Up             3004/tcp
familyconnect-heritage-service-1    Up             3005/tcp
familyconnect-report-service-1      Up             3007/tcp
familyconnect-web-1                 Up             127.0.0.1:3000->80/tcp
familyconnect-ai-service-1          Up / Exited    xem mục 7
```

Mở: **http://localhost:3000/index.html**

---

## 3. Đăng nhập

`auth-service` tự tạo bảng `users` và seed sẵn 2 tài khoản khi khởi động:

| Vai trò | Email | Mật khẩu |
|---|---|---|
| SYSTEM_ADMIN | `admin@familyconnect.test` | `FC-Local-Admin-2026!` |
| GUEST | `test@familyconnect.test` | `FC-Local-Guest-2026!` |

Tài khoản admin dùng để xem được mọi dòng họ (bỏ qua kiểm tra thành viên).

---

## 4. Nạp dữ liệu mẫu gia phả

Schema được tạo tự động từ `db/init/*.sql` **chỉ ở lần đầu** volume được tạo.
Dữ liệu mẫu (15 thành viên, 3 chi họ, 5 hôn nhân, 16 quan hệ) phải nạp riêng:

```powershell
docker compose cp db/seed/genealogy-sample.sql db:/tmp/genealogy-sample.sql
docker compose exec -T db psql -U genealogy_svc -d genealogy_db -v sample_user_id=1 -f /tmp/genealogy-sample.sql
```

Kiểm tra:

```powershell
docker compose exec -T db psql -U genealogy_svc -d genealogy_db -tAc "select 'family='||count(*) from family union all select 'member='||count(*) from member"
```

Kết quả mong đợi:

```
family=1
member=15
```

> Nếu đã `docker compose down -v` (xoá volume) thì phải nạp lại dữ liệu mẫu.

---

## 5. Kiểm tra bằng API (trước khi mở web)

```powershell
$login = Invoke-RestMethod -Uri "http://localhost:8080/api/v1/auth/login" `
  -Method Post -ContentType "application/json" `
  -Body (@{ email = "admin@familyconnect.test"; password = "FC-Local-Admin-2026!" } | ConvertTo-Json)

$h = @{ Authorization = "Bearer $($login.data.token)" }

# Danh sách dòng họ
Invoke-RestMethod -Uri "http://localhost:8080/api/v1/families" -Headers $h

# Cây gia phả + danh sách thành viên
Invoke-RestMethod -Uri "http://localhost:8080/api/v1/tree?family_id=1" -Headers $h
Invoke-RestMethod -Uri "http://localhost:8080/api/v1/members?family_id=1" -Headers $h

# Tạo bài đăng thật
Invoke-RestMethod -Uri "http://localhost:8080/api/v1/posts" -Method Post -Headers $h `
  -ContentType "application/json" `
  -Body (@{ family_id = 1; title = "Chao mung"; content = "Bai dang that"; post_type = "NEWS" } | ConvertTo-Json)
```

Health từng service qua gateway:

```powershell
foreach ($s in @('auth','genealogy','community','event','heritage','ai','report')) {
  "$s -> " + (curl.exe -s -o NUL -w "%{http_code}" "http://localhost:8080/health/$s")
}
```

---

## 6. Trạng thái từng trang web

| Trang | Nguồn dữ liệu | Trạng thái |
|---|---|---|
| Cây gia phả (`tree.html`) | genealogy-service + `genealogy_db` | ✅ Chạy thật, 15 thành viên |
| Danh bạ (`members.html`) | genealogy-service + `genealogy_db` | ✅ Chạy thật |
| Bảng tin (`feed.html`) | community-service + `community_db` | ✅ Chạy thật: đăng bài, bình luận, cảm xúc |
| Đăng nhập (`index.html`) | auth-service + `auth_db` | ✅ Chạy thật (JWT qua gateway) |
| Tổng quan (`dashboard.html`) | — | ⚠️ HTML tĩnh, số liệu hard-code, chưa có controller |
| Quản trị (`admin.html`) | — | ⚠️ HTML tĩnh, chưa nối `AdminController` với API |
| Sự kiện (`events.html`) | event-service | ❌ 500 — service mới có khung (repository rỗng, `40-event.sql` chưa có bảng) |
| Di sản số (`heritage.html`) | heritage-service | ❌ 500 — service mới có khung (`50-heritage.sql` chưa có bảng) |

Ảnh chụp minh chứng: `docs/evidence/web-docker-feed.jpg`,
`docs/evidence/web-docker-tree.jpg`.

---

## 7. Lỗi đã biết (không chặn web)

| Lỗi | Nguyên nhân | Ghi chú |
|---|---|---|
| `ai-service` thoát với `ReferenceError: aiRoutes is not defined` | `services/ai-service/src/app.js` thiếu import `aiRoutes` và `ApiResponse` | Không trang web nào gọi AI; cần người phụ trách service sửa |
| `events` / `heritages` trả 500 | `event-service` / `heritage-service` chưa có schema + repository rỗng | Chờ 2 service hoàn thiện |
| Dashboard hiện 128 tài khoản, 342 thành viên | Số hard-code trong `web/dashboard.html` | Chưa nối API thống kê |

---

## 8. Đã sửa khi dựng stack

`db/init/20-genealogy.sql` thiếu dòng `\connect genealogy_db genealogy_svc`.
Không có dòng này, Docker nạp schema genealogy vào database `postgres`, khiến
API `/families`, `/tree`, `/members` báo `relation does not exist`.
Đã thêm dòng `\connect` giống `30-community.sql` và `60-report.sql`.

---

## 9. Dừng và dọn

```powershell
# Dừng, giữ dữ liệu
docker compose down

# Dừng và xoá toàn bộ dữ liệu (volume PostgreSQL)
docker compose down -v
```

Xem log một service:

```powershell
docker compose logs -f community-service
docker compose logs -f gateway
```

---

## 10. Sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| `port is already allocated` (3000/8080) | Tắt tiến trình đang giữ cổng, hoặc sửa port trong `docker-compose.yml` |
| `db` không lên `healthy` | `docker compose logs db`; nếu volume hỏng: `docker compose down -v` rồi up lại |
| Web mở được nhưng API 401 | Chưa đăng nhập hoặc token hết hạn — đăng nhập lại |
| API 502/503 | Service đích chưa lên: `docker compose ps`, xem log service đó |
| Đã nạp dữ liệu mẫu nhưng web trống | Kiểm tra đúng database `genealogy_db`, đúng `-U genealogy_svc` |
| Sửa code mà container không đổi | `docker compose up --build -d` (image cũ chưa build lại) |
