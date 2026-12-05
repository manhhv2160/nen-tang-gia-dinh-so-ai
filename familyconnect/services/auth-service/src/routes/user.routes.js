const express = require('express');
const router = express.Router();
const UserController = require('../controllers/UserController');
const { requireRole, selfOrAdmin } = require('../middleware/requireRole');

router.get('/stats', UserController.getStats);
router.get('/', requireRole('SYSTEM_ADMIN'), UserController.getAllUsers);
router.get('/:id', selfOrAdmin, UserController.getUserById);
router.put('/:id', selfOrAdmin, UserController.updateProfile);
router.put('/:id/role', requireRole('SYSTEM_ADMIN'), UserController.updateUserRole);
router.delete('/:id', requireRole('SYSTEM_ADMIN'), UserController.deleteUser);
router.put('/:id/verify', requireRole('SYSTEM_ADMIN', 'FAMILY_ADMIN'), UserController.verifyFamilyMember);

module.exports = router;