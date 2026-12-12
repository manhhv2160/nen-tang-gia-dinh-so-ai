// Controller: báo cáo tổng hợp + endpoint batch/ETL nền.
// NiFi/worker gọi endpoint internal; 
import { ApiResponse } from '../../../../shared/src/ApiResponse.js';
import { AppError } from '../../../../shared/src/AppError.js';
import { getUserContext } from '../../../../shared/src/userContext.js';
import { ServiceClients } from '../clients/ServiceClients.js';
import { resolveFamily } from '../services/familyAccess.js';
import { StatsAggregator } from '../services/StatsAggregator.js';
import { ReportBatchService } from '../services/ReportService.js';

function requireFamilyAdmin(req) {
  const { userId, role } = getUserContext(req);
  if (!userId) throw AppError.unauthenticated();
  if (role !== 'FAMILY_ADMIN' && role !== 'SYSTEM_ADMIN') throw AppError.forbidden();
  return { id: userId, role };
}

function normalizeJob(job) {
  return {
    job_id: job.job_id,
    family_id: String(job.family_id),
    requested_by: String(job.requested_by),
    format: job.format,
    status: job.status,
    file_name: job.file_name,
    error_message: job.error_message,
    created_at: job.created_at,
    updated_at: job.updated_at,
    completed_at: job.completed_at,
    has_payload: job.payload != null,
  };
}

export const ReportController = {
  // GET /reports/family-summary?family_id=
  async familySummary(req, res) {
    const familyId = await resolveFamily(req);
    if (!familyId) throw AppError.validation({ family_id: 'required' });

    const [stats, upcoming] = await Promise.all([
      StatsAggregator.stats({ familyId, user: { ...req.user, role: 'FAMILY_ADMIN' } }),
      ServiceClients.upcomingEvents(familyId, 10, req.user).then((v) => ({ ok: true, v }), () => ({ ok: false })),
    ]);
    const unavailable = [...stats.unavailable_services];
    if (!upcoming.ok) unavailable.push('event');

    ApiResponse.ok(res, {
      family_id: familyId,
      generated_at: stats.generated_at,
      partial: stats.partial || !upcoming.ok,
      unavailable_services: [...new Set(unavailable)],
      genealogy: stats.genealogy,
      community: stats.community,
      events: stats.events,
      heritage: stats.heritage,
      upcoming_events: upcoming.ok ? upcoming.v : null,
      members_by_generation: stats.genealogy?.members_by_generation ?? null,
    });
  },

  // ===== Async export jobs (API người dùng) - chỉ tạo/đọc job, KHÔNG xử lý đồng bộ =====
  async createExportJob(req, res) {
    const user = requireFamilyAdmin(req);
    req.user = user;
    const familyId = await resolveFamily(req);
    const job = await ReportBatchService.createExportJob({
      familyId,
      requestedBy: user.id,
      format: req.body?.format || 'JSON',
    });
    ApiResponse.created(res, {
      ...normalizeJob(job),
      message: 'Export job queued. Background ETL/worker (NiFi) will process it.',
    });
  },

  async getExportJob(req, res) {
    const user = requireFamilyAdmin(req);
    req.user = user;
    const familyId = await resolveFamily(req);
    const job = await ReportBatchService.getExportJob({ jobId: req.params.id, familyId });
    ApiResponse.ok(res, normalizeJob(job));
  },

  async listExportJobs(req, res) {
    const user = requireFamilyAdmin(req);
    req.user = user;
    const familyId = await resolveFamily(req);
    const jobs = await ReportBatchService.listExportJobs({
      familyId,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    ApiResponse.ok(res, jobs.map(normalizeJob));
  },

  // ===== Internal endpoints cho NiFi/worker nền =====
  async createSnapshot(req, res) {
    const snapshot = await ReportBatchService.saveSnapshot(req.body || {});
    ApiResponse.created(res, {
      snapshot_id: snapshot.snapshot_id,
      family_id: snapshot.family_id == null ? null : String(snapshot.family_id),
      snapshot_type: snapshot.snapshot_type,
      generated_at: snapshot.generated_at,
      source: snapshot.source,
    });
  },

  async generateSnapshot(req, res) {
    const user = { id: req.get('X-User-Id') || '0', role: req.get('X-User-Role') || 'SYSTEM_ADMIN' };
    const snapshot = await ReportBatchService.generateAndSaveSnapshot({
      familyId: req.body?.family_id ?? req.query?.family_id,
      snapshotType: req.body?.snapshot_type || 'FAMILY_SUMMARY',
      source: req.body?.source || 'NIFI',
      user,
    });
    ApiResponse.created(res, {
      snapshot_id: snapshot.snapshot_id,
      family_id: snapshot.family_id == null ? null : String(snapshot.family_id),
      snapshot_type: snapshot.snapshot_type,
      generated_at: snapshot.generated_at,
      source: snapshot.source,
    });
  },

  async latestSnapshot(req, res) {
    const snapshot = await ReportBatchService.getLatestSnapshot({
      familyId: req.query.family_id,
      snapshotType: req.query.snapshot_type,
    });
    if (!snapshot) throw AppError.notFound('Report snapshot not found');
    ApiResponse.ok(res, {
      ...snapshot,
      family_id: snapshot.family_id == null ? null : String(snapshot.family_id),
    });
  },

  async listPendingExportJobs(req, res) {
    const jobs = await ReportBatchService.listPendingExportJobs({ limit: req.query.limit });
    ApiResponse.ok(res, jobs.map(normalizeJob));
  },

  async runExportJob(req, res) {
    const user = { id: req.get('X-User-Id') || '0', role: req.get('X-User-Role') || 'SYSTEM_ADMIN' };
    const job = await ReportBatchService.runExportJob(req.params.id, user);
    ApiResponse.ok(res, normalizeJob(job));
  },
};
