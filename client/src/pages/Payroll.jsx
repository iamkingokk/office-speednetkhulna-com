import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Button } from 'react-bootstrap';
import Swal from 'sweetalert2';
import {
  getPayrollSalaryList,
  savePayrollSalary,
  getPayrollPreview,
  calculatePayroll,
  finalizePayroll,
  getPayrollRuns,
} from '../services/payrollService';
import '../styles/Payroll.css';

const salaryFields = [
  ['basic_salary', 'Basic Salary'],
  ['house_rent', 'House Rent'],
  ['medical_allowance', 'Medical Allowance'],
  ['transport_allowance', 'Transport Allowance'],
  ['other_allowance', 'Other Allowance'],
  ['tax_deduction', 'Tax Deduction'],
  ['other_deduction', 'Other Deduction'],
];

const getCurrentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const formatMoney = (value) =>
  new Intl.NumberFormat('en-BD', {
    style: 'currency',
    currency: 'BDT',
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const Payroll = () => {
  const [month, setMonth] = useState(getCurrentMonth);
  const [employees, setEmployees] = useState([]);
  const [items, setItems] = useState([]);
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [calculating, setCalculating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [salaryEditor, setSalaryEditor] = useState(null);

  const loadData = useCallback(async (selectedMonth = month) => {
    setLoading(true);
    try {
      const [salaryResult, previewResult, runsResult] = await Promise.all([
        getPayrollSalaryList(),
        getPayrollPreview(selectedMonth),
        getPayrollRuns(),
      ]);
      setEmployees(salaryResult.employees || []);
      setItems(previewResult.items || []);
      setRuns(runsResult.runs || []);
    } catch (error) {
      Swal.fire('Error', error.response?.data?.message || 'Failed to load payroll', 'error');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    loadData(month);
  }, [loadData, month]);

  const summary = useMemo(() => {
    const gross = items.reduce((sum, item) => sum + Number(item.gross_salary || 0), 0);
    const net = items.reduce((sum, item) => sum + Number(item.net_salary || 0), 0);
    const deductions = items.reduce((sum, item) => sum + Number(item.unpaid_deduction || 0), 0);
    const missing = items.filter((item) => item.details?.missing_salary).length;
    return { gross, net, deductions, missing };
  }, [items]);

  const openSalaryEditor = (employee) => {
    setSalaryEditor({
      user_id: employee.id,
      full_name: employee.full_name,
      effective_from: `${month}-01`,
      basic_salary: employee.basic_salary ?? 0,
      house_rent: employee.house_rent ?? 0,
      medical_allowance: employee.medical_allowance ?? 0,
      transport_allowance: employee.transport_allowance ?? 0,
      other_allowance: employee.other_allowance ?? 0,
      tax_deduction: employee.tax_deduction ?? 0,
      other_deduction: employee.other_deduction ?? 0,
    });
  };

  const handleSaveSalary = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await savePayrollSalary(salaryEditor.user_id, salaryEditor);
      await Swal.fire('Saved', 'Salary master updated.', 'success');
      setSalaryEditor(null);
      await loadData(month);
    } catch (error) {
      Swal.fire('Error', error.response?.data?.message || 'Failed to save salary', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCalculate = async () => {
    setCalculating(true);
    try {
      await calculatePayroll(month);
      await loadData(month);
      Swal.fire('Calculated', 'Draft payroll has been saved.', 'success');
    } catch (error) {
      Swal.fire('Error', error.response?.data?.message || 'Failed to calculate payroll', 'error');
    } finally {
      setCalculating(false);
    }
  };

  const handleFinalize = async () => {
    const confirm = await Swal.fire({
      title: 'Finalize payroll?',
      text: 'Finalized payroll cannot be recalculated.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Finalize',
      cancelButtonText: 'Cancel',
    });
    if (!confirm.isConfirmed) return;
    try {
      await finalizePayroll(month);
      await loadData(month);
      Swal.fire('Finalized', 'Payroll has been finalized.', 'success');
    } catch (error) {
      Swal.fire('Error', error.response?.data?.message || 'Failed to finalize payroll', 'error');
    }
  };

  const currentRun = runs.find((run) => String(run.payroll_month).slice(0, 7) === month);

  return (
    <div className="payroll-page">
      <section className="payroll-hero">
        <div>
          <span className="payroll-eyebrow">Payroll</span>
          <h1>Monthly Payroll</h1>
          <p>Calculate salary from attendance, approved leave and employee salary master.</p>
        </div>
        <div className="payroll-controls">
          <input
            type="month"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
            aria-label="Payroll month"
          />
          <button type="button" onClick={handleCalculate} disabled={calculating}>
            <i className="fas fa-calculator"></i>
            {calculating ? 'Calculating...' : 'Calculate Draft'}
          </button>
          <button type="button" className="secondary" onClick={handleFinalize} disabled={!currentRun || currentRun.status === 'Finalized'}>
            <i className="fas fa-lock"></i>
            Finalize
          </button>
        </div>
      </section>

      <section className="payroll-summary">
        <article><span>Employees</span><strong>{items.length}</strong></article>
        <article><span>Gross Salary</span><strong>{formatMoney(summary.gross)}</strong></article>
        <article><span>Unpaid Deductions</span><strong>{formatMoney(summary.deductions)}</strong></article>
        <article><span>Net Salary</span><strong>{formatMoney(summary.net)}</strong></article>
      </section>

      {summary.missing > 0 && (
        <div className="payroll-alert" role="alert">
          <i className="fas fa-triangle-exclamation"></i>
          {summary.missing} employee(s) have no salary master. Their payroll is shown as zero.
        </div>
      )}

      <section className="payroll-card">
        <header>
          <div>
            <h2>Payroll Preview</h2>
            <p>Calendar-day calculation. Holiday, Festival and Half Day leave are paid; Unpaid leave is deducted.</p>
          </div>
          <span className={`payroll-status ${currentRun?.status === 'Finalized' ? 'finalized' : ''}`}>
            {currentRun?.status || 'Preview'}
          </span>
        </header>

        <div className="payroll-table-wrap">
          <table className="payroll-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Gross</th>
                <th>Paid Leave</th>
                <th>Unpaid Leave</th>
                <th>Absent</th>
                <th>Net Salary</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="7" className="payroll-empty">Loading...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan="7" className="payroll-empty">No payroll data.</td></tr>
              ) : items.map((item) => {
                const employee = employees.find((row) => row.id === item.user_id);
                return (
                  <tr key={item.user_id}>
                    <td>
                      <strong>{item.full_name}</strong>
                      <small>{item.employee_id} • {item.department}</small>
                    </td>
                    <td>{formatMoney(item.gross_salary)}</td>
                    <td>{item.paid_leave_days}</td>
                    <td>{item.unpaid_leave_days}</td>
                    <td>{item.absent_days}</td>
                    <td className="payroll-net">{formatMoney(item.net_salary)}</td>
                    <td>
                      <button type="button" onClick={() => openSalaryEditor(employee || item)}>
                        Edit Salary
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Modal show={Boolean(salaryEditor)} onHide={() => setSalaryEditor(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title>Salary Master — {salaryEditor?.full_name}</Modal.Title>
        </Modal.Header>
        <form onSubmit={handleSaveSalary}>
          <Modal.Body>
            <div className="payroll-form-grid">
              <label>
                Effective From
                <input
                  type="date"
                  value={salaryEditor?.effective_from || ''}
                  onChange={(event) => setSalaryEditor((prev) => ({ ...prev, effective_from: event.target.value }))}
                  required
                />
              </label>
              {salaryFields.map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={salaryEditor?.[key] ?? 0}
                    onChange={(event) => setSalaryEditor((prev) => ({ ...prev, [key]: event.target.value }))}
                    required
                  />
                </label>
              ))}
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => setSalaryEditor(null)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Salary'}</Button>
          </Modal.Footer>
        </form>
      </Modal>
    </div>
  );
};

export default Payroll;
