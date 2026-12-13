const pool = require('../utilities/db');
const {
  parsePayrollMonth,
  getCalendarDays,
  getDhakaDateString,
  getDhakaDayName,
  calculatePayrollItem,
  roundMoney,
} = require('../utilities/payrollCalculation');

const ensurePayrollSchema = async () => {
  await pool.query(`
    ALTER TABLE leave_types ADD COLUMN IF NOT EXISTS is_paid BOOLEAN
  `);
  await pool.query(`
    UPDATE leave_types
       SET is_paid = CASE WHEN LOWER(BTRIM(name)) = 'unpaid' THEN FALSE ELSE TRUE END
     WHERE is_paid IS NULL
  `);
  await pool.query(`
    ALTER TABLE leave_types
      ALTER COLUMN is_paid SET DEFAULT TRUE,
      ALTER COLUMN is_paid SET NOT NULL
  `);
  await pool.query(`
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
    )
  `);
  await pool.query(`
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
    )
  `);
  await pool.query(`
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
    )
  `);
};

ensurePayrollSchema().catch((error) => {
  console.error('[PAYROLL] Schema init failed:', error.message);
});

const normalizeMoney = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? roundMoney(number) : null;
};

const getMonthEnd = (monthStart) => {
  const [year, month] = monthStart.split('-').map(Number);
  return `${monthStart.slice(0, 7)}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`;
};

const getDateRange = (start, end) => {
  const dates = [];
  const cursor = new Date(`${start}T12:00:00+06:00`);
  const final = new Date(`${end}T12:00:00+06:00`);
  while (cursor <= final) {
    dates.push(getDhakaDateString(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
};

const isWeeklyOff = (dateString, weeklyOff) => {
  const dayName = getDhakaDayName(dateString).toLowerCase();
  return dayName === 'friday' || dayName === String(weeklyOff || 'Friday').trim().toLowerCase();
};

const buildLeaveMap = (leaveRows, monthStart, monthEnd, weeklyOff) => {
  const leaveMap = {};
  for (const leave of leaveRows) {
    const start = String(leave.start_date).slice(0, 10);
    const end = String(leave.end_date).slice(0, 10);
    const rangeStart = start > monthStart ? start : monthStart;
    const rangeEnd = end < monthEnd ? end : monthEnd;
    if (rangeStart > rangeEnd) continue;

    const isHalfDay = Number(leave.leave_type_id) === 3;
    for (const dateString of getDateRange(rangeStart, rangeEnd)) {
      if (isWeeklyOff(dateString, weeklyOff)) continue;
      const value = isHalfDay ? 0.5 : 1;
      const key = leave.is_paid ? 'paid' : 'unpaid';
      leaveMap[dateString] ||= { paid: 0, unpaid: 0 };
      leaveMap[dateString][key] += value;
    }
  }
  return leaveMap;
};

const calculatePayrollItems = async (monthStart) => {
  const monthEnd = getMonthEnd(monthStart);
  const [year, monthNumber] = monthStart.split('-').map(Number);
  const calendarDays = getCalendarDays(year, monthNumber);
  const today = getDhakaDateString(new Date());
  const periodEnd = monthEnd < today ? monthEnd : today;
  const periodDates = monthEnd >= today ? getDateRange(monthStart, periodEnd) : getDateRange(monthStart, monthEnd);

  const usersResult = await pool.query(`
    SELECT u.id, u.employee_id, u.full_name, u.department, u.designation,
           u.weekly_off, u.status,
           s.id AS salary_id, s.effective_from,
           s.basic_salary, s.house_rent, s.medical_allowance,
           s.transport_allowance, s.other_allowance,
           s.tax_deduction, s.other_deduction
      FROM users u
      LEFT JOIN LATERAL (
        SELECT *
          FROM employee_salaries
         WHERE user_id = u.id
           AND effective_from <= $1::date
         ORDER BY effective_from DESC
         LIMIT 1
      ) s ON TRUE
     WHERE LOWER(COALESCE(u.status, 'active')) = 'active'
     ORDER BY u.full_name ASC
  `, [monthEnd]);

  const items = [];
  for (const user of usersResult.rows) {
    const [attendanceResult, leaveResult] = await Promise.all([
      pool.query(`
        SELECT TO_CHAR(attendance_date, 'YYYY-MM-DD') AS date_str, status
          FROM attendance_daily_summary
         WHERE user_id = $1
           AND attendance_date >= $2::date
           AND attendance_date <= $3::date
      `, [user.id, monthStart, periodEnd]),
      pool.query(`
        SELECT TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
               TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
               lr.leave_type_id,
               lr.half_day_period, lt.is_paid
          FROM leave_requests lr
          JOIN leave_types lt ON lt.id = lr.leave_type_id
         WHERE lr.user_id = $1
           AND lr.status = 'Approved'
           AND lr.start_date <= $3::date
           AND lr.end_date >= $2::date
      `, [user.id, monthStart, periodEnd]),
    ]);

    const attendanceMap = {};
    attendanceResult.rows.forEach((row) => {
      attendanceMap[row.date_str] = row.status;
    });
    const leaveMap = buildLeaveMap(leaveResult.rows, monthStart, periodEnd, user.weekly_off);

    let workingDays = 0;
    let presentDays = 0;
    let paidLeaveDays = 0;
    let unpaidLeaveDays = 0;
    let absentDays = 0;

    for (const dateString of periodDates) {
      if (isWeeklyOff(dateString, user.weekly_off)) continue;
      workingDays += 1;

      const leave = leaveMap[dateString];
      if (leave) {
        paidLeaveDays += leave.paid;
        unpaidLeaveDays += leave.unpaid;
        presentDays += leave.paid;
        continue;
      }

      const status = attendanceMap[dateString];
      if (status === 'Absent') absentDays += 1;
      else if (status === 'Half-Day') {
        presentDays += 0.5;
        absentDays += 0.5;
      } else if (status === 'Leave') unpaidLeaveDays += 1;
      else if (['Present', 'Late', 'Weekend Duty', 'Overtime', 'Holiday'].includes(status)) {
        presentDays += 1;
      } else if (!status) absentDays += 1;
    }

    const grossSalary = [
      user.basic_salary,
      user.house_rent,
      user.medical_allowance,
      user.transport_allowance,
      user.other_allowance,
    ].reduce((sum, value) => sum + (Number(value) || 0), 0);
    const calculation = calculatePayrollItem({
      grossSalary,
      calendarDays,
      absentDays,
      unpaidLeaveDays,
      taxDeduction: user.tax_deduction,
      otherDeduction: user.other_deduction,
    });

    items.push({
      user_id: user.id,
      employee_id: user.employee_id,
      full_name: user.full_name,
      department: user.department,
      designation: user.designation,
      salary_id: user.salary_id,
      effective_from: user.effective_from,
      calendar_days: calendarDays,
      working_days: roundMoney(workingDays),
      present_days: roundMoney(presentDays),
      paid_leave_days: roundMoney(paidLeaveDays),
      unpaid_leave_days: roundMoney(unpaidLeaveDays),
      absent_days: roundMoney(absentDays),
      ...calculation,
      details: {
        period_end: periodEnd,
        missing_salary: !user.salary_id,
        leave_policy: 'Holiday/Festival/Half Day paid; Unpaid leave unpaid',
      },
    });
  }

  return items;
};

const getSalaryList = async (_req, res) => {
  try {
    await ensurePayrollSchema();
    const result = await pool.query(`
      SELECT u.id, u.employee_id, u.full_name, u.department, u.designation,
             u.status, s.id AS salary_id, s.effective_from,
             s.basic_salary, s.house_rent, s.medical_allowance,
             s.transport_allowance, s.other_allowance,
             s.tax_deduction, s.other_deduction
        FROM users u
        LEFT JOIN LATERAL (
          SELECT *
            FROM employee_salaries
           WHERE user_id = u.id
           ORDER BY effective_from DESC
           LIMIT 1
        ) s ON TRUE
       WHERE LOWER(COALESCE(u.status, 'active')) = 'active'
       ORDER BY u.full_name ASC
    `);
    res.json({ success: true, employees: result.rows });
  } catch (error) {
    console.error('[PAYROLL] Salary list error:', error.message);
    res.status(500).json({ message: 'Failed to load salary list' });
  }
};

const saveSalary = async (req, res) => {
  try {
    await ensurePayrollSchema();
    const userId = Number(req.params.userId);
    const effectiveFrom = String(req.body.effective_from || '').trim();
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ message: 'Invalid employee' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
      return res.status(400).json({ message: 'Valid effective_from date is required' });
    }

    const fields = ['basic_salary', 'house_rent', 'medical_allowance', 'transport_allowance', 'other_allowance', 'tax_deduction', 'other_deduction'];
    const values = {};
    for (const field of fields) {
      values[field] = normalizeMoney(req.body[field]);
      if (values[field] === null) {
        return res.status(400).json({ message: `${field} must be a non-negative number` });
      }
    }

    const result = await pool.query(`
      INSERT INTO employee_salaries (
        user_id, effective_from, basic_salary, house_rent,
        medical_allowance, transport_allowance, other_allowance,
        tax_deduction, other_deduction, created_by, updated_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
      ON CONFLICT (user_id, effective_from) DO UPDATE SET
        basic_salary = EXCLUDED.basic_salary,
        house_rent = EXCLUDED.house_rent,
        medical_allowance = EXCLUDED.medical_allowance,
        transport_allowance = EXCLUDED.transport_allowance,
        other_allowance = EXCLUDED.other_allowance,
        tax_deduction = EXCLUDED.tax_deduction,
        other_deduction = EXCLUDED.other_deduction,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW()
      RETURNING *
    `, [
      userId, effectiveFrom, values.basic_salary, values.house_rent,
      values.medical_allowance, values.transport_allowance,
      values.other_allowance, values.tax_deduction, values.other_deduction,
      req.user?.id || null,
    ]);
    res.json({ success: true, salary: result.rows[0] });
  } catch (error) {
    console.error('[PAYROLL] Salary save error:', error.message);
    res.status(500).json({ message: 'Failed to save salary' });
  }
};

const getPreview = async (req, res) => {
  try {
    await ensurePayrollSchema();
    const parsed = parsePayrollMonth(req.query.month);
    if (!parsed) return res.status(400).json({ message: 'Invalid month (YYYY-MM)' });
    const items = await calculatePayrollItems(parsed.monthStart);
    res.json({ success: true, month: req.query.month, items });
  } catch (error) {
    console.error('[PAYROLL] Preview error:', error.message);
    res.status(500).json({ message: 'Failed to calculate payroll preview' });
  }
};

const calculateRun = async (req, res) => {
  const client = await pool.connect();
  try {
    const parsed = parsePayrollMonth(req.body.month);
    if (!parsed) return res.status(400).json({ message: 'Invalid month (YYYY-MM)' });
    await client.query('BEGIN');
    const runResult = await client.query(`
      INSERT INTO payroll_runs (payroll_month, status, created_by)
      VALUES ($1::date, 'Draft', $2)
      ON CONFLICT (payroll_month) DO UPDATE SET
        status = CASE WHEN payroll_runs.status = 'Finalized' THEN payroll_runs.status ELSE 'Draft' END,
        created_by = EXCLUDED.created_by,
        finalized_by = NULL,
        finalized_at = NULL
      RETURNING id, status
    `, [parsed.monthStart, req.user?.id || null]);
    const run = runResult.rows[0];
    if (run.status === 'Finalized') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'Finalized payroll cannot be recalculated' });
    }

    const items = await calculatePayrollItems(parsed.monthStart);
    await client.query('DELETE FROM payroll_items WHERE run_id = $1', [run.id]);
    for (const item of items) {
      await client.query(`
        INSERT INTO payroll_items (
          run_id, user_id, gross_salary, per_day_salary, calendar_days,
          working_days, present_days, paid_leave_days, unpaid_leave_days,
          absent_days, unpaid_deduction, tax_deduction, other_deduction,
          net_salary, details
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      `, [
        run.id, item.user_id, item.gross_salary, item.per_day_salary,
        item.calendar_days, item.working_days, item.present_days,
        item.paid_leave_days, item.unpaid_leave_days, item.absent_days,
        item.unpaid_deduction, item.tax_deduction, item.other_deduction,
        item.net_salary, JSON.stringify(item.details),
      ]);
    }
    await client.query('COMMIT');
    res.json({ success: true, run_id: run.id, items });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[PAYROLL] Calculate error:', error.message);
    res.status(500).json({ message: 'Failed to calculate payroll' });
  } finally {
    client.release();
  }
};

const finalizeRun = async (req, res) => {
  try {
    const parsed = parsePayrollMonth(req.body.month);
    if (!parsed) return res.status(400).json({ message: 'Invalid month (YYYY-MM)' });
    const result = await pool.query(`
      UPDATE payroll_runs
         SET status = 'Finalized',
             finalized_by = $2,
             finalized_at = NOW()
       WHERE payroll_month = $1::date
         AND status = 'Draft'
      RETURNING id, payroll_month, status, finalized_at
    `, [parsed.monthStart, req.user?.id || null]);
    if (!result.rows.length) {
      return res.status(409).json({ message: 'Draft payroll run not found or already finalized' });
    }
    res.json({ success: true, run: result.rows[0] });
  } catch (error) {
    console.error('[PAYROLL] Finalize error:', error.message);
    res.status(500).json({ message: 'Failed to finalize payroll' });
  }
};

const getRuns = async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, payroll_month, status, calculation_method, created_at, finalized_at
        FROM payroll_runs
       ORDER BY payroll_month DESC
       LIMIT 24
    `);
    res.json({ success: true, runs: result.rows });
  } catch (error) {
    console.error('[PAYROLL] Runs error:', error.message);
    res.status(500).json({ message: 'Failed to load payroll runs' });
  }
};

const getPayslip = async (req, res) => {
  try {
    const parsed = parsePayrollMonth(req.query.month);
    if (!parsed) return res.status(400).json({ message: 'Invalid month (YYYY-MM)' });
    const result = await pool.query(`
      SELECT pi.*, u.employee_id, u.full_name, u.department, u.designation,
             pr.payroll_month, pr.status AS run_status
        FROM payroll_items pi
        JOIN payroll_runs pr ON pr.id = pi.run_id
        JOIN users u ON u.id = pi.user_id
       WHERE pi.user_id = $1
         AND pr.payroll_month = $2::date
       LIMIT 1
    `, [req.params.userId, parsed.monthStart]);
    if (!result.rows.length) return res.status(404).json({ message: 'Payslip not found' });
    res.json({ success: true, payslip: result.rows[0] });
  } catch (error) {
    console.error('[PAYROLL] Payslip error:', error.message);
    res.status(500).json({ message: 'Failed to load payslip' });
  }
};

module.exports = {
  getSalaryList,
  saveSalary,
  getPreview,
  calculateRun,
  finalizeRun,
  getRuns,
  getPayslip,
};
