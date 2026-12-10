# FMLCN-71 — Cách kiểm thử community-service

> Vé: **Kiểm thử service của mình: đúng, sai, phân quyền, dữ liệu không hợp lệ**
> Service: `services/community-service` (post / comment / reaction + internal stats, activity)
> Bộ test: `services/community-service/test/fmlcn-71.test.js` — **60 ca, 4 nhóm**

---

## 1. Nguyên tắc làm

Một vé kiểm thử không phải "chạy thử vài lần thấy đúng", mà là **bảng ca kiểm thử có kỳ vọng rõ ràng, chạy lại được, và có bằng chứng**.

Mỗi ca cần 4 thứ:

| Thành phần | Ví dụ |
|---|---|
| Dữ liệu vào | `POST /api/posts` body `{ family_id: '1', post_type: 'SPAM', content: 'x' }` |
| Kỳ vọng | `400`, `data.fields.post_type` |
| Thực tế | `400, post_type sai enum` |
| Kết quả | ĐẠT / HỎNG |

Và mỗi ca chỉ kiểm tra **một** điều. Đừng gộp "tạo bài + sửa bài + xoá bài" vào một ca, vì khi hỏng sẽ không biết hỏng ở đâu.

---

## 2. Bốn nhóm kiểm thử

| Nhóm | Câu hỏi cần trả lời | Mã HTTP kỳ vọng | Số ca |
|---|---|---|---|
| **ĐÚNG** | Làm đúng quy trình thì service trả gì? | 200 / 201 | 17 |
| **SAI** | Gọi vào thứ không tồn tại thì sao? | 404 | 8 |
| **PHÂN QUYỀN** | Ai được làm gì? | 401 / 403 | 12 |
| **DỮ LIỆU KHÔNG HỢP LỆ** | Dữ liệu bẩn bị chặn chưa? | 400 | 23 |

### 2.1. ĐÚNG — luồng chuẩn

Kiểm tra không chỉ "trả 200" mà còn **đúng dữ liệu**:

- `POST /api/posts` → 201, có `post_id`, `family_id`/`post_type`/`user_id` đúng
- `GET /api/posts?family_id=1` → 200, là mảng, có header `X-Total-Count`
- `GET /api/posts/:id` → 200, đúng bài vừa tạo
- `PATCH /api/posts/:id` → 200, nội dung đã đổi
- `POST /api/comments` → 201, `post_id` đúng
- `GET /api/comments?post_id=` → 200, đúng số bình luận
- `POST /api/reactions` lần 1 → **201**, lần 2 → **200** và **giữ nguyên `reaction_id`**
- `GET /internal/stats?family_id=1` → 200, `posts_count` / `comments_count` / `reactions_count` / `posts_by_type` đúng
- `GET /internal/activity?family_id=1&limit=5` → 200, sắp xếp mới nhất trước
- `DELETE` comment / reaction / post → 200, `data = null`
- `SYSTEM_ADMIN` đọc và sửa được dữ liệu dòng họ khác

### 2.2. SAI — tài nguyên không tồn tại

- `GET/PATCH/DELETE /api/posts/999999` → 404 `NOT_FOUND`
- `POST /api/comments` với `post_id = 999999` → 404
- `GET /api/comments?post_id=999999`, `GET /api/reactions?post_id=999999` → 404
- Route không tồn tại (`/api/khong-co`) → 404 nhưng **vẫn đúng khuôn** `{ success, status_code, message, data }`

> Điểm dễ sai: nhiều bạn chỉ kiểm tra `res.status === 404` mà quên kiểm tra **thân phản hồi** có đúng khuôn chung không.

### 2.3. PHÂN QUYỀN — 4 tầng

| Tầng | Cách giả lập | Kỳ vọng |
|---|---|---|
| Chưa đăng nhập | không gửi header | 401 `UNAUTHENTICATED` |
| Header sai định dạng | `X-User-Id: abc` | 401 (coi như chưa đăng nhập) |
| Sai vai trò | `X-User-Role: GUEST` | 403 `FORBIDDEN` |
| Thành viên chưa xác minh | `is_verified = false` | 403 |
| Khác dòng họ | user 7 đọc/bình luận dòng họ 1 | 403 |
| Không phải tác giả | user 6 sửa/xoá bài của user 5 | 403 |
| Quản trị | `SYSTEM_ADMIN` | 200 (bỏ qua membership) |

Câu hỏi tự kiểm tra: **"Nếu tôi đổi `X-User-Id` thành người khác thì có làm được không?"** Nếu được → thiếu kiểm tra quyền.

### 2.4. DỮ LIỆU KHÔNG HỢP LỆ — 5 kiểu

1. **Thiếu trường bắt buộc**: `family_id`, `post_id`, `content`
2. **Sai kiểu**: `title: 123`, body là mảng `[1,2,3]`
3. **Sai enum**: `post_type: 'SPAM'`, `reaction_type: 'SMILE'`
4. **Vượt giới hạn**: content > 10.000, title > 255, bình luận > 5.000, `limit` ngoài khoảng, `offset` âm, id vượt BIGINT
5. **Sai định dạng**: JSON hỏng `{bad json`, `family_id = 'abc'`, `family_id = 0`

Kỳ vọng chung: **400** + `data.fields.<tên trường>` để client biết sửa trường nào.

---

## 3. Cấu trúc file test

```
services/community-service/test/
├── api.test.js          (18 ca cũ — FMLCN-45/46/47)
├── audit.test.js        (FMLCN-48)
├── fmlcn-71.test.js     (60 ca — vé này)
└── chay-fmlcn-71.cmd    (chạy 1 phát, in bảng kết quả)
```

File test gồm 5 phần:

**a) Danh tính giả** — mô phỏng genealogy-service trả về membership:

```js
const MEMBERSHIPS = {
    5: [{ family_id: '1', member_id: '1', is_verified: true }],
    6: [{ family_id: '1', member_id: '2', is_verified: true }],
    7: [{ family_id: '2', member_id: '3', is_verified: true }],
    8: [{ family_id: '1', member_id: '4', is_verified: false }],
};
const AUTHOR   = { 'X-User-Id': '5', 'X-User-Role': 'FAMILY_MEMBER' };
const OUTSIDER = { 'X-User-Id': '7', 'X-User-Role': 'FAMILY_MEMBER' };
```

**b) `before()`** — nạp lại schema thật vào database test, dựng genealogy/report giả, import app:

```js
await db.query('DROP TABLE IF EXISTS reaction, comment, post CASCADE');
await db.query(schema);                  // db/init/30-community.sql
stub = createServer(...);                // /internal/memberships + /internal/audit
process.env.DATABASE_URL = DB_URL;
const { default: expressApp } = await import('../src/app.js');
```

**c) Helper gọi API + kiểm tra khuôn chung**:

```js
async function api(method, path, { headers = AUTHOR, body, rawBody } = {}) { ... }
function assertEnvelope(r) { /* success, status_code, message, data */ }
```

**d) Helper khai báo ca** — vừa chạy test, vừa ghi vào bảng kết quả:

```js
tc('PHÂN QUYỀN', 'sửa bài của người khác', '403 FORBIDDEN', async () => {
    const r = await api('PATCH', `/api/posts/${postId}`, {
        headers: MEMBER2, body: { content: 'sửa trộm' },
    });
    assert.equal(r.status, 403);
    return '403 (không phải tác giả)';   // <- cột "THỰC TẾ"
});
```

**e) `after()`** — đóng app/stub/db rồi in bảng:

```
+-----+----------------------+-----------------------------------+-------------------------+---------------------------+-----+
| STT | NHÓM                 | TRƯỜNG HỢP                        | KỲ VỌNG                 | THỰC TẾ                   | KQ  |
+-----+----------------------+-----------------------------------+-------------------------+---------------------------+-----+
| 27  | PHÂN QUYỀN           | sửa bài của người khác            | 403 FORBIDDEN           | 403 (không phải tác giả)  | ĐẠT |
...
  TỔNG: 60 ca  |  ĐẠT: 60  |  HỎNG: 0  ->  ĐẠT TOÀN BỘ
```

---

## 4. Cách chạy

### Cách 1 — file .cmd (nhanh nhất)

Nháy đúp hoặc gõ trong terminal VS Code:

```bat
familyconnect\services\community-service\test\chay-fmlcn-71.cmd
```

File này tự đặt `TEST_DATABASE_URL` và chạy với reporter `spec` (bảng in sạch, không bị tiền tố `#`).

### Cách 2 — VS Code Task

`Ctrl+Shift+P` → `Tasks: Run Task` → **Test: FMLCN-71 (60 ca, có bảng kết quả)**

### Cách 3 — gõ tay

```bat
cd familyconnect\services\community-service
set TEST_DATABASE_URL=postgres://community_svc:community_dev_pw@localhost:5432/community_test
node --test --test-reporter=spec --test-concurrency=1 test/fmlcn-71.test.js
```

### Chạy toàn bộ test của service

```bat
npm test
```

`npm test` chạy cả `api.test.js`, `audit.test.js`, `fmlcn-71.test.js` (mỗi file một tiến trình riêng, tuần tự).

> **Bắt buộc:** PostgreSQL phải đang chạy (`C:\Users\ADMIN\pgsql\start-pg.cmd`) và đã chạy `db\dev\setup-db.cmd` một lần.

---

## 5. Lấy bằng chứng cho Jira

1. Mở terminal VS Code, **phóng to cửa sổ** (bảng rộng ~145 ký tự).
2. Chạy `test\chay-fmlcn-71.cmd`.
3. Chụp ảnh terminal gồm **3 phần**:
   - dòng tiêu đề `FMLCN-71 — KẾT QUẢ KIỂM THỬ community-service (…thời gian…)`
   - bảng 60 dòng
   - dòng tổng `TỔNG: 60 ca | ĐẠT: 60 | HỎNG: 0 -> ĐẠT TOÀN BỘ`
4. Nếu ảnh dài, chụp 2 ảnh: một ảnh phần **ĐÚNG + SAI**, một ảnh phần **PHÂN QUYỀN + DỮ LIỆU KHÔNG HỢP LỆ** (kèm dòng tổng).
5. Dán ảnh vào comment vé, kèm 1–3 câu.

### Comment mẫu

> Đã bổ sung bộ kiểm thử tự động cho community-service: **60 ca / 4 nhóm** (đúng 17, sai 8, phân quyền 12, dữ liệu không hợp lệ 23), chạy trên PostgreSQL thật với genealogy/report giả lập — **60/60 đạt**.
> Lệnh chạy: `test\chay-fmlcn-71.cmd` (hoặc `node --test test/fmlcn-71.test.js`). Bảng kết quả chi tiết ở ảnh đính kèm.

---

## 6. Checklist trước khi đóng vé

- [ ] Mỗi nhóm có ít nhất 5 ca, tổng ≥ 40 ca
- [ ] Mỗi ca có **kỳ vọng** và **thực tế** rõ ràng, không chỉ "chạy không lỗi"
- [ ] Ca ĐÚNG kiểm tra **nội dung** trả về, không chỉ mã HTTP
- [ ] Ca PHÂN QUYỀN phủ đủ: chưa đăng nhập (401), sai vai trò (403), khác dòng họ (403), không phải tác giả (403)
- [ ] Ca DỮ LIỆU KHÔNG HỢP LỆ phủ đủ 5 kiểu: thiếu trường, sai kiểu, sai enum, vượt giới hạn, sai định dạng
- [ ] Mọi phản hồi (kể cả lỗi) đúng khuôn `{ success, status_code, message, data }`
- [ ] Chạy lại từ đầu vẫn xanh (test tự tạo lại bảng, không phụ thuộc dữ liệu cũ)
- [ ] Ảnh chụp có **thời gian chạy** và **dòng tổng kết**
- [ ] Không đưa ảnh vé này vào bộ ảnh FMLCN-45 → 48 (vé khác người phụ trách)

---

## 7. Thêm ca mới (khi reviewer yêu cầu)

Copy một khối `tc(...)` và sửa 4 chỗ:

```js
tc('DỮ LIỆU KHÔNG HỢP LỆ', 'tên ca ngắn gọn', 'kỳ vọng', async () => {
    const r = await api('POST', '/api/posts', { body: { /* dữ liệu bẩn */ } });
    assert.equal(r.status, 400);
    return 'mô tả thực tế';
});
```

- `tc` tự thêm vào bảng kết quả, không cần sửa chỗ khác.
- Nếu ca cần dữ liệu tạo trước, tạo trong `before()` hoặc ngay trong ca đó (nhớ xoá sau khi xong).
- Chạy lại: bảng tự cập nhật số ca và dòng tổng.
