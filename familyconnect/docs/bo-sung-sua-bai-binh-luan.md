# Bổ sung: sửa bài viết, sửa bình luận và nhãn "đã chỉnh sửa"

Yêu cầu bổ sung của leader (10/12/2026):

1. Chức năng **sửa bài viết** — trước đây chỉ có xóa bài.
2. Chức năng **sửa bình luận** — trước đây chỉ có xóa bình luận.
3. Bình luận đã sửa phải hiện nhãn gọn **"đã chỉnh sửa"**.

---

## 1. Đã thay đổi gì

### Backend (`community-service`)

API `PATCH /posts/:id` và `PATCH /comments/:id` đã có sẵn từ trước; lần này bổ sung
cờ `is_edited` để giao diện biết một mục đã bị sửa:

- `PostRepository` và `CommentRepository` trả thêm `is_edited`
  (`updated_at > created_at`).
- `POST` trả `is_edited=false`; `PATCH` trả `is_edited=true`.
- Không đổi schema, không thêm cột: cờ được tính từ `created_at`/`updated_at`.

### Giao diện (`web/feed.html` + `CommunityController.js`)

- Bài viết của chính mình có thêm nút **Sửa bài** cạnh **Xóa bài**.
  Bấm Sửa mở form tại chỗ: loại bài, tiêu đề, nội dung, **Lưu bài** / **Hủy**.
- Bình luận của chính mình có thêm nút **Sửa** cạnh **Xóa**.
  Bấm Sửa đổi nội dung ngay trong bình luận, có **Lưu** / **Hủy**.
- Sau khi sửa, mục đó hiện nhãn nhỏ **"đã chỉnh sửa"** (kèm tooltip thời điểm cập nhật).
- Quyền vẫn kiểm tra ở server: chỉ tác giả (hoặc `SYSTEM_ADMIN`) sửa được;
  người khác nhận `403 FORBIDDEN`.

### Kiểm thử

- `test/api.test.js`: thêm ca `PATCH /api/comments/:id` (403 nếu không phải tác giả,
  404 nếu không tồn tại, 200 + `is_edited=true` khi tác giả sửa) và kiểm tra
  `is_edited` của bài viết.
- Kết quả chạy trên PostgreSQL thật:

```
# tests 79
# pass 79
# fail 0
```

Trong đó: 19 ca `api.test.js` + `audit.test.js`, 60 ca `fmlcn-71.test.js` (vẫn 60/60).

---

## 2. Kiểm thử bằng tay trên web Docker

```powershell
cd "C:\Users\ADMIN\Documents\Dự án mặc định\familyconnect\familyconnect"
docker compose up -d --build community-service
```

Mở `http://127.0.0.1:3000/feed.html`, đăng nhập `admin@familyconnect.test` /
`FC-Local-Admin-2026!`, rồi:

1. Bấm **Sửa bài** ở một bài của mình → đổi nội dung → **Lưu bài**.
   Kiểm tra: nội dung mới hiện ra, có nhãn "đã chỉnh sửa".
2. Bấm **Sửa** ở một bình luận của mình → đổi nội dung → **Lưu**.
   Kiểm tra: bình luận hiện nội dung mới + nhãn "đã chỉnh sửa".
3. Bấm **Hủy** khi đang sửa → dữ liệu giữ nguyên.

Kiểm tra API trực tiếp:

```powershell
$login = Invoke-RestMethod -Uri "http://localhost:8080/api/v1/auth/login" `
  -Method Post -ContentType "application/json" `
  -Body (@{ email = "admin@familyconnect.test"; password = "FC-Local-Admin-2026!" } | ConvertTo-Json)
$h = @{ Authorization = "Bearer $($login.data.token)" }

# Sửa bài 2
Invoke-RestMethod -Uri "http://localhost:8080/api/v1/posts/2" -Method Patch -Headers $h `
  -ContentType "application/json" -Body (@{ content = "Noi dung da sua" } | ConvertTo-Json)

# Sửa bình luận 1
Invoke-RestMethod -Uri "http://localhost:8080/api/v1/comments/1" -Method Patch -Headers $h `
  -ContentType "application/json" -Body (@{ content = "Binh luan da sua" } | ConvertTo-Json)
```

Response mong đợi có `"is_edited": true`.

---

## 3. Comment cập nhật Jira (dán vào thẻ)

```
Đã bổ sung theo góp ý của leader:
- Sửa bài viết: nút "Sửa bài" trên bảng tin, form sửa tại chỗ (loại bài, tiêu đề, nội dung), gọi PATCH /posts/:id; chỉ tác giả/SYSTEM_ADMIN.
- Sửa bình luận: nút "Sửa" cạnh "Xóa", sửa tại chỗ, gọi PATCH /comments/:id; chỉ tác giả/SYSTEM_ADMIN.
- Nhãn "đã chỉnh sửa": API trả is_edited (updated_at > created_at); giao diện hiện nhãn nhỏ cạnh bài/bình luận đã sửa.
- Test: 79/79 đạt (19 ca api + 60 ca FMLCN-71), chạy trên PostgreSQL thật.
- Đã kiểm thử trên web Docker: http://127.0.0.1:3000/feed.html (admin@familyconnect.test).
```

---

## 4. Danh sách file thay đổi

| File | Nội dung |
|---|---|
| `services/community-service/src/repositories/PostRepository.js` | trả `is_edited` |
| `services/community-service/src/repositories/CommentRepository.js` | trả `is_edited` |
| `services/community-service/test/api.test.js` | ca sửa bình luận + kiểm tra cờ |
| `web/src/services/CommunityService.js` | `updateComment()` |
| `web/src/controllers/CommunityController.js` | nút Sửa, form sửa, nhãn "đã chỉnh sửa" |
| `web/src/models/Post.js` | đọc `is_edited` |
| `web/css/base.css` | style form sửa + nhãn |
| `docs/api-contract.md` | mô tả `is_edited` |
| `services/community-service/README.md` | endpoint + số test |
