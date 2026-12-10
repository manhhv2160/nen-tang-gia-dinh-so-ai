# Chạy thử community-service bằng Docker

> Yêu cầu của leader: hoàn thành service và **chạy thử bằng Docker** để xem service có hoạt động đúng như mong muốn không.

Tài liệu này gồm 3 phần: máy hiện tại đang ở đâu, đã kiểm chứng được gì, và cách chạy Docker khi có Docker.

---

## 1. Máy hiện tại

| Thành phần | Trạng thái |
|---|---|
| Windows 11 Pro | ✅ |
| Node.js 22 + PostgreSQL 18 (portable) | ✅ |
| Docker / Docker Desktop | ❌ chưa cài |
| WSL2 / Hyper-V | ❌ chưa bật |
| Quyền cài đặt | Tài khoản thuộc nhóm Administrators nhưng terminal đang chạy **không elevated** → cài Docker cần bấm UAC |

Vì vậy **không thể gõ `docker` trên máy này ngay bây giờ**. Muốn chạy Docker thật cần một trong hai:

1. Cài Docker Desktop (quyền admin + khởi động lại máy), hoặc
2. Chạy trên một máy đã có Docker.

---

## 2. Đã kiểm chứng gì trên máy này (không cần Docker)

Để chắc lỗi (nếu có) nằm ở phần đóng gói chứ không phải ở service, mình đã chạy **đúng các bước mà Dockerfile làm**, chỉ bỏ phần container hoá:

1. Copy `shared/` + `services/community-service/` sang thư mục sạch (giống `COPY` trong Dockerfile).
2. Chạy `npm install --omit=dev` → **79 gói**, không lỗi.
3. Chạy đúng lệnh `CMD` của Dockerfile: `node src/server.js` với các biến môi trường giống `docker-compose.yml`.
4. Gọi thử API.

Kết quả:

```
ĐẠT  | 200 | 200 | GET /health — UP
ĐẠT  | 200 | 200 | GET /api/posts?family_id=1 — 0 bài
ĐẠT  | 201 | 201 | POST /api/posts (hợp lệ) — post_id=1
ĐẠT  | 401 | 401 | GET /api/posts (không danh tính)
ĐẠT  | 400 | 400 | POST /api/posts (post_type=SPAM)
ĐẠT  | 404 | 404 | GET /api/posts/999999

KẾT LUẬN: service hoạt động đúng như mong đợi
```

Ngoài ra bộ kiểm thử nghiệp vụ **60/60 ca** (đúng / sai / phân quyền / dữ liệu không hợp lệ) đã chạy trên PostgreSQL thật — xem `docs/kiem-thu-fmlcn-71.md`.

Kết luận: **service đã đúng**. Việc còn lại chỉ là đóng gói và chạy trong container.

---

## 3. Cách chạy khi đã có Docker

### Cách A — một lệnh (khuyến nghị)

Tại thư mục gốc dự án (nơi có `docker-compose.yml`):

```bat
kiem-tra-docker.cmd
```

Script tự làm 6 bước:

1. Build image từ `services/community-service/Dockerfile`.
2. Tạo network riêng `fc-smoke`.
3. Chạy PostgreSQL tạm và nạp schema trong `db/init`.
4. Chạy container community-service.
5. Chờ `/health` rồi chạy 4 ca kiểm tra (health / 401 / 400 / 404).
6. In log + `docker ps`, giữ container lại để chụp ảnh.

Kết quả mong đợi:

```
[5/6] Kiem tra API ...
ĐẠT  | 200 | 200 | GET /health — UP
ĐẠT  | 401 | 401 | GET /api/posts (không danh tính)
ĐẠT  | 400 | 400 | GET /api/posts (thiếu family_id)
ĐẠT  | 404 | 404 | GET /api/posts/999999

KẾT LUẬN: 4/4 ĐẠT — container hoạt động đúng
KET LUAN: SERVICE HOAT DONG DUNG
```

Dọn dẹp sau khi chụp ảnh:

```bat
docker rm -f fc-smoke-community fc-smoke-db && docker network rm fc-smoke
```

### Cách B — bằng docker compose (giống môi trường nhóm)

```bat
cd familyconnect
docker compose build community-service
docker compose up -d db community-service
docker compose ps
docker compose logs --tail 20 community-service
```

Kỳ vọng trong log:

```
community-service listening on port 3003
```

**Lưu ý:** `docker-compose.yml` chỉ mở cổng ra ngoài cho gateway (8080) và web (3000). `community-service` không có `ports`, nên **không gọi được `http://localhost:3003` từ máy host**. Phải gọi từ bên trong container:

```bat
docker compose exec community-service node -e "fetch('http://127.0.0.1:3003/health').then(r=>r.text()).then(console.log)"
```

Kỳ vọng:

```json
{"success":true,"status_code":200,"message":"OK","data":{"service":"community-service","status":"UP","time":"..."}}
```

Kiểm tra 401 (không gửi danh tính):

```bat
docker compose exec community-service node -e "fetch('http://127.0.0.1:3003/api/posts?family_id=1').then(async r=>console.log(r.status, await r.text()))"
```

Kiểm tra 400 (thiếu `family_id`, có danh tính):

```bat
docker compose exec community-service node -e "fetch('http://127.0.0.1:3003/api/posts',{headers:{'X-User-Id':'5','X-User-Role':'FAMILY_MEMBER'}}).then(async r=>console.log(r.status, await r.text()))"
```

Kiểm tra 404:

```bat
docker compose exec community-service node -e "fetch('http://127.0.0.1:3003/api/posts/999999',{headers:{'X-User-Id':'5','X-User-Role':'FAMILY_MEMBER'}}).then(async r=>console.log(r.status, await r.text()))"
```

> Muốn gọi thẳng từ host cho tiện thì thêm tạm vào service `community-service`:
> ```yaml
> ports:
>   - "127.0.0.1:3003:3003"
> ```
> rồi `docker compose up -d community-service`. Không nên commit thay đổi này nếu nhóm không thống nhất.

---

## 4. Bằng chứng gửi leader

Chụp 3 ảnh:

1. **Container đang chạy** — `docker compose ps` hoặc `docker ps` (thấy `fc-smoke-community` / `community-service` trạng thái `Up`).
2. **Log service** — `docker compose logs community-service` có dòng `listening on port 3003`.
3. **Kết quả gọi API** — `/health` trả `status: UP`, kèm 401 / 400 / 404.

Nếu chạy `kiem-tra-docker.cmd` thì ảnh thứ 3 là nguyên khối `ĐẠT | ... | KẾT LUẬN: 4/4 ĐẠT`.

Câu nói với leader:

> Em đã build image và chạy container community-service. Service lên, `/health` trả `UP`, các trường hợp sai trả đúng 401/400/404. Bộ kiểm thử nghiệp vụ 60 ca cũng đạt 60/60.

---

## 5. Lỗi thường gặp

| Lỗi | Nguyên nhân | Cách sửa |
|---|---|---|
| `docker: not found` | Chưa cài Docker Desktop | Cài Docker Desktop (mục 6) |
| `Cannot connect to the Docker daemon` | Docker Desktop chưa chạy | Mở Docker Desktop, chờ "Engine running" |
| `port is already allocated` | Cổng 3003/5432 bị chiếm | Tắt service đang chạy, hoặc đổi cổng publish |
| `database "community_db" does not exist` | Volume `pgdata` cũ, init không chạy lại | `docker compose down -v` rồi up lại (xoá dữ liệu) |
| Build rất chậm | Gửi cả `node_modules` vào build context | Đã thêm `.dockerignore` |
| `password authentication failed` | Sai `DATABASE_URL` | Trong compose dùng host `db`, không phải `localhost` |
| Container community lên trước DB | compose chưa đặt `condition: service_healthy` | Chờ vài giây rồi `docker compose restart community-service` |

---

## 6. Nếu muốn cài Docker Desktop trên máy này

Điều kiện: quyền admin (bấm UAC), dung lượng trống ~4 GB, khởi động lại máy 1 lần.

1. Tải **Docker Desktop for Windows** tại `https://www.docker.com/products/docker-desktop/`.
2. Chuột phải file cài → **Run as administrator** → bấm **Yes** ở hộp thoại UAC.
3. Giữ tuỳ chọn **Use WSL 2 instead of Hyper-V** (mặc định).
4. Cài xong → **Restart**.
5. Mở **Docker Desktop**, chờ đến khi góc dưới ghi **Engine running**.
6. Kiểm tra:
   ```bat
   docker version
   docker run --rm hello-world
   ```
7. Chạy `kiem-tra-docker.cmd`.

> Nếu máy không cho cài (máy trường, không có quyền admin), dùng một máy đã có Docker để chạy `kiem-tra-docker.cmd`, hoặc báo leader rằng máy cá nhân không đủ điều kiện cài Docker và gửi kèm bằng chứng ở mục 2 + 4.

---

## 7. Vì sao bài test trong container chỉ có 4 ca

4 ca đó được chọn để **không phụ thuộc genealogy-service** (service của người khác):

| Ca | Vì sao không cần genealogy |
|---|---|
| `/health` | Route tĩnh, không gọi service khác |
| Thiếu danh tính → 401 | `requireRole` chặn trước khi vào controller |
| Thiếu `family_id` → 400 | Validate query/body trước khi kiểm tra quyền |
| Bài không tồn tại → 404 | Tìm trong DB trước, không thấy thì trả 404 |

Các ca cần `200/201` (tạo bài, đọc danh sách) phải gọi genealogy để xác nhận thành viên dòng họ. Phần này đã được phủ đầy đủ trong **60 ca** chạy trên máy host (`docs/kiem-thu-fmlcn-71.md`), nên không cần dựng cả hệ thống trong Docker chỉ để chứng minh service chạy được.
