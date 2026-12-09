const UserService = require('../services/UserService');

const sendAuditLog = (action, details) => {
    const auditUrl = 'http://localhost:8080/internal/audit';
    fetch(auditUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...details, timestamp: new Date() })
    }).catch(() => {});
};

const UserController = {
    lookupNames: async (req, res) => {
        const rawIds = typeof req.query.ids === 'string'
            ? req.query.ids.split(',').map((id) => id.trim()).filter(Boolean)
            : [];
        const userIds = [...new Set(rawIds)];
        if (
            userIds.length === 0 ||
            userIds.length > 50 ||
            userIds.some((id) => !/^\d+$/.test(id))
        ) {
            return res.status(400).json({
                success: false,
                status_code: 400,
                message: 'ids phải chứa từ 1 đến 50 số nguyên dương, phân cách bằng dấu phẩy',
                data: null
            });
        }

        try {
            const users = await UserService.getUserNamesByIds(userIds);
            return res.status(200).json({
                success: true,
                status_code: 200,
                message: 'OK',
                data: users
            });
        } catch (error) {
            console.error('[User lookup error]', error);
            return res.status(500).json({
                success: false,
                status_code: 500,
                message: 'Không thể tra cứu người dùng',
                data: null
            });
        }
    },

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

    updateProfile: async (req, res) => {
        try {
            const updatedUser = await UserService.updateProfile(req.params.id, req.body);
            sendAuditLog('UPDATE_PROFILE', { userId: req.params.id });
            res.status(200).json({ success: true, status_code: 200, message: 'Cập nhật hồ sơ cá nhân thành công', data: updatedUser });
        } catch (error) {
            res.status(400).json({ success: false, status_code: 400, message: error.message, data: null });
        }
    },

    updateUserRole: async (req, res) => {
        try {
            const { role } = req.body;
            if (!role) throw new Error('Vui lòng cung cấp vai trò mới');
            const updatedUser = await UserService.updateUserRole(req.params.id, role);
            sendAuditLog('UPDATE_ROLE', { userId: req.params.id, newRole: role });
            res.status(200).json({ success: true, status_code: 200, message: 'Cập nhật vai trò thành công', data: updatedUser });
        } catch (error) {
            res.status(400).json({ success: false, status_code: 400, message: error.message, data: null });
        }
    },

    deleteUser: async (req, res) => {
        try {
            await UserService.deleteUser(req.params.id);
            sendAuditLog('DELETE_USER', { userId: req.params.id });
            res.status(200).json({ success: true, status_code: 200, message: 'Xóa người dùng thành công', data: null });
        } catch (error) {
            res.status(500).json({ success: false, status_code: 500, message: error.message, data: null });
        }
    },

    getStats: async (req, res) => {
        try {
            const stats = await UserService.getStats();
            res.status(200).json({ success: true, status_code: 200, message: 'Lấy thống kê thành công', data: stats });
        } catch (error) {
            res.status(500).json({ success: false, status_code: 500, message: error.message, data: null });
        }
    },

    verifyFamilyMember: async (req, res) => {
        try {
            const { id } = req.params;
            const verifiedUser = await UserService.verifyUser(id, 'FAMILY_MEMBER');
            sendAuditLog('VERIFY_FAMILY_MEMBER', { userId: id, newRole: 'FAMILY_MEMBER' });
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