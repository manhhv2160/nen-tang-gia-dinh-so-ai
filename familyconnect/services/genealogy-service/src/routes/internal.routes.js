import { Router } from 'express';
import * as InternalController from '../controllers/InternalController.js';

const router = Router();

router.get('/memberships', InternalController.memberships);
router.get('/members/search', InternalController.searchMembers);
router.get('/members/by-family', InternalController.listFamilyMembers);
router.get('/members/:id', InternalController.getMember);
router.get('/relation-query', InternalController.relationQuery);
router.get('/stats', InternalController.stats);

export default router;
