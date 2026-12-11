# ai-service

Phụ trách: Người 5 · Cổng nội bộ: 3006 · Database: chưa cần

## Dữ liệu sở hữu
- Không có bảng quan hệ (có thể thêm chỉ mục tìm kiếm sau)

Không đọc bảng của service khác và không có khóa ngoại sang service khác.

## Endpoint công khai (qua gateway, tiền tố `/api/v1`)
| Phương thức | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/ai/search?q=&family_id=` | Tìm kiếm trong dòng họ; `q` bắt buộc, giới hạn kết quả tối đa 20 |
| POST | `/ai/assistant` | Hỏi đáp về dòng họ (`family_id`, `question` bắt buộc; tối đa 10 lượt lịch sử) |
| POST | `/ai/explain-relationship` | Giải thích quan hệ (`from_member_id`, `to_member_id` bắt buộc) |
| POST | `/ai/summarize` | Tóm tắt văn bản (tối đa 20.000 ký tự) |
| GET | `/ai/recommendations?member_id=` | Gợi ý thành viên và di sản liên quan (tối đa 10 kết quả) |

## Endpoint nội bộ (`/internal`, gateway không công khai)
| Phương thức | Đường dẫn | Mô tả |
|---|---|---|
| | | Không có |

## Gọi tới service khác
- genealogy (memberships, tra cứu thành viên theo `family_ids`, hồ sơ thành viên và relation-query nội bộ)
- heritage (tra cứu di sản theo `family_ids`)

## Danh sách việc
- [x] Model và bảng trong `db/init` (không có schema riêng)
- [x] Repository, Service, Controller, Route
- [x] Endpoint `GET /health` và `GET /metrics`
- [x] Phân quyền theo header `X-User-Role` (xem docs/conventions.md)
- [x] Cập nhật bảng endpoint trong README này và docs/api-contract.md

## Hỏi đáp tự do

Trợ lý có thể trả lời câu hỏi bằng dữ liệu thực của dòng họ: số thành viên, danh sách theo thế hệ/gioi tính, thông tin nghề nghiệp/địa chỉ, tư liệu di sản và giải thích quan hệ. Dữ liệu được lấy qua các endpoint nội bộ của genealogy-service và heritage-service; không truy cập trực tiếp database của service khác.
