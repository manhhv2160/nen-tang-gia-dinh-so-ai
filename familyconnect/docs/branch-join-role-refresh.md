# Cập nhật quyền sau khi duyệt yêu cầu tham gia nhánh

Áp dụng trên bản fmlcn-branch-join đã cài đặt. Giải nén patch vào thư mục cha của `familyconnect`, ghi đè các file tương ứng. Không cần migration SQL mới.

```powershell
docker compose up -d --build auth-service genealogy-service
```

Chạy từ thư mục chứa docker-compose.yml. Web được mount trực tiếp nên chỉ cần Ctrl+F5. Gateway đã chuyển tiếp `/api/v1/auth/*` nên không cần build lại gateway.

- Genealogy Service chỉ ghi nhận role_synced_at sau khi nhận được vai trò FAMILY_MEMBER hoặc cao hơn từ Auth Service. Nếu đồng bộ thất bại, quản trị viên dùng nút Đồng bộ quyền lại trên trang Quản lý dòng họ.
- Auth Service nâng quyền GUEST thành FAMILY_MEMBER bằng cập nhật có điều kiện, không hạ quyền admin.
- POST /api/v1/auth/refresh-session yêu cầu JWT còn hạn, lấy vai trò từ Auth DB và ký JWT mới với thời hạn ban đầu; không nhận user_id hoặc role do frontend gửi.
- Frontend kiểm tra vai trò GUEST khi mở trang, khi quay lại tab và mỗi 15 giây khi tab hiển thị; nút Làm mới trong hồ sơ cũng kiểm tra khi có yêu cầu được duyệt và đồng bộ. Menu và vai trò trên hồ sơ cập nhật, dashboard tải lại sau khi vai trò đổi. Không kéo dài phiên đăng nhập.
- Phiên đã hết hạn vẫn cần đăng nhập lại; bản patch không thay đổi cơ chế thu hồi JWT hiện có.

Kiểm tra: đăng nhập bằng GUEST, gửi yêu cầu, duyệt bằng tài khoản quản trị ở trình duyệt khác, quay lại hồ sơ và bấm Làm mới hoặc đợi lần kiểm tra tiếp theo. Kiểm tra vai trò Thành viên dòng họ và truy cập cây gia phả/danh bạ của đúng dòng họ. Nếu quyền chưa đồng bộ thì xem yêu cầu trong trang quản lý dòng họ và bấm Đồng bộ quyền lại. Không sửa role thủ công trong database.

Test tự động: 22 Genealogy, 4 Auth (JWT thật, truy vấn DB mô phỏng), 10 frontend (storage/API mô phỏng). Chưa kiểm thử Docker/PostgreSQL/trình duyệt thật.
