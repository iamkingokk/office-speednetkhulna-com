BEGIN;

ALTER TABLE leave_types
  ADD COLUMN IF NOT EXISTS is_paid BOOLEAN;

UPDATE leave_types
   SET is_paid = CASE
     WHEN LOWER(BTRIM(name)) = 'unpaid' THEN FALSE
     ELSE TRUE
   END
 WHERE is_paid IS NULL;

ALTER TABLE leave_types
  ALTER COLUMN is_paid SET DEFAULT TRUE,
  ALTER COLUMN is_paid SET NOT NULL;

CREATE TABLE IF NOT EXISTS employee_salaries (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  effective_from DATE NOT NULL,
  basic_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  house_rent NUMERIC(12,2) NOT NULL DEFAULT 0,
  medical_allowance NUMERIC(12,2) NOT NULL DEFAULT 0,
  transport_allowance NUMERIC(12,2) NOT NULL DEFAULT 0,
  other_allowance NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
  other_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT employee_salaries_user_effective_uq UNIQUE (user_id, effective_from)
);

CREATE TABLE IF NOT EXISTS payroll_runs (
  id BIGSERIAL PRIMARY KEY,
  payroll_month DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Finalized')),
  calculation_method VARCHAR(30) NOT NULL DEFAULT 'calendar_days',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  finalized_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finalized_at TIMESTAMPTZ,
  CONSTRAINT payroll_runs_month_uq UNIQUE (payroll_month)
);

CREATE TABLE IF NOT EXISTS payroll_items (
  id BIGSERIAL PRIMARY KEY,
  run_id BIGINT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gross_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  per_day_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  calendar_days INTEGER NOT NULL DEFAULT 0,
  working_days NUMERIC(6,1) NOT NULL DEFAULT 0,
  present_days NUMERIC(6,1) NOT NULL DEFAULT 0,
  paid_leave_days NUMERIC(6,1) NOT NULL DEFAULT 0,
  unpaid_leave_days NUMERIC(6,1) NOT NULL DEFAULT 0,
  absent_days NUMERIC(6,1) NOT NULL DEFAULT 0,
  unpaid_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
  other_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT payroll_items_run_user_uq UNIQUE (run_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_employee_salaries_user_effective
  ON employee_salaries (user_id, effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_payroll_items_user
  ON payroll_items (user_id);

COMMIT;
