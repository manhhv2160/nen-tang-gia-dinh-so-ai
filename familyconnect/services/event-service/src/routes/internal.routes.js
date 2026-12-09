import { Router } from 'express';
import { db } from '../config/database.js';
import { id, pagination, send } from '../utils.js';
const router=Router();

router.get('/activity', async (req, res) => {
    const familyId = req.query.family_id ? id(req.query.family_id, 'family_id') : null;
    const [limit] = pagination({ limit: req.query.limit, offset: '0' });
    const familyFilter = familyId ? 'WHERE e.family_id = $1' : '';
    const values = familyId ? [familyId, limit] : [limit];
    const limitParameter = familyId ? 2 : 1;
    const { rows } = await db.query(
        `SELECT *
         FROM (
             SELECT 'EVENT_CREATED'::text AS activity_type,
                    e.user_id,
                    e.event_id AS entity_id,
                    e.family_id,
                    e.created_at
             FROM event e
             ${familyFilter}
             UNION ALL
             SELECT 'RSVP_UPDATED'::text,
                    r.user_id,
                    r.rsvp_id,
                    e.family_id,
                    r.updated_at
             FROM rsvp r
             JOIN event e USING (event_id)
             ${familyFilter}
         ) activity
         ORDER BY created_at DESC, entity_id DESC
         LIMIT $${limitParameter}`,
        values
    );
    return send(res, rows);
});

router.get('/events/upcoming', async (req, res) => {
    const familyId = id(req.query.family_id, 'family_id');
    const [limit] = pagination({ limit: req.query.limit, offset: '0' });
    const { rows } = await db.query(
        `SELECT e.event_id,
                e.family_id,
                e.user_id,
                e.title,
                e.description,
                e.location,
                e.start_time,
                e.end_time,
                e.created_at,
                e.updated_at,
                jsonb_build_object(
                    'ATTENDING', count(r.rsvp_id) FILTER (WHERE r.status = 'ATTENDING'),
                    'DECLINED', count(r.rsvp_id) FILTER (WHERE r.status = 'DECLINED'),
                    'MAYBE', count(r.rsvp_id) FILTER (WHERE r.status = 'MAYBE')
                ) AS rsvp_counts
         FROM event e
         LEFT JOIN rsvp r USING (event_id)
         WHERE e.family_id = $1 AND e.start_time >= NOW()
         GROUP BY e.event_id
         ORDER BY e.start_time, e.event_id
         LIMIT $2`,
        [familyId, limit]
    );
    return send(res, rows);
});

router.get('/stats',async(req,res)=>{const args=req.query.family_id?[id(req.query.family_id,'family_id')]:[];const where=args.length?' WHERE e.family_id=$1':'';const {rows}=await db.query('SELECT count(*)::int events_count,count(*) FILTER(WHERE start_time>=NOW())::int upcoming_events_count FROM event e'+where,args);const r=await db.query('SELECT status,count(*)::int count FROM rsvp JOIN event e USING(event_id)'+where+' GROUP BY status',args);send(res,{...rows[0],rsvps_by_status:{ATTENDING:0,DECLINED:0,MAYBE:0,...Object.fromEntries(r.rows.map(x=>[x.status,x.count]))}});});
export default router;
