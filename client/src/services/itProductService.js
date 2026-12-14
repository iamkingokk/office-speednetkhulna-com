import apiClient from '../config/axiosConfig';

export const getItProducts = async (params = {}) => {
  const res = await apiClient.get('/api/it-products', { params });
  return (
    res.data?.data || {
      items: [],
      summary: {},
      categories: [],
      brands: [],
      vendors: [],
      next_code: 'ITP-0001',
    }
  );
};

export const getItProductById = async (id) => {
  const res = await apiClient.get(`/api/it-products/${id}`);
  return res.data?.data;
};

export const createItProduct = async (payload) => {
  const res = await apiClient.post('/api/it-products', payload);
  return res.data?.data;
};

export const updateItProduct = async (id, payload) => {
  const res = await apiClient.put(`/api/it-products/${id}`, payload);
  return res.data?.data;
};

export const deleteItProduct = async (id) => {
  const res = await apiClient.delete(`/api/it-products/${id}`);
  return res.data?.data;
};

export const getItCategories = async () => {
  const res = await apiClient.get('/api/it-products/categories');
  return res.data?.data || [];
};

export const createItCategory = async (name, tag) => {
  const res = await apiClient.post('/api/it-products/categories', { name, tag });
  return res.data?.data;
};

export const updateItCategoryTag = async (id, tag) => {
  const res = await apiClient.put(`/api/it-products/categories/${id}`, { tag });
  return res.data?.data;
};

export const deleteItCategory = async (id) => {
  const res = await apiClient.delete(`/api/it-products/categories/${id}`);
  return res.data?.data;
};

export const getItBrands = async () => {
  const res = await apiClient.get('/api/it-products/brands');
  return res.data?.data || [];
};

export const createItBrand = async (name) => {
  const res = await apiClient.post('/api/it-products/brands', { name });
  return res.data?.data;
};

export const deleteItBrand = async (id) => {
  const res = await apiClient.delete(`/api/it-products/brands/${id}`);
  return res.data?.data;
};

export const getItVendors = async (search) => {
  const res = await apiClient.get('/api/it-products/vendors', {
    params: search ? { search } : undefined,
  });
  return res.data?.data || [];
};

export const getVendorPurchaseList = async (params = {}) => {
  const res = await apiClient.get('/api/it-products/vendors/purchases', { params });
  return res.data?.data || { vendors: [], summary: {} };
};

export const createItVendor = async (payload) => {
  const body = typeof payload === 'string' ? { name: payload } : payload;
  const res = await apiClient.post('/api/it-products/vendors', body);
  return res.data?.data;
};

export const updateItVendor = async (id, payload) => {
  const res = await apiClient.put(`/api/it-products/vendors/${id}`, payload);
  return res.data?.data;
};

export const deleteItVendor = async (id) => {
  const res = await apiClient.delete(`/api/it-products/vendors/${id}`);
  return res.data?.data;
};
