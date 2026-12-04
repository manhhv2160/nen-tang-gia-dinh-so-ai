import { AppError } from '../../../../shared/src/AppError.js';
import { getUserContext } from '../../../../shared/src/userContext.js';

export function requireMember(req, res, next) {
  const { userId, role } = getUserContext(req);
  if (!userId) return next(AppError.unauthenticated());
  if (role === 'GUEST') return next(AppError.forbidden());

  req.user = { id: userId, role };
  return next();
}
