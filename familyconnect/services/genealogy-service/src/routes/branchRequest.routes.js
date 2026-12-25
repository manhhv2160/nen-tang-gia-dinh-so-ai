import { Router } from 'express';
import { ApiResponse } from '../../../../shared/src/ApiResponse.js';
import { Roles } from '../../../../shared/src/enums.js';
import { requireRole } from '../middleware/requireRole.js';
import * as service from '../services/BranchRequestService.js';
import { unauthorized } from '../utils/errors.js';

const router = Router();
router.use((req, res, next) => req.user?.userId ? next() : next(unauthorized()));
router.get('/catalog', async (req, res) => ApiResponse.ok(res, await service.catalog(req.user)));
router.get('/mine', async (req, res) => ApiResponse.ok(res, await service.mine(req.user)));
router.post('/', async (req, res) => ApiResponse.created(res, await service.submit(req.user, req.body)));
router.get('/', requireRole(Roles.FAMILY_ADMIN), async (req, res) => ApiResponse.ok(res, await service.list(req.user, req.query.family_id)));
router.get('/:id/candidates', requireRole(Roles.FAMILY_ADMIN), async (req, res) => ApiResponse.ok(res, await service.candidates(req.user, req.params.id)));
router.post('/:id/review', requireRole(Roles.FAMILY_ADMIN), async (req, res) => ApiResponse.ok(res, await service.review(req.user, req.params.id, req.body)));
router.post('/:id/sync-role', requireRole(Roles.FAMILY_ADMIN), async (req, res) => ApiResponse.ok(res, await service.retrySync(req.user, req.params.id)));
export default router;
