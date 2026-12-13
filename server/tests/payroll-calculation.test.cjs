const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parsePayrollMonth,
  getCalendarDays,
  calculatePayrollItem,
} = require('../utilities/payrollCalculation');

test('payroll month parsing and calendar-day count', () => {
  assert.deepEqual(parsePayrollMonth('2026-12'), {
    year: 2026,
    monthNumber: 12,
    monthStart: '2026-12-01',
  });
  assert.equal(parsePayrollMonth('2026-13'), null);
  assert.equal(getCalendarDays(2026, 12), 31);
});

test('calendar-day payroll deducts absent and unpaid leave days', () => {
  const result = calculatePayrollItem({
    grossSalary: 30000,
    calendarDays: 30,
    absentDays: 2,
    unpaidLeaveDays: 1,
    taxDeduction: 500,
    otherDeduction: 100,
  });

  assert.equal(result.gross_salary, 30000);
  assert.equal(result.per_day_salary, 1000);
  assert.equal(result.unpaid_deduction, 3000);
  assert.equal(result.net_salary, 26400);
});

test('payroll clamps invalid negative inputs', () => {
  const result = calculatePayrollItem({
    grossSalary: -100,
    calendarDays: 0,
    absentDays: -2,
    unpaidLeaveDays: -1,
    taxDeduction: -50,
    otherDeduction: -20,
  });

  assert.equal(result.gross_salary, 0);
  assert.equal(result.net_salary, 0);
});
