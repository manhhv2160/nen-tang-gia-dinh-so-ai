// Service: nghiệp vụ báo cáo/batch ETL (snapshot + export job).
// Không đưa NiFi vào đường xử lý request nghiệp vụ đồng bộ.
import { AppError } from '../../../../shared/src/AppError.js';
import { pool } from '../config/database.js';
import { StatsAggregator } from './StatsAggregator.js';
import { ServiceClients } from '../clients/ServiceClients.js';

const ID = /^\d{1,18}$/;
const SNAPSHOT_TYPES = new Set(['FAMILY_SUMMARY', 'DASHBOARD_STATS']);
const FORMATS = new Set(['CSV', 'JSON']);

function parseId(value, field) {
  if (value === undefined || value === null || value === '') return null;
  const s = String(value).trim();
  if (!ID.test(s)) throw AppError.validation({ [field]: 'must be a positive integer' });
  return s;
}

function parseSnapshotType(value) {
  const type = String(value || '').trim().toUpperCase();
  if (!SNAPSHOT_TYPES.has(type)) {
    throw AppError.validation({ snapshot_type: 'must be FAMILY_SUMMARY or DASHBOARD_STATS' });
  }
  return type;
}

export const ReportBatchService = {
  async ensureBatchTables() {
    // An toàn cho DB đã init trước khi có bảng batch (không reset dữ liệu).
    await pool.query(`
      CREATE TABLE IF NOT EXISTS report_snapshot (
        snapshot_id BIGSERIAL PRIMARY KEY,
        family_id BIGINT,
        snapshot_type VARCHAR(50) NOT NULL,
        payload JSONB NOT NULL,
        generated_at TIMESTAMP NOT NULL DEFAULT now(),
        source VARCHAR(50) NOT NULL DEFAULT 'ETL'
      );
      CREATE INDEX IF NOT EXISTS idx_report_snapshot_family_type_time
        ON report_snapshot (family_id, snapshot_type, generated_at DESC);

      CREATE TABLE IF NOT EXISTS report_export_job (
        job_id BIGSERIAL PRIMARY KEY,
        family_id BIGINT NOT NULL,
        requested_by BIGINT NOT NULL,
        format VARCHAR(10) NOT NULL DEFAULT 'CSV',
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
        file_name VARCHAR(255),
        payload JSONB,
        error_message TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        completed_at TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_report_export_job_family_status
        ON report_export_job (family_id, status, created_at DESC);
    `);
  },

  async createExportJob({ familyId, requestedBy, format = 'JSON' }) {
    const fid = parseId(familyId, 'family_id');
    if (!fid) throw AppError.validation({ family_id: 'required' });
    const uid = parseId(requestedBy, 'requested_by');
    const fmt = String(format || 'JSON').trim().toUpperCase();
    if (!FORMATS.has(fmt)) throw AppError.validation({ format: 'must be CSV or JSON' });

    const { rows } = await pool.query(
      `INSERT INTO report_export_job (family_id, requested_by, format, status)
       VALUES ($1, $2, $3, 'PENDING')
       RETURNING *`,
      [fid, uid, fmt],
    );
    return rows[0];
  },

  async getExportJob({ jobId, familyId }) {
    const id = parseId(jobId, 'job_id');
    const fid = parseId(familyId, 'family_id');
    const { rows } = await pool.query('SELECT * FROM report_export_job WHERE job_id = $1', [id]);
    const job = rows[0];
    if (!job || (fid && String(job.family_id) !== fid)) throw AppError.notFound('Export job not found');
    return job;
  },

  async listExportJobs({ familyId, limit = 20, offset = 0 }) {
    const fid = parseId(familyId, 'family_id');
    if (!fid) throw AppError.validation({ family_id: 'required' });
    const lim = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const off = Math.max(Number(offset) || 0, 0);
    const { rows } = await pool.query(
      `SELECT * FROM report_export_job
       WHERE family_id = $1
       ORDER BY created_at DESC, job_id DESC
       LIMIT $2 OFFSET $3`,
      [fid, lim, off],
    );
    return rows;
  },

  async listPendingExportJobs({ limit = 10 } = {}) {
    const lim = Math.min(Math.max(Number(limit) || 10, 1), 100);
    const { rows } = await pool.query(
      `SELECT * FROM report_export_job
       WHERE status = 'PENDING'
       ORDER BY created_at ASC, job_id ASC
       LIMIT $1`,
      [lim],
    );
    return rows;
  },

  async runExportJob(jobId, user) {
    const id = parseId(jobId, 'job_id');
    const { rows: runRows } = await pool.query(
      `UPDATE report_export_job
       SET status = 'RUNNING', updated_at = now(), error_message = NULL
       WHERE job_id = $1 AND status IN ('PENDING','FAILED')
       RETURNING *`,
      [id],
    );
    const running = runRows[0];
    if (!running) {
      const { rows } = await pool.query('SELECT * FROM report_export_job WHERE job_id = $1', [id]);
      if (!rows[0]) throw AppError.notFound('Export job not found');
      return rows[0];
    }

    try {
      const report = await this.buildFamilySummaryPayload(running.family_id, user);
      const fileName = `family-summary-${running.family_id}-${Date.now()}.${String(running.format).toLowerCase()}`;
      const { rows } = await pool.query(
        `UPDATE report_export_job
         SET status = 'DONE', payload = $2::jsonb, file_name = $3,
             updated_at = now(), completed_at = now(), error_message = NULL
         WHERE job_id = $1
         RETURNING *`,
        [id, JSON.stringify(report), fileName],
      );
      return rows[0];
    } catch (err) {
      await pool.query(
        `UPDATE report_export_job
         SET status = 'FAILED', error_message = $2, updated_at = now(), completed_at = now()
         WHERE job_id = $1`,
        [id, String(err.message || 'Export failed').slice(0, 2000)],
      );
      throw err;
    }
  },

  async buildFamilySummaryPayload(familyId, user) {
    const [stats, upcoming] = await Promise.all([
      StatsAggregator.stats({ familyId: String(familyId), user: { ...user, role: 'FAMILY_ADMIN' } }),
      ServiceClients.upcomingEvents(String(familyId), 10, user).then((v) => ({ ok: true, v }), () => ({ ok: false })),
    ]);
    const unavailable = [...stats.unavailable_services];
    if (!upcoming.ok) unavailable.push('event');

    return {
      family_id: String(familyId),
      generated_at: stats.generated_at,
      partial: stats.partial || !upcoming.ok,
      unavailable_services: [...new Set(unavailable)],
      genealogy: stats.genealogy,
      community: stats.community,
      events: stats.events,
      heritage: stats.heritage,
      upcoming_events: upcoming.ok ? upcoming.v : null,
      members_by_generation: stats.genealogy?.members_by_generation ?? null,
    };
  },

  async saveSnapshot({ familyId = null, snapshotType, payload, source = 'ETL', generatedAt = new Date() }) {
    const type = parseSnapshotType(snapshotType);
    const fid = familyId == null || familyId === '' ? null : parseId(familyId, 'family_id');
    if (payload == null || typeof payload !== 'object') {
      throw AppError.validation({ payload: 'must be an object' });
    }
    const { rows } = await pool.query(
      `INSERT INTO report_snapshot (family_id, snapshot_type, payload, generated_at, source)
       VALUES ($1, $2, $3::jsonb, $4, $5)
       RETURNING *`,
      [fid, type, JSON.stringify(payload), generatedAt, String(source || 'ETL').slice(0, 50)],
    );
    return rows[0];
  },

  async getLatestSnapshot({ familyId = null, snapshotType }) {
    const type = parseSnapshotType(snapshotType);
    const fid = familyId == null || familyId === '' ? null : parseId(familyId, 'family_id');
    const params = [type];
    let where = 'WHERE snapshot_type = $1';
    if (fid === null) where += ' AND family_id IS NULL';
    else {
      params.push(fid);
      where += ` AND family_id = $${params.length}`;
    }
    const { rows } = await pool.query(
      `SELECT * FROM report_snapshot ${where}
       ORDER BY generated_at DESC, snapshot_id DESC
       LIMIT 1`,
      params,
    );
    return rows[0] ?? null;
  },

  async generateAndSaveSnapshot({ familyId = null, snapshotType = 'FAMILY_SUMMARY', source = 'NIFI', user = { id: '0', role: 'SYSTEM_ADMIN' } }) {
    const type = parseSnapshotType(snapshotType);
    const fid = familyId == null || familyId === '' ? null : parseId(familyId, 'family_id');
    let payload;
    if (type === 'DASHBOARD_STATS') {
      payload = await StatsAggregator.stats({ familyId: fid, user: { ...user, role: 'SYSTEM_ADMIN' } });
    } else {
      if (!fid) throw AppError.validation({ family_id: 'required for FAMILY_SUMMARY snapshot' });
      payload = await this.buildFamilySummaryPayload(fid, user);
    }
    return this.saveSnapshot({ familyId: fid, snapshotType: type, payload, source, generatedAt: new Date() });
  },

  async runPendingExportJobsOnce({ limit = 5 } = {}) {
    const pending = await this.listPendingExportJobs({ limit });
    const results = [];
    for (const job of pending) {
      try {
        const done = await this.runExportJob(job.job_id, { id: job.requested_by, role: 'SYSTEM_ADMIN' });
        results.push({ job_id: done.job_id, status: done.status });
      } catch (err) {
        results.push({ job_id: job.job_id, status: 'FAILED', error: err.message });
      }
    }
    return { processed: results.length, results };
  },
};
