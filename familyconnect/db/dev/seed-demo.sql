-- Dữ liệu mẫu cho demo community-service (FMLCN-45 → 48).
-- Chạy trong database genealogy_db, sau khi đã nạp db/init/20-genealogy.sql.
--
--   psql -U genealogy_svc -d genealogy_db -f db/dev/seed-demo.sql
--
-- 4 tài khoản demo (khớp header X-User-Id dùng trong test/demo):
--   5 → thành viên đã xác minh của gia đình 1
--   6 → thành viên đã xác minh của gia đình 1
--   7 → thành viên đã xác minh của gia đình 2 (người ngoài)
--   8 → thành viên CHƯA xác minh của gia đình 1 (bị chặn)

BEGIN;

INSERT INTO family (family_id, user_id, family_name, description)
VALUES (1, 5, 'Dòng họ Nguyễn', 'Gia đình mẫu cho demo'),
       (2, 7, 'Dòng họ Trần', 'Gia đình mẫu cho demo')
ON CONFLICT (family_id) DO NOTHING;

INSERT INTO member (member_id, family_id, user_id, full_name, gender, date_of_birth, generation, is_verified)
VALUES (1, 1, 5, 'Nguyễn Văn An', 'MALE', '1960-01-01', 1, TRUE),
       (2, 1, 6, 'Nguyễn Thị Bình', 'FEMALE', '1965-03-08', 1, TRUE),
       (3, 2, 7, 'Trần Văn Cường', 'MALE', '1970-05-20', 1, TRUE),
       (4, 1, 8, 'Nguyễn Văn Dũng', 'MALE', '2000-09-09', 3, FALSE)
ON CONFLICT (member_id) DO NOTHING;

-- Đồng bộ sequence để lần INSERT sau không trùng khoá.
SELECT setval(pg_get_serial_sequence('family', 'family_id'), (SELECT MAX(family_id) FROM family));
SELECT setval(pg_get_serial_sequence('member', 'member_id'), (SELECT MAX(member_id) FROM member));

COMMIT;

SELECT m.member_id, m.user_id, m.family_id, m.is_verified, m.full_name
FROM member m
ORDER BY m.member_id;
