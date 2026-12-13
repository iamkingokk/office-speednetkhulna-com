const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const { requirePermission, requireAnyPermission } = require('../middleware/checkPermission');
const controller = require('../controllers/payrollController');

router.use(authMiddleware);

router.get('/salary', requirePermission('payroll.manage'), controller.getSalaryList);
router.put('/salary/:userId', requirePermission('payroll.manage'), controller.saveSalary);
router.get('/preview', requireAnyPermission(['payroll.manage', 'payroll.view']), controller.getPreview);
router.post('/calculate', requirePermission('payroll.manage'), controller.calculateRun);
router.post('/finalize', requirePermission('payroll.manage'), controller.finalizeRun);
router.get('/runs', requireAnyPermission(['payroll.manage', 'payroll.view']), controller.getRuns);
router.get('/payslip/:userId', requireAnyPermission(['payroll.manage', 'payroll.view']), controller.getPayslip);

module.exports = router;
