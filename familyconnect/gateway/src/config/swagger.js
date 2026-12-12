const bearer = [{ bearerAuth: [] }];
const DESC = {
    '200': 'Thành công', '201': 'Tạo mới thành công', '400': 'Dữ liệu không hợp lệ (VALIDATION_ERROR)',
    '401': 'Thiếu hoặc sai token', '403': 'Không đủ quyền / không thuộc dòng họ',
    '404': 'Không tìm thấy', '409': 'Trùng dữ liệu hoặc xung đột', '413': 'Tệp quá lớn',
    '415': 'Định dạng tệp không được hỗ trợ', '429': 'Vượt giới hạn tốc độ',
    '500': 'Lỗi xử lý phía máy chủ', '503': 'Service không khả dụng'
};

const responses = (ok, errors) => {
    const r = { [ok]: { description: DESC[ok] } };
    errors.forEach((c) => { r[c] = { description: DESC[c] }; });
    return r;
};

const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string' }, example: '1' };
const q = (name, description, required = false, type = 'string') =>
    ({ name, in: 'query', required, description, schema: { type } });
const paging = [q('limit', 'Mặc định 50, tối đa 100', false, 'integer'), q('offset', 'Mặc định 0', false, 'integer')];
const sort = (d) => q('sort', d || 'Tên trường; thêm "-" để giảm dần');
const body = (properties, required = []) => ({
    required: true,
    content: { 'application/json': { schema: { type: 'object', required, properties } } }
});
const str = (example) => ({ type: 'string', example });

const op = (tag, summary, o = {}) => ({
    tags: [tag],
    summary,
    ...(o.description ? { description: o.description } : {}),
    ...(o.auth === false ? {} : { security: bearer }),
    ...(o.params ? { parameters: o.params } : {}),
    ...(o.body ? { requestBody: o.body } : {}),
    responses: responses(o.ok || '200', o.errors || [])
});

const paths = {
    '/health': { get: op('System', 'Trạng thái Gateway', { auth: false }) },
    '/metrics': { get: op('System', 'Metrics cho Prometheus', { auth: false }) },

    // ---------- Auth (auth-service) ----------
    '/api/v1/auth/register': {
        post: op('Auth', 'Đăng ký (vai trò mặc định GUEST)', {
            auth: false, ok: '201', errors: ['400', '409'],
            body: body({ email: str('user@gmail.com'), password: str('12345678'), full_name: str('Nguyễn Văn A'), phone: str('0901234567') }, ['email', 'password', 'full_name'])
        })
    },
    '/api/v1/auth/login': {
        post: op('Auth', 'Đăng nhập, nhận JWT', {
            auth: false, errors: ['400', '401', '429'],
            body: body({ email: str('admin@familyconnect.test'), password: str('FC-Local-Admin-2026!') }, ['email', 'password'])
        })
    },
    '/api/v1/auth/me': { get: op('Auth', 'Thông tin người dùng hiện tại', { errors: ['401'] }) },
    '/api/v1/users': {
        get: op('Users', 'Danh sách người dùng (Quản trị hệ thống)', {
            errors: ['401', '403'],
            params: [q('role', 'Lọc theo vai trò'), q('q', 'Email hoặc họ tên chứa'), paging[0], paging[1], sort('created_at, full_name')]
        })
    },
    '/api/v1/users/stats': {
        get: op('Users', 'Thống kê tài khoản', { errors: ['401'] })
    },
    '/api/v1/users/{id}': {
        get: op('Users', 'Chi tiết người dùng', { params: [idParam], errors: ['403', '404'] }),
        put: op('Users', 'Cập nhật hồ sơ người dùng', {
            params: [idParam], errors: ['400', '403', '404'],
            body: body({ full_name: str('Nguyễn Văn A'), current_password: str('old-password'), new_password: str('new-password') })
        }),
        delete: op('Users', 'Xóa người dùng (Quản trị hệ thống)', { params: [idParam], errors: ['403', '404', '409'] })
    },
    '/api/v1/users/{id}/role': {
        put: op('Users', 'Đổi vai trò (Quản trị hệ thống)', {
            params: [idParam], errors: ['400', '403', '404'],
            body: body({ role: str('FAMILY_MEMBER') }, ['role'])
        })
    },
    '/api/v1/users/{id}/verify': {
        put: op('Users', 'Duyệt tài khoản thành thành viên', { params: [idParam], errors: ['400', '403', '404'] })
    },
    '/api/v1/user-lookup': {
        get: op('Users', 'Tra họ tên theo danh sách id (tối đa 50, cần đăng nhập)', {
            params: [q('ids', 'Các id cách nhau dấu phẩy, tối đa 50', true)],
            errors: ['400', '401']
        })
    },

    // ---------- Genealogy (genealogy-service) ----------
    '/api/v1/families': {
        get: op('Genealogy', 'Danh sách dòng họ', { params: [q('q', 'Tên chứa'), ...paging, sort('family_name')], errors: ['400', '401'] }),
        post: op('Genealogy', 'Tạo dòng họ (Quản trị hệ thống)', {
            ok: '201', errors: ['400', '403'],
            body: body({ family_name: str('Họ Nguyễn'), description: str('Mô tả'), origin_place: str('Nghệ An') }, ['family_name'])
        })
    },
    '/api/v1/families/{id}': {
        get: op('Genealogy', 'Chi tiết dòng họ', { params: [idParam], errors: ['403', '404'] }),
        patch: op('Genealogy', 'Sửa dòng họ', { params: [idParam], errors: ['400', '403', '404'], body: body({ family_name: str('Họ Nguyễn'), description: str(''), origin_place: str('') }) }),
        delete: op('Genealogy', 'Xóa dòng họ (Quản trị hệ thống)', { params: [idParam], errors: ['403', '404'] })
    },
    '/api/v1/branches': {
        get: op('Genealogy', 'Danh sách nhánh họ', { params: [q('family_id', 'Bắt buộc', true), ...paging, sort('branch_name')], errors: ['400', '403'] }),
        post: op('Genealogy', 'Tạo nhánh', { ok: '201', errors: ['400', '403'], body: body({ family_id: str('1'), branch_name: str('Chi 1'), description: str('') }, ['family_id', 'branch_name']) })
    },
    '/api/v1/branches/{id}': {
        get: op('Genealogy', 'Chi tiết nhánh', { params: [idParam], errors: ['403', '404'] }),
        patch: op('Genealogy', 'Sửa nhánh', { params: [idParam], errors: ['400', '403', '404'], body: body({ branch_name: str('Chi 1'), description: str('') }) }),
        delete: op('Genealogy', 'Xóa nhánh', { params: [idParam], errors: ['403', '404'] })
    },
    '/api/v1/members': {
        get: op('Genealogy', 'Danh sách thành viên', {
            errors: ['400', '403'],
            params: [q('family_id', 'Bắt buộc', true), q('branch_id', ''), q('generation', '', false, 'integer'), q('gender', 'MALE, FEMALE, OTHER'),
                q('is_verified', '', false, 'boolean'), q('occupation', 'Nghề nghiệp chứa'), q('address', 'Nơi ở chứa'), q('q', 'Họ tên, nghề, địa chỉ chứa'), ...paging, sort('full_name, generation, date_of_birth')]
        }),
        post: op('Genealogy', 'Thêm thành viên (Quản trị dòng họ)', {
            ok: '201', errors: ['400', '403'],
            body: body({ family_id: str('1'), full_name: str('Nguyễn Văn An'), gender: str('MALE'), branch_id: str('1'), date_of_birth: str('1930-01-15'),
                date_of_death: str('2010-06-02'), generation: { type: 'integer', example: 1 }, occupation: str(''), education: str(''), address: str(''), bio: str('') }, ['family_id', 'full_name'])
        })
    },
    '/api/v1/members/{id}': {
        get: op('Genealogy', 'Chi tiết thành viên', { params: [idParam], errors: ['403', '404'] }),
        patch: op('Genealogy', 'Sửa thành viên', { params: [idParam], errors: ['400', '403', '404'], body: body({ full_name: str('Nguyễn Văn An'), gender: str('MALE'), generation: { type: 'integer', example: 1 } }) }),
        delete: op('Genealogy', 'Xóa thành viên (kèm quan hệ, hôn nhân)', { params: [idParam], errors: ['403', '404'] })
    },
    '/api/v1/members/{id}/link-user': {
        post: op('Genealogy', 'Gắn tài khoản vào thành viên', { params: [idParam], errors: ['400', '403', '404', '409'], body: body({ user_id: str('2') }, ['user_id']) })
    },
    '/api/v1/members/{id}/verify': {
        post: op('Genealogy', 'Xác minh thành viên (GUEST lên FAMILY_MEMBER)', { params: [idParam], errors: ['403', '404'] })
    },
    '/api/v1/relationships': {
        get: op('Genealogy', 'Danh sách quan hệ cha-con', { params: [q('parent_member_id', ''), q('child_member_id', ''), q('member_id', 'Là cha hoặc con')], errors: ['400', '403'] }),
        post: op('Genealogy', 'Tạo quan hệ cha-con', {
            ok: '201', errors: ['400', '403', '404', '409'],
            body: body({ parent_member_id: str('1'), child_member_id: str('3'), relationship_type: str('BIOLOGICAL') }, ['parent_member_id', 'child_member_id'])
        })
    },
    '/api/v1/relationships/{id}': {
        patch: op('Genealogy', 'Đổi loại quan hệ', { params: [idParam], errors: ['400', '403', '404'], body: body({ relationship_type: str('ADOPTED') }) }),
        delete: op('Genealogy', 'Xóa quan hệ', { params: [idParam], errors: ['403', '404'] })
    },
    '/api/v1/relationships/query': {
        get: op('Genealogy', 'Truy vấn quan hệ giữa hai thành viên', { params: [q('from_member_id', '', true), q('to_member_id', '', true)], errors: ['400', '403', '404'] })
    },
    '/api/v1/relation-query': {
        get: op('Genealogy', 'Alias của /relationships/query', { params: [q('from_member_id', '', true), q('to_member_id', '', true)], errors: ['400', '403', '404'] })
    },
    '/api/v1/marriages': {
        get: op('Genealogy', 'Danh sách hôn nhân', { params: [q('member_id', 'Bắt buộc', true)], errors: ['400', '403'] }),
        post: op('Genealogy', 'Tạo hôn nhân', {
            ok: '201', errors: ['400', '403', '404'],
            body: body({ spouse_1_member_id: str('1'), spouse_2_member_id: str('2'), marriage_date: str('1955-05-01'), status: str('MARRIED') }, ['spouse_1_member_id', 'spouse_2_member_id'])
        })
    },
    '/api/v1/marriages/{id}': {
        patch: op('Genealogy', 'Sửa hôn nhân', { params: [idParam], errors: ['400', '403', '404'], body: body({ marriage_date: str('1955-05-01'), status: str('DIVORCED') }) }),
        delete: op('Genealogy', 'Xóa hôn nhân', { params: [idParam], errors: ['403', '404'] })
    },
    '/api/v1/tree': {
        get: op('Genealogy', 'Dữ liệu cây gia phả (nodes + edges)', {
            errors: ['400', '403', '404'],
            params: [q('family_id', 'Bắt buộc', true), q('branch_id', ''), q('root_member_id', ''), q('depth', 'Số thế hệ đi xuống, tối đa 10', false, 'integer')]
        })
    },

    // ---------- Community (community-service) ----------
    '/api/v1/posts': {
        get: op('Community', 'Danh sách bài đăng', { params: [q('family_id', 'Bắt buộc', true), q('post_type', 'NEWS, ANNOUNCEMENT, GENERAL'), q('user_id', ''), ...paging, sort('created_at')], errors: ['400', '403'] }),
        post: op('Community', 'Đăng bài', { ok: '201', errors: ['400', '403'], body: body({ family_id: str('1'), content: str('Nội dung'), post_type: str('GENERAL'), title: str('Tiêu đề') }, ['family_id', 'content']) })
    },
    '/api/v1/posts/{id}': {
        get: op('Community', 'Chi tiết bài đăng', { params: [idParam], errors: ['403', '404'] }),
        patch: op('Community', 'Sửa bài (chính tác giả)', { params: [idParam], errors: ['400', '403', '404'], body: body({ title: str(''), content: str(''), post_type: str('NEWS') }) }),
        delete: op('Community', 'Xóa bài (kèm bình luận, cảm xúc)', { params: [idParam], errors: ['403', '404'] })
    },
    '/api/v1/comments': {
        get: op('Community', 'Danh sách bình luận', {
            description: 'Mỗi bình luận trả thêm `reported_by_me` (người dùng hiện tại đã báo cáo chưa) và `report_count` (tổng số báo cáo).',
            params: [q('post_id', 'Bắt buộc', true), sort('created_at')], errors: ['400', '403']
        }),
        post: op('Community', 'Bình luận', { ok: '201', errors: ['400', '403', '404'], body: body({ post_id: str('1'), content: str('Hay quá') }, ['post_id', 'content']) })
    },
    '/api/v1/comments/{id}': {
        patch: op('Community', 'Sửa bình luận', { params: [idParam], errors: ['400', '403', '404'], body: body({ content: str('') }, ['content']) }),
        delete: op('Community', 'Xóa bình luận', { params: [idParam], errors: ['403', '404'] })
    },
    '/api/v1/comments/{id}/reports': {
        post: op('Community', 'Báo cáo bình luận', {
            description: 'Thành viên dòng họ (không phải tác giả) báo cáo bình luận; mỗi người một lần cho mỗi bình luận. '
                + '`reason`: SPAM | HARASSMENT | HATE_SPEECH | FALSE_INFO | OTHER; `details` tối đa 1000 ký tự. '
                + 'Trả 201 kèm `CommentReport` trạng thái PENDING.',
            ok: '201',
            params: [idParam],
            errors: ['400', '403', '404', '409'],
            body: body({ reason: str('SPAM'), details: str('Nội dung không phù hợp') }, ['reason'])
        })
    },
    '/api/v1/comments/reports': {
        get: op('Community', 'Danh sách báo cáo bình luận (Quản trị dòng họ)', {
            description: 'Quản trị dòng họ xem báo cáo của bình luận thuộc dòng họ mình. '
                + '`status`: PENDING (mặc định nếu bỏ trống thì trả tất cả) | RESOLVED | REJECTED. '
                + 'Mỗi bản ghi kèm `comment_content`, `comment_author_id`, `post_id`, `family_id`.',
            params: [q('family_id', 'Bắt buộc', true), q('status', 'PENDING, RESOLVED, REJECTED'), ...paging],
            errors: ['400', '403']
        })
    },
    '/api/v1/comments/reports/{id}': {
        patch: op('Community', 'Xử lý báo cáo bình luận (Quản trị dòng họ)', {
            description: 'Duyệt (`RESOLVED`) hoặc từ chối (`REJECTED`) một báo cáo đang PENDING. '
                + '`note` tùy chọn, tối đa 1000 ký tự. Chỉ xử lý được báo cáo của dòng họ mình.',
            ok: '200',
            params: [idParam],
            errors: ['400', '403', '404', '409'],
            body: body({ status: str('RESOLVED'), note: str('Đã kiểm tra, bình luận không vi phạm') }, ['status'])
        })
    },
    '/api/v1/reactions': {
        get: op('Community', 'Danh sách cảm xúc', { params: [q('post_id', 'Bắt buộc', true)], errors: ['400', '403'] }),
        post: op('Community', 'Thả cảm xúc (đã có thì đổi loại, trả 200)', { ok: '201', errors: ['400', '403', '404'], body: body({ post_id: str('1'), reaction_type: str('LIKE') }, ['post_id']) })
    },
    '/api/v1/reactions/{id}': {
        delete: op('Community', 'Bỏ cảm xúc', { params: [idParam], errors: ['403', '404'] })
    },

    // ---------- Events (event-service) ----------
    '/api/v1/events': {
        get: op('Events', 'Danh sách sự kiện', { params: [q('family_id', 'Bắt buộc', true), q('from', 'So với start_time'), q('to', ''), q('upcoming', 'true: từ bây giờ', false, 'boolean'), q('user_id', ''), sort('start_time')], errors: ['400', '403'] }),
        post: op('Events', 'Tạo sự kiện', { ok: '201', errors: ['400', '403'], body: body({ family_id: str('1'), title: str('Giỗ tổ'), start_time: str('2026-11-20T01:00:00.000Z'), end_time: str('2026-11-20T05:00:00.000Z'), location: str(''), description: str('') }, ['family_id', 'title', 'start_time']) })
    },
    '/api/v1/events/{id}': {
        get: op('Events', 'Chi tiết sự kiện', { params: [idParam], errors: ['403', '404'] }),
        patch: op('Events', 'Sửa sự kiện (người tổ chức)', { params: [idParam], errors: ['400', '403', '404'], body: body({ title: str(''), start_time: str(''), end_time: str(''), location: str(''), description: str('') }) }),
        delete: op('Events', 'Xóa sự kiện (kèm RSVP)', { params: [idParam], errors: ['403', '404'] })
    },
    '/api/v1/rsvps': {
        get: op('Events', 'Danh sách người tham gia', { params: [q('event_id', 'Bắt buộc', true), q('status', 'ATTENDING, DECLINED, MAYBE')], errors: ['400', '403'] }),
        post: op('Events', 'Phản hồi tham dự (đã có thì cập nhật, trả 200)', { ok: '201', errors: ['400', '403', '404'], body: body({ event_id: str('1'), status: str('ATTENDING') }, ['event_id', 'status']) })
    },
    '/api/v1/rsvps/{id}': {
        delete: op('Events', 'Hủy phản hồi', { params: [idParam], errors: ['403', '404'] })
    },

    // ---------- Heritage (heritage-service) ----------
    '/api/v1/heritages': {
        get: op('Heritage', 'Danh sách di sản', { params: [q('family_id', 'Bắt buộc', true), q('heritage_type', 'HISTORICAL_DOC, STORY, OUTSTANDING_MEMBER, PHOTO'), q('q', 'Tiêu đề hoặc nội dung chứa'), sort('created_at')], errors: ['400', '403'] }),
        post: op('Heritage', 'Thêm di sản', { ok: '201', errors: ['400', '403'], body: body({ family_id: str('1'), heritage_type: str('STORY'), title: str('Câu chuyện dòng họ'), content: str(''), file_url: str('') }, ['family_id', 'heritage_type', 'title']) })
    },
    '/api/v1/heritages/{id}': {
        get: op('Heritage', 'Chi tiết di sản', { params: [idParam], errors: ['403', '404'] }),
        patch: op('Heritage', 'Sửa di sản', { params: [idParam], errors: ['400', '403', '404'], body: body({ heritage_type: str('STORY'), title: str(''), content: str(''), file_url: str('') }) }),
        delete: op('Heritage', 'Xóa di sản (kèm tệp)', { params: [idParam], errors: ['403', '404'] })
    },
    '/api/v1/heritages/upload': {
        post: {
            tags: ['Heritage'], summary: 'Tải tệp lên (JPG, PNG, WEBP, PDF; tối đa 10 MB)', security: bearer,
            requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } } } },
            responses: responses('201', ['400', '403', '413'])
        }
    },
    '/api/v1/files/{name}': {
        get: op('Heritage', 'Lấy tệp đã tải lên (không theo khuôn JSON)', { params: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }], errors: ['401', '404'] })
    },

    // ---------- AI (ai-service) ----------
    '/api/v1/ai/search': {
        get: op('AI', 'Tìm kiếm thành viên và di sản', { params: [q('q', 'Tối đa 200 ký tự', true), q('family_id', '', true), q('limit', 'Mặc định 10, tối đa 20', false, 'integer')], errors: ['400', '403', '429'] })
    },
    '/api/v1/ai/assistant': {
        post: op('AI', 'Trợ lý hỏi đáp tri thức dòng họ', { errors: ['400', '403', '429', '503'], body: body({ family_id: str('1'), question: str('Ai là ông tổ của dòng họ?'), history: { type: 'array', items: { type: 'object' } } }, ['family_id', 'question']) })
    },
    '/api/v1/ai/explain-relationship': {
        post: op('AI', 'Giải thích quan hệ giữa hai thành viên', { errors: ['400', '403', '404', '429', '503'], body: body({ from_member_id: str('1'), to_member_id: str('5') }, ['from_member_id', 'to_member_id']) })
    },
    '/api/v1/ai/summarize': {
        post: op('AI', 'Tóm tắt văn bản (tối đa 20.000 ký tự)', { errors: ['400', '429', '503'], body: body({ text: str('Nội dung cần tóm tắt') }, ['text']) })
    },
    '/api/v1/ai/recommendations': {
        get: op('AI', 'Gợi ý thành viên và tài liệu liên quan', { params: [q('member_id', '', true), q('limit', 'Mặc định 5, tối đa 10', false, 'integer')], errors: ['400', '403', '404', '429'] })
    },

    // ---------- Report (report-service) ----------
    '/api/v1/dashboard/stats': {
        get: op('Report', 'Thống kê tổng hợp', { params: [q('family_id', 'SYSTEM_ADMIN bỏ trống để lấy toàn hệ thống')], errors: ['400', '403'] })
    },
    '/api/v1/dashboard/activity': {
        get: op('Report', 'Hoạt động gần đây', { params: [q('family_id', 'Bỏ trống để lấy toàn hệ thống nếu là SYSTEM_ADMIN'), q('limit', 'Mặc định 20, tối đa 50', false, 'integer')], errors: ['400', '403'] })
    },
    '/api/v1/reports/family-summary': {
        get: op('Report', 'Báo cáo tổng hợp dòng họ (Quản trị dòng họ)', { params: [q('family_id', 'Bắt buộc', true)], errors: ['400', '403'] })
    },
    '/api/v1/audit-logs': {
        get: op('Report', 'Nhật ký hệ thống (Quản trị hệ thống)', {
            errors: ['401', '403'],
            params: [q('user_id', ''), q('action', 'CREATE, UPDATE, DELETE, REPORT, RESOLVE, LOGIN, LOGIN_FAILED, ROLE_CHANGE, VERIFY'), q('entity_type', 'USER, FAMILY, BRANCH, MEMBER, RELATIONSHIP, MARRIAGE, POST, COMMENT, COMMENT_REPORT, REACTION, EVENT, RSVP, HERITAGE'), q('entity_id', ''), q('from', ''), q('to', ''), sort('created_at')]
        })
    },
    '/api/v1/admin/backup': {
        get: {
            ...op('System', 'Tải bản sao lưu toàn bộ FamilyConnect', { errors: ['401', '403', '409', '413', '500'] }),
            responses: {
                ...responses('200', ['401', '403', '409', '413', '500']),
                '200': {
                    description: 'Tệp .fcbak gồm sáu database và các tệp tải lên',
                    content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } }
                }
            }
        }
    },
    '/api/v1/admin/restore': {
        post: {
            ...op('System', 'Khôi phục toàn bộ FamilyConnect', { errors: ['400', '401', '403', '409', '413', '415', '500'] }),
            requestBody: {
                required: true,
                content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } }
            }
        }
    }
};

const swaggerDocument = {
    openapi: '3.0.0',
    info: {
        title: 'FamilyConnect API',
        version: '1.0.0',
        description:
            'Tài liệu API toàn hệ thống FamilyConnect qua API Gateway (theo docs/api-contract.md).\n\n' +
            'Mọi phản hồi JSON theo khuôn `{ success, status_code, message, data }`. ' +
            'Bấm **Authorize**, dán JWT lấy từ `/api/v1/auth/login` (không cần gõ chữ Bearer). ' +
            'Các đường dẫn `/internal/*` chỉ dùng giữa các service, gateway chặn.\n\n' +
            'Nhật ký hệ thống được phát qua RabbitMQ: exchange `familyconnect.events`, routing key `audit.log`, ' +
            'queue `report.audit`; broker không nhận thì service gửi HTTP dự phòng tới `POST /internal/audit`.'
    },
    servers: [{ url: 'http://localhost:8080', description: 'API Gateway (Local / Docker)' }],
    tags: [
        { name: 'System', description: 'Gateway: health, metrics, backup and restore' },
        { name: 'Auth', description: 'auth-service (Người 1)' },
        { name: 'Users', description: 'auth-service (Người 1)' },
        { name: 'Genealogy', description: 'genealogy-service (Người 2)' },
        { name: 'Community', description: 'community-service (Người 3)' },
        { name: 'Events', description: 'event-service (Người 4)' },
        { name: 'Heritage', description: 'heritage-service (Người 4)' },
        { name: 'AI', description: 'ai-service (Người 5)' },
        { name: 'Report', description: 'report-service (Người 5)' }
    ],
    components: {
        securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } }
    },
    paths
};

module.exports = swaggerDocument;
