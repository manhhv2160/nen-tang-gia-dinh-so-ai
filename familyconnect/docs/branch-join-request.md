# Bổ sung tùy chọn tham gia nhánh gia phả

## Cài đặt trên dự án fmlcn.zip đang chạy

Giải nén bản patch và ghi đè đúng thư mục `familyconnect` (thư mục chứa `docker-compose.yml`). Không cần xóa volume hoặc dữ liệu. Mở PowerShell trong `familyconnect`:

```powershell
docker compose up -d db
Get-Content -Raw .\db\init\21-branch-requests.sql | docker compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1
docker compose up -d --build gateway genealogy-service
```

Chờ DB healthy trước lệnh migration. Nếu cấu hình POSTGRES_USER đã đổi, thay `postgres` trong tham số `-U` tương ứng. File SQL có `IF NOT EXISTS`; database mới sẽ tự chạy file khi PostgreSQL khởi tạo. Không chạy `docker compose down -v`. Nếu web chưa chạy, `docker compose up -d`.

## Sử dụng

1. Đăng nhập tài khoản bình thường, vào **Hồ sơ cá nhân**. Form thông tin tài khoản và đổi mật khẩu cũ giữ nguyên.
2. Ở **Tham gia nhánh gia phả (tùy chọn)**, chọn dòng họ, nhánh, nhập ghi chú nếu muốn, gửi yêu cầu. Một tài khoản có tối đa một yêu cầu PENDING tại một thời điểm. Có thể gửi lại sau khi bị từ chối; không được đăng ký vào dòng họ đã có hồ sơ liên kết (không phải tính năng chuyển nhánh).
3. Quản trị gia đình vào **Quản lý dòng họ**, chọn dòng họ mình quản lý, xem mục **Yêu cầu tham gia nhánh gia phả**. Quản trị hệ thống có thể chọn mọi dòng họ theo quyền hiện tại.
4. Xét duyệt: chọn hồ sơ còn sống, chưa liên kết trong nhánh đó, hoặc chọn rõ ràng tạo hồ sơ mới nếu chưa tồn tại. Hệ thống không tự suy luận quan hệ cha mẹ/con hoặc tạo quan hệ huyết thống. Từ chối phải có lý do.
5. Chấp thuận: lưu liên kết, xác minh hồ sơ và yêu cầu trong một transaction; sau commit đồng bộ quyền qua Auth Service. Nếu Auth không phản hồi, yêu cầu đã APPROVED nhưng chờ đồng bộ quyền; quản trị viên bấm **Đồng bộ quyền lại**. Người dùng bấm Làm mới trong hồ sơ để xem kết quả. Đăng xuất/đăng nhập lại để lấy JWT mới sau khi quyền được nâng.

## API (qua gateway /api/v1)

| Method | Path | Quyền |
|---|---|---|
| GET | /branch-requests/catalog | Đã đăng nhập; chỉ tên và ID dòng họ/nhánh, cờ đã tham gia |
| GET | /branch-requests/mine | Đã đăng nhập; chỉ yêu cầu của bản thân |
| POST | /branch-requests | Đã đăng nhập; body `{branch_id,note}`; user_id từ JWT |
| GET | /branch-requests?family_id=... | FAMILY_ADMIN đúng dòng họ hoặc SYSTEM_ADMIN |
| GET | /branch-requests/:id/candidates | Quản trị đúng phạm vi |
| POST | /branch-requests/:id/review | Quản trị đúng phạm vi; body `{decision,review_note,member_id}` hoặc `{decision:"APPROVED",create_member:true}` |
| POST | /branch-requests/:id/sync-role | Quản trị đúng phạm vi; retry đồng bộ |

Trạng thái PENDING, APPROVED, REJECTED. `role_synced_at` cho biết quyền đã được đồng bộ. Các API mới đọc trực tiếp DB, không cache danh sách yêu cầu; cache gia phả được invalidation sau khi xét duyệt commit. Lưu ý danh mục nhánh cho người dùng đã đăng nhập là chủ ý để hỗ trợ chọn nhánh, không công khai hồ sơ thành viên. `branch_id` suy ra family_id nên không lưu thêm family_id trong bảng request. Xóa nhánh sẽ xóa request thuộc nhánh đó theo FK; xóa member sẽ đặt member_id của request về NULL. Không thay đổi chính sách xóa cũ của family/member/branch.

## Kiểm thử

- `cd services/genealogy-service; npm test`: 22 test đạt (18 cũ, 4 test mới, DB/Auth mô phỏng).
- Từ thư mục familyconnect: `node --test web/test/*.test.mjs`: 7 test cũ đạt.
- Chưa chạy PostgreSQL/Docker hoặc kiểm thử giao diện trong trình duyệt thực tại môi trường tạo patch. Kiểm tra thủ công sau migration với tài khoản GUEST và FAMILY_ADMIN/SYSTEM_ADMIN.
