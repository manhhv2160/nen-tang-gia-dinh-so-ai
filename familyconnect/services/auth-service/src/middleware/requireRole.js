const requireRole = (...roles) => (req, res, next) => {
    const role = req.headers['x-user-role'];
    if (!role || !roles.includes(role)) {
        return res.status(403).json({
            success: false,
            status_code: 403,
            message: 'Không đủ quyền thực hiện thao tác này',
            data: null
        });
    }
    next();
};

const selfOrAdmin = (req, res, next) => {
    const userId = req.headers['x-user-id'];
    const role = req.headers['x-user-role'];
    if (role === 'SYSTEM_ADMIN' || String(userId) === String(req.params.id)) {
        return next();
    }
    return res.status(403).json({
        success: false,
        status_code: 403,
        message: 'Chỉ chính chủ hoặc SYSTEM_ADMIN mới được phép truy cập',
        data: null
    });
};

module.exports = { requireRole, selfOrAdmin };