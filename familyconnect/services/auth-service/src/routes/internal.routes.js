// Khai báo route nội bộ /internal/... (gateway không công khai)
const express = require('express');
const router = express.Router();
const UserController = require('../controllers/UserController');
const InternalController = require('../controllers/InternalController');

// Route nội bộ lấy thông tin user & nâng quyền thành viên gia đình
router.get('/users/:id', InternalController.getUser);
router.patch('/users/:id/role', InternalController.promoteToFamilyMember);
router.get('/stats', UserController.getStats);

// Route nội bộ lấy thống kê cho report-service (Task FMLCN-34)
router.get('/stats', UserController.getStats);

module.exports = router;