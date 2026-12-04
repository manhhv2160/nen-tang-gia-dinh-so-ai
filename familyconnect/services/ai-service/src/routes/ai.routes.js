// Khai báo route ai và phân quyền (thành viên đã đăng nhập)
import { Router } from 'express';
import { AppError } from '../../../../shared/src/AppError.js';
import { getUserContext } from '../../../../shared/src/userContext.js';
import { SearchController } from '../controllers/SearchController.js';
import { AssistantController } from '../controllers/AssistantController.js';
import { RelationshipExplainController } from '../controllers/RelationshipExplainController.js';
import { SummarizationController } from '../controllers/SummarizationController.js';
import { RecommendationController } from '../controllers/RecommendationController.js';

function requireMember(req, res, next) {
  const { userId, role } = getUserContext(req);
  if (!userId) throw AppError.unauthenticated();
  if (role === 'GUEST') throw AppError.forbidden();
  req.user = { id: userId, role };
  next();
}

const router = Router();
router.use(requireMember);

router.get('/search', SearchController.search);
router.post('/assistant', AssistantController.ask);
router.post('/explain-relationship', RelationshipExplainController.explain);
router.post('/summarize', SummarizationController.summarize);
router.get('/recommendations', RecommendationController.list);

export default router;
