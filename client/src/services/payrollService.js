import apiClient from '../config/axiosConfig';

const API_URL = '/api/payroll';

export const getPayrollSalaryList = async () =>
  (await apiClient.get(`${API_URL}/salary`)).data;

export const savePayrollSalary = async (userId, payload) =>
  (await apiClient.put(`${API_URL}/salary/${userId}`, payload)).data;

export const getPayrollPreview = async (month) =>
  (await apiClient.get(`${API_URL}/preview`, { params: { month } })).data;

export const calculatePayroll = async (month) =>
  (await apiClient.post(`${API_URL}/calculate`, { month })).data;

export const finalizePayroll = async (month) =>
  (await apiClient.post(`${API_URL}/finalize`, { month })).data;

export const getPayrollRuns = async () =>
  (await apiClient.get(`${API_URL}/runs`)).data;
