const express = require('express');
const router = express.Router();
const UserController = require('../controllers/UserController');
const { requireRole, selfOrAdmin } = require('../middleware/requireRole');

// Chỉ SYSTEM_ADMIN được xem danh sách người dùng
router.get('/', requireRole('SYSTEM_ADMIN'), UserController.getAllUsers);

// Chính chủ hoặc SYSTEM_ADMIN mới được xem chi tiết profile
router.get('/:id', selfOrAdmin, UserController.getUserById);

// Chỉ SYSTEM_ADMIN mới được đổi role và xóa user
router.put('/:id/role', requireRole('SYSTEM_ADMIN'), UserController.updateUserRole);
router.delete('/:id', requireRole('SYSTEM_ADMIN'), UserController.deleteUser);

// SYSTEM_ADMIN hoặc FAMILY_ADMIN mới được duyệt thành viên (FMLCN-44)
router.put('/:id/verify', requireRole('SYSTEM_ADMIN', 'FAMILY_ADMIN'), UserController.verifyFamilyMember);

module.exports = router;