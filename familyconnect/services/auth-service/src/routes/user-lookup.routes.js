const express = require('express');
const UserController = require('../controllers/UserController');
const { requireRole } = require('../middleware/requireRole');

const router = express.Router();

router.get('/', requireRole('SYSTEM_ADMIN'), UserController.lookupNames);

module.exports = router;
