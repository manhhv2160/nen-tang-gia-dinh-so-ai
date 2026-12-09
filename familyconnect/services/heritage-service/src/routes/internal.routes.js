import { Router } from 'express';
import { db } from '../config/database.js';
import { id, pagination, send } from '../utils.js';
const router=Router();

router.get('/activity', async (req, res) => {
    const familyId = req.query.family_id ? id(req.query.family_id, 'family_id') : null;
    const [limit] = pagination({ limit: req.query.limit, offset: '0' });
    const where = familyId ? 'WHERE family_id = $1' : '';
    const values = familyId ? [familyId, limit] : [limit];
    const limitParameter = familyId ? 2 : 1;
    const { rows } = await db.query(
        `SELECT 'HERITAGE_ADDED'::text AS activity_type,
                user_id,
                heritage_id AS entity_id,
                family_id,
                created_at
         FROM heritage
         ${where}
         ORDER BY created_at DESC, heritage_id DESC
         LIMIT $${limitParameter}`,
        values
    );
    return send(res, rows);
});

router.get('/stats',async(req,res)=>{const args=req.query.family_id?[id(req.query.family_id,'family_id')]:[];const {rows}=await db.query('SELECT heritage_type,count(*)::int count FROM heritage'+(args.length?' WHERE family_id=$1':'')+' GROUP BY heritage_type',args);send(res,{heritage_count:rows.reduce((n,r)=>n+r.count,0),heritage_by_type:{HISTORICAL_DOC:0,STORY:0,OUTSTANDING_MEMBER:0,PHOTO:0,...Object.fromEntries(rows.map(x=>[x.heritage_type,x.count]))}});});
export default router;
