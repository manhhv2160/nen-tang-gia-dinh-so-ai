-- Schema của report-service (database report_db). Bảng: audit_log.
-- Khi viết: bắt đầu bằng \connect report_db report_svc ; ID dùng BIGINT, không có khóa ngoại sang bảng của service khác.
\connect report_db report_svc

CREATE TABLE IF NOT EXISTS audit_log (
    audit_id    BIGSERIAL PRIMARY KEY,
    user_id     BIGINT,                          
    action      VARCHAR(100) NOT NULL,          
    entity_type VARCHAR(50)  NOT NULL,         
    entity_id   BIGINT,
    family_id   BIGINT,
    created_at  TIMESTAMP    NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_user       ON audit_log (user_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_entity     ON audit_log (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_action     ON audit_log (action);
CREATE TABLE IF NOT EXISTS report_snapshot (
    snapshot_id    BIGSERIAL PRIMARY KEY,
    family_id      BIGINT,                         
    snapshot_type  VARCHAR(50) NOT NULL,            
    payload        JSONB       NOT NULL,
    generated_at   TIMESTAMP   NOT NULL DEFAULT now(),
    source         VARCHAR(50)  NOT NULL DEFAULT 'ETL' 
);

CREATE INDEX IF NOT EXISTS idx_report_snapshot_family_type_time
    ON report_snapshot (family_id, snapshot_type, generated_at DESC);
CREATE TABLE IF NOT EXISTS report_export_job (
    job_id       BIGSERIAL PRIMARY KEY,
    family_id    BIGINT NOT NULL,
    requested_by BIGINT NOT NULL,
    format       VARCHAR(20) NOT NULL DEFAULT 'CSV',
    status       VARCHAR(20) NOT NULL DEFAULT 'PENDING', 
    payload      JSONB,
    file_name    VARCHAR(255),
    error_message TEXT,
    created_at   TIMESTAMP NOT NULL DEFAULT now(),
    updated_at   TIMESTAMP NOT NULL DEFAULT now(),
    completed_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_report_export_job_family_status
    ON report_export_job (family_id, status, created_at DESC);
