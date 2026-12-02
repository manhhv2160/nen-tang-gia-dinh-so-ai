# FamilyConnect

Nền tảng cộng đồng gia đình số, theo mô hình microservice.

```
docker compose up --build     # web: http://localhost:3000, gateway: http://localhost:8080
```


- `docs/` quy ước, hợp đồng API, phân công, kiến trúc
- `services/<tên>-service/README.md` bảng sở hữu và endpoint của từng service
- `web/` giao diện (HTML, CSS, JavaScript)
- Trang cây gia phả cho phép FAMILY_ADMIN và SYSTEM_ADMIN quản lý thành viên, quan hệ cha-con và hôn nhân.
