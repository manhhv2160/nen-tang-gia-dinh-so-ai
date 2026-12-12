# FamilyConnect

Nền tảng cộng đồng gia đình số, theo mô hình microservice.

```
docker compose up --build     # web: http://localhost:3000, gateway: http://localhost:8080
```

Trong `admin.html`, SYSTEM_ADMIN có thể tải hoặc khôi phục bản sao lưu toàn bộ sáu database và ảnh/tệp sự kiện, di sản (`.fcbak`, tối đa 1 GB). Khôi phục thay thế dữ liệu hiện tại; nên tạo backup trước và thực hiện trong thời gian ít người dùng.

`heritage-service` hiện dùng volume `heritage_uploads` để giữ tệp qua lần tạo lại container. Nếu nâng cấp từ phiên bản trước và container cũ còn tệp di sản, hãy sao chép chúng trước khi chạy `docker compose up --build` (PowerShell):

```powershell
$container = docker compose ps -q heritage-service
$source = Join-Path $env:TEMP 'familyconnect-heritage-uploads'
New-Item -ItemType Directory -Force $source | Out-Null
docker cp "${container}:/app/services/heritage-service/uploads/." $source
docker volume create familyconnect_heritage_uploads
docker run --rm --mount type=volume,source=familyconnect_heritage_uploads,target=/target --mount "type=bind,source=$source,target=/source,readonly" postgres:16-alpine sh -c 'cp -a /source/. /target/'
```

Sau đó có thể tạo lại service. Nếu container cũ đã bị thay thế trước khi sao chép, tệp chỉ nằm trong writable layer sẽ không còn. Tệp sự kiện tiếp tục dùng volume `event_uploads`.


- `docs/` quy ước, hợp đồng API, phân công, kiến trúc
- `services/<tên>-service/README.md` bảng sở hữu và endpoint của từng service
- `web/` giao diện (HTML, CSS, JavaScript)
- Trang cây gia phả có trực quan hóa quan hệ, tra cứu quan hệ và cho phép FAMILY_ADMIN/SYSTEM_ADMIN quản lý thành viên, quan hệ cha-con và hôn nhân.
- Trang quản lý dòng họ cho phép FAMILY_ADMIN/SYSTEM_ADMIN cập nhật dòng họ và quản lý nhánh; tạo/xóa dòng họ dành cho SYSTEM_ADMIN.
