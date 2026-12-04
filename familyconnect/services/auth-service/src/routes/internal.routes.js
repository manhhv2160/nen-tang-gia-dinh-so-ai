const express = require('express');
const router = express.Router();
const InternalController = require('../controllers/InternalController');
const UserController = require('../controllers/UserController');

router.get('/users/:id', InternalController.getUser);
router.patch('/users/:id/role', InternalController.promoteToFamilyMember);
router.get('/stats', UserController.getStats);

module.exports = router;
