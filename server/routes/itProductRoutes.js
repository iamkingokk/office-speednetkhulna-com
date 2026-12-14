const express = require('express');
const authMiddleware = require('../middleware/auth');
const { requireAnyPermission, requirePermission } = require('../middleware/checkPermission');
const {
  listItProducts,
  getItProductById,
  createItProduct,
  updateItProduct,
  deleteItProduct,
  listItCategories,
  createItCategory,
  deleteItCategory,
  updateItCategoryTag,
  listItBrands,
  createItBrand,
  deleteItBrand,
  listItVendors,
  getVendorPurchaseList,
  createItVendor,
  updateItVendor,
  deleteItVendor,
} = require('../controllers/itProductController');

const router = express.Router();

router.use(authMiddleware);

router.get('/', requireAnyPermission(['assets.view', 'assets.manage']), listItProducts);

router.get('/categories', requireAnyPermission(['assets.view', 'assets.manage']), listItCategories);
router.post('/categories', requirePermission('assets.manage'), createItCategory);
router.put('/categories/:id', requirePermission('assets.manage'), updateItCategoryTag);
router.delete('/categories/:id', requirePermission('assets.manage'), deleteItCategory);

router.get('/brands', requireAnyPermission(['assets.view', 'assets.manage']), listItBrands);
router.post('/brands', requirePermission('assets.manage'), createItBrand);
router.delete('/brands/:id', requirePermission('assets.manage'), deleteItBrand);

router.get('/vendors/purchases', requireAnyPermission(['assets.view', 'assets.manage']), getVendorPurchaseList);
router.get('/vendors', requireAnyPermission(['assets.view', 'assets.manage']), listItVendors);
router.post('/vendors', requirePermission('assets.manage'), createItVendor);
router.put('/vendors/:id', requirePermission('assets.manage'), updateItVendor);
router.delete('/vendors/:id', requirePermission('assets.manage'), deleteItVendor);

router.get('/:id', requireAnyPermission(['assets.view', 'assets.manage']), getItProductById);
router.post('/', requirePermission('assets.manage'), createItProduct);
router.put('/:id', requirePermission('assets.manage'), updateItProduct);
router.delete('/:id', requirePermission('assets.manage'), deleteItProduct);

module.exports = router;
