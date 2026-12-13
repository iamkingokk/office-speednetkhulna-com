const roundMoney = (value) =>
  Math.round((Number(value) || 0) * 100 + Number.EPSILON) / 100;

const parsePayrollMonth = (month) => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return null;
  return { year, monthNumber, monthStart: `${match[1]}-${match[2]}-01` };
};

const getCalendarDays = (year, monthNumber) =>
  new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

const getDhakaDateString = (date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

const getDhakaDayName = (dateString) => {
  const date = new Date(`${dateString}T12:00:00+06:00`);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    weekday: 'long',
  }).format(date);
};

const calculatePayrollItem = ({
  grossSalary,
  calendarDays,
  absentDays,
  unpaidLeaveDays,
  taxDeduction,
  otherDeduction,
}) => {
  const gross = Math.max(0, Number(grossSalary) || 0);
  const days = Math.max(1, Number(calendarDays) || 1);
  const absent = Math.max(0, Number(absentDays) || 0);
  const unpaidLeave = Math.max(0, Number(unpaidLeaveDays) || 0);
  const tax = Math.max(0, Number(taxDeduction) || 0);
  const other = Math.max(0, Number(otherDeduction) || 0);
  const perDay = gross / days;
  const unpaidDeduction = perDay * (absent + unpaidLeave);
  const netSalary = Math.max(0, gross - unpaidDeduction - tax - other);

  return {
    gross_salary: roundMoney(gross),
    per_day_salary: roundMoney(perDay),
    unpaid_deduction: roundMoney(unpaidDeduction),
    tax_deduction: roundMoney(tax),
    other_deduction: roundMoney(other),
    net_salary: roundMoney(netSalary),
  };
};

module.exports = {
  parsePayrollMonth,
  getCalendarDays,
  getDhakaDateString,
  getDhakaDayName,
  calculatePayrollItem,
  roundMoney,
};
