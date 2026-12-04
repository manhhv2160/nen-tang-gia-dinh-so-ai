// Controller: nhận request, gọi service, trả ApiResponse
const UserService = require('../services/UserService');

const sendAuditLog = (req, action, entityId) => {
    const reportUrl = process.env.REPORT_URL || 'http://report-service:3007';
    void fetch(`${reportUrl}/internal/audit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            user_id: req.headers['x-user-id'] || null,
            action,
            entity_type: 'USER',
            entity_id: String(entityId),
            family_id: null
        }),
        signal: AbortSignal.timeout(3000)
    }).then(async (response) => {
        if (!response.ok) throw new Error(`report-service trả HTTP ${response.status}`);
        await response.arrayBuffer();
    }).catch((error) => {
        console.error('[auth-service] Không gửi được nhật ký:', error.message);
    });
};

const UserController = {
    getAllUsers: async (req, res) => {
        try {
            const limit = Number(req.query.limit ?? 50);
            const offset = Number(req.query.offset ?? 0);
            const sort = String(req.query.sort ?? '-created_at');
            if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
                return res.status(400).json({
                    success: false,
                    status_code: 400,
                    message: 'Validation failed',
                    data: { code: 'VALIDATION_ERROR', fields: { limit: 'must be an integer from 1 to 100' } }
                });
            }
            if (!Number.isInteger(offset) || offset < 0) {
                return res.status(400).json({
                    success: false,
                    status_code: 400,
                    message: 'Validation failed',
                    data: { code: 'VALIDATION_ERROR', fields: { offset: 'must be a non-negative integer' } }
                });
            }
            if (!['created_at', '-created_at', 'full_name', '-full_name'].includes(sort)) {
                return res.status(400).json({
                    success: false,
                    status_code: 400,
                    message: 'Validation failed',
                    data: { code: 'VALIDATION_ERROR', fields: { sort: 'unsupported sort field' } }
                });
            }
            const { users, total } = await UserService.getAllUsers({
                q: req.query.q ? String(req.query.q).trim() : null,
                role: req.query.role ? String(req.query.role) : null,
                limit,
                offset,
                sort
            });
            res.set('X-Total-Count', String(total));
            res.status(200).json({ success: true, status_code: 200, message: 'OK', data: users });
        } catch (error) {
            res.status(500).json({ success: false, status_code: 500, message: error.message, data: null });
        }
    },

    getUserById: async (req, res) => {
        try {
            const user = await UserService.getUserById(req.params.id);
            if (!user) {
                return res.status(404).json({ success: false, status_code: 404, message: 'Không tìm thấy người dùng', data: null });
            }
            res.status(200).json({ success: true, status_code: 200, message: 'Thành công', data: user });
        } catch (error) {
            res.status(500).json({ success: false, status_code: 500, message: error.message, data: null });
        }
    },

    updateUserRole: async (req, res) => {
        try {
            const { role } = req.body;
            if (!role) throw new Error('Vui lòng cung cấp vai trò mới');
            
            const updatedUser = await UserService.updateUserRole(req.params.id, role);
            
            // BẮN LOG NGẦM (Không có await)
            sendAuditLog(req, 'ROLE_CHANGE', req.params.id);

            res.status(200).json({ success: true, status_code: 200, message: 'Cập nhật vai trò thành công', data: updatedUser });
        } catch (error) {
            res.status(400).json({ success: false, status_code: 400, message: error.message, data: null });
        }
    },

    deleteUser: async (req, res) => {
        try {
            await UserService.deleteUser(req.params.id);
            
            // BẮN LOG NGẦM (Không có await)
            sendAuditLog(req, 'DELETE', req.params.id);

            res.status(200).json({ success: true, status_code: 200, message: 'Xóa người dùng thành công', data: null });
        } catch (error) {
            res.status(500).json({ success: false, status_code: 500, message: error.message, data: null });
        }
    },

    getStats: async (req, res) => {
        try {
            const stats = await UserService.getStats();
            res.status(200).json({ success: true, status_code: 200, message: 'OK', data: stats });
        } catch (error) {
            res.status(500).json({ success: false, status_code: 500, message: error.message, data: null });
        }
    },

    verifyFamilyMember: async (req, res) => {
        try {
            const verifiedUser = await UserService.verifyUser(req.params.id, 'FAMILY_MEMBER', true);
            if (!verifiedUser) {
                return res.status(404).json({
                    success: false,
                    status_code: 404,
                    message: 'Không tìm thấy người dùng',
                    data: null
                });
            }
            sendAuditLog(req, 'VERIFY', req.params.id);
            res.status(200).json({
                success: true,
                status_code: 200,
                message: 'Duyệt tài khoản thành FAMILY_MEMBER thành công',
                data: verifiedUser
            });
        } catch (error) {
            res.status(400).json({ success: false, status_code: 400, message: error.message, data: null });
        }
    }
};

module.exports = UserController;