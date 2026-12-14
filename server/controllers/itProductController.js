const pool = require('../utilities/db');
const { initItProductSchema } = require('../utilities/itProductInit');
const { success, fail, notFound, serverError } = require('../utilities/apiResponse');

const ALLOWED_STATUSES = new Set(['active', 'out_of_stock', 'discontinued']);

const cleanStr = (val, maxLen = 255) => {
  if (val === null || val === undefined) return null;
  const trimmed = String(val).trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
};

const PC_SPEC_KEYS = [
  'processor',
  'motherboard',
  'ram',
  'ssd',
  'hdd',
  'power_supply',
  'gpu',
  'casing',
  'cooler',
  'os',
];

const sanitizePcSpecs = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const cleaned = {};
  let hasAny = false;
  for (const key of PC_SPEC_KEYS) {
    const val = cleanStr(raw[key], 240);
    if (val) {
      cleaned[key] = val;
      hasAny = true;
    }
  }
  if (Array.isArray(raw.custom_parts)) {
    const custom = raw.custom_parts
      .map((part) => ({
        label: cleanStr(part?.label, 80),
        value: cleanStr(part?.value, 240),
      }))
      .filter((part) => part.label && part.value)
      .slice(0, 20);
    if (custom.length > 0) {
      cleaned.custom_parts = custom;
      hasAny = true;
    }
  }
  return hasAny ? cleaned : null;
};

const normalizeSpaces = (val, maxLen = 200) => {
  const cleaned = cleanStr(val, maxLen);
  if (!cleaned) return null;
  return cleaned.replace(/\s+/g, ' ');
};

const parseNonNegInt = (val, fallback = 0) => {
  if (val === '' || val === null || val === undefined) return fallback;
  const parsed = Number(val);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) return NaN;
  return parsed;
};

const parseNonNegMoney = (val, fallback = 0) => {
  if (val === '' || val === null || val === undefined) return fallback;
  const parsed = Number(val);
  if (!Number.isFinite(parsed) || parsed < 0) return NaN;
  return Math.round(parsed * 100) / 100;
};

const parseOptionalDate = (val) => {
  if (val === '' || val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return NaN;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return NaN;
  }
  return str;
};

const formatAssetCode = (num) => `ITP-${String(num).padStart(4, '0')}`;

const computeNextAssetCode = async () => {
  const res = await pool.query(`
    SELECT GREATEST(
      COALESCE((SELECT MAX(id) FROM public.it_products), 0),
      COALESCE((
        SELECT MAX((regexp_match(product_code, '^ITP-([0-9]+)$'))[1]::INT)
        FROM public.it_products
        WHERE product_code ~ '^ITP-[0-9]+$'
      ), 0)
    ) + 1 AS next_num
  `);
  const nextNum = Number(res.rows[0]?.next_num || 1);
  return formatAssetCode(nextNum);
};

const resolveOrCreateCanonicalVendor = async (rawVendor, userId = null) => {
  const normalized = normalizeSpaces(rawVendor, 200);
  if (!normalized) return null;

  const existing = await pool.query(
    `SELECT id, name
     FROM public.it_product_vendors
     WHERE LOWER(REGEXP_REPLACE(TRIM(name), '\\s+', ' ', 'g')) = LOWER($1)
     LIMIT 1`,
    [normalized]
  );
  if (existing.rowCount > 0) {
    return existing.rows[0].name;
  }

  const inserted = await pool.query(
    `INSERT INTO public.it_product_vendors (name, created_by)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING
     RETURNING name`,
    [normalized, userId]
  );
  if (inserted.rowCount > 0) return inserted.rows[0].name;

  const retry = await pool.query(
    `SELECT name
     FROM public.it_product_vendors
     WHERE LOWER(REGEXP_REPLACE(TRIM(name), '\\s+', ' ', 'g')) = LOWER($1)
     LIMIT 1`,
    [normalized]
  );
  return retry.rows[0]?.name || normalized;
};

const validateProductPayload = (body = {}) => {
  const name = cleanStr(body.name, 255);
  if (!name) return { error: 'Asset name is required.' };

  const category = cleanStr(body.category, 100);
  if (!category) return { error: 'Please select a category.' };

  const brand = cleanStr(body.brand, 120);
  const model = cleanStr(body.model, 150);
  const imei_number = cleanStr(body.imei_number, 120);
  const pc_specs = sanitizePcSpecs(body.pc_specs);
  const specifications = cleanStr(body.specifications, 4000);
  const unit = cleanStr(body.unit, 40) || 'pcs';
  const vendor = normalizeSpaces(body.vendor, 200);
  const notes = cleanStr(body.notes, 2000);

  const quantity = parseNonNegInt(body.quantity, 0);
  if (Number.isNaN(quantity)) return { error: 'Quantity must be a non-negative whole number.' };

  const min_stock = parseNonNegInt(body.min_stock, 0);
  if (Number.isNaN(min_stock)) return { error: 'Minimum stock must be a non-negative whole number.' };

  const unit_price = parseNonNegMoney(body.unit_price, 0);
  if (Number.isNaN(unit_price)) return { error: 'Unit price must be a valid non-negative amount.' };

  const purchase_date = parseOptionalDate(body.purchase_date);
  if (Number.isNaN(purchase_date)) {
    return { error: 'Purchase date must be a valid date (YYYY-MM-DD).' };
  }

  let warranty_months = null;
  if (body.warranty_months !== '' && body.warranty_months !== null && body.warranty_months !== undefined) {
    warranty_months = parseNonNegInt(body.warranty_months, null);
    if (Number.isNaN(warranty_months)) return { error: 'Warranty months must be a non-negative whole number.' };
  }

  const status = String(body.status || 'active').trim().toLowerCase();
  if (!ALLOWED_STATUSES.has(status)) {
    return { error: 'Invalid status. Must be active, out_of_stock, or discontinued.' };
  }

  return {
    value: {
      name,
      category,
      brand,
      model,
      imei_number,
      pc_specs,
      specifications,
      unit,
      quantity,
      min_stock,
      unit_price,
      vendor,
      purchase_date,
      warranty_months,
      status,
      notes,
    },
  };
};

const listItProducts = async (req, res) => {
  try {
    await initItProductSchema();

    const search = cleanStr(req.query.search, 120);
    const category = cleanStr(req.query.category, 100);
    const brand = cleanStr(req.query.brand, 120);
    const vendor = normalizeSpaces(req.query.vendor, 200);
    const status = cleanStr(req.query.status, 30);
    const lowStockOnly = String(req.query.low_stock || '').toLowerCase() === 'true';

    const where = [];
    const params = [];

    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      const idx = params.length;
      where.push(`(
        LOWER(p.name) LIKE $${idx}
        OR LOWER(COALESCE(p.product_code, '')) LIKE $${idx}
        OR LOWER(COALESCE(p.brand, '')) LIKE $${idx}
        OR LOWER(COALESCE(p.model, '')) LIKE $${idx}
        OR LOWER(COALESCE(p.imei_number, '')) LIKE $${idx}
        OR LOWER(COALESCE(p.pc_specs::text, '')) LIKE $${idx}
        OR LOWER(COALESCE(p.vendor, '')) LIKE $${idx}
        OR LOWER(COALESCE(p.specifications, '')) LIKE $${idx}
      )`);
    }

    if (category && category.toLowerCase() !== 'all') {
      params.push(category);
      where.push(`LOWER(p.category) = LOWER($${params.length})`);
    }

    if (brand && brand.toLowerCase() !== 'all') {
      params.push(brand);
      where.push(`LOWER(COALESCE(p.brand, '')) = LOWER($${params.length})`);
    }

    if (vendor && vendor.toLowerCase() !== 'all') {
      params.push(vendor);
      where.push(`LOWER(REGEXP_REPLACE(TRIM(COALESCE(p.vendor, '')), '\\s+', ' ', 'g')) = LOWER($${params.length})`);
    }

    if (status && status.toLowerCase() !== 'all') {
      params.push(status.toLowerCase());
      where.push(`LOWER(p.status) = $${params.length}`);
    }

    if (lowStockOnly) {
      where.push(`(p.quantity <= p.min_stock AND p.status <> 'discontinued')`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const [itemsRes, summaryRes, categoriesRes, brandsRes, vendorsRes, nextCode] = await Promise.all([
      pool.query(
        `SELECT
           p.*,
           TO_CHAR(p.purchase_date, 'YYYY-MM-DD') AS purchase_date,
           cu.full_name AS created_by_name,
           uu.full_name AS updated_by_name
         FROM public.it_products p
         LEFT JOIN public.users cu ON cu.id = p.created_by
         LEFT JOIN public.users uu ON uu.id = p.updated_by
         ${whereSql}
         ORDER BY p.updated_at DESC, p.id DESC`,
        params
      ),
      pool.query(
        `SELECT
           COUNT(*)::INT AS total_products,
           COUNT(*) FILTER (WHERE status = 'active')::INT AS active_products,
           COALESCE(SUM(quantity), 0)::INT AS total_units,
           COUNT(*) FILTER (WHERE quantity <= min_stock AND status <> 'discontinued')::INT AS low_stock_count,
           COALESCE(SUM(quantity * unit_price), 0)::NUMERIC(14, 2) AS total_value
         FROM public.it_products`
      ),
      pool.query(
        `SELECT id, name, tag FROM public.it_product_categories ORDER BY LOWER(name) ASC, id ASC`
      ),
      pool.query(
        `SELECT id, name FROM public.it_product_brands ORDER BY LOWER(name) ASC, id ASC`
      ),
      pool.query(
        `SELECT id, name, phone, email, address, notes FROM public.it_product_vendors ORDER BY LOWER(name) ASC, id ASC`
      ),
      computeNextAssetCode(),
    ]);

    return success(res, {
      items: itemsRes.rows,
      summary: summaryRes.rows[0] || {
        total_products: 0,
        active_products: 0,
        total_units: 0,
        low_stock_count: 0,
        total_value: '0.00',
      },
      categories: categoriesRes.rows,
      brands: brandsRes.rows,
      vendors: vendorsRes.rows,
      next_code: nextCode,
    });
  } catch (err) {
    console.error('[ITProduct] listItProducts error:', err);
    return serverError(res, err, 'Failed to load IT assets');
  }
};

const getItProductById = async (req, res) => {
  try {
    await initItProductSchema();
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'Invalid asset ID.');

    const result = await pool.query(
      `SELECT p.*,
              TO_CHAR(p.purchase_date, 'YYYY-MM-DD') AS purchase_date,
              cu.full_name AS created_by_name,
              uu.full_name AS updated_by_name
       FROM public.it_products p
       LEFT JOIN public.users cu ON cu.id = p.created_by
       LEFT JOIN public.users uu ON uu.id = p.updated_by
       WHERE p.id = $1`,
      [id]
    );

    if (result.rowCount === 0) return notFound(res, 'IT asset not found.');
    return success(res, result.rows[0]);
  } catch (err) {
    console.error('[ITProduct] getItProductById error:', err);
    return serverError(res, err, 'Failed to fetch IT asset');
  }
};

const createItProduct = async (req, res) => {
  try {
    await initItProductSchema();
    const { error, value } = validateProductPayload(req.body);
    if (error) return fail(res, error, 400);

    const userId = req.user?.id || null;

    await pool.query(
      'INSERT INTO public.it_product_categories (name, created_by) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [value.category, userId]
    );
    if (value.brand) {
      await pool.query(
        'INSERT INTO public.it_product_brands (name, created_by) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [value.brand, userId]
      );
    }
    const canonicalVendor = await resolveOrCreateCanonicalVendor(value.vendor, userId);

    const insertRes = await pool.query(
      `INSERT INTO public.it_products (
         product_code, name, category, brand, model, imei_number, pc_specs, specifications,
         unit, quantity, min_stock, unit_price, vendor, purchase_date,
         warranty_months, status, notes, created_by, updated_by
       ) VALUES (
         NULL, $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11, $12, $13,
         $14, $15, $16, $17, $17
       ) RETURNING *`,
      [
        value.name,
        value.category,
        value.brand,
        value.model,
        value.imei_number,
        value.pc_specs ? JSON.stringify(value.pc_specs) : null,
        value.specifications,
        value.unit,
        value.quantity,
        value.min_stock,
        value.unit_price,
        canonicalVendor,
        value.purchase_date,
        value.warranty_months,
        value.status,
        value.notes,
        userId,
      ]
    );

    let created = insertRes.rows[0];
    let candidateNum = created.id;
    let assignedCode = formatAssetCode(candidateNum);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const clash = await pool.query(
        'SELECT 1 FROM public.it_products WHERE LOWER(product_code) = LOWER($1) AND id <> $2 LIMIT 1',
        [assignedCode, created.id]
      );
      if (clash.rowCount === 0) break;
      candidateNum += 1;
      assignedCode = formatAssetCode(candidateNum);
    }

    const updatedCodeRes = await pool.query(
      `UPDATE public.it_products
       SET product_code = $1
       WHERE id = $2
       RETURNING *, TO_CHAR(purchase_date, 'YYYY-MM-DD') AS purchase_date`,
      [assignedCode, created.id]
    );
    created = updatedCodeRes.rows[0];

    return success(res, created, 201);
  } catch (err) {
    console.error('[ITProduct] createItProduct error:', err);
    return serverError(res, err, 'Failed to create IT asset');
  }
};

const updateItProduct = async (req, res) => {
  try {
    await initItProductSchema();
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'Invalid asset ID.');

    const { error, value } = validateProductPayload(req.body);
    if (error) return fail(res, error, 400);

    const existing = await pool.query('SELECT id, product_code FROM public.it_products WHERE id = $1', [id]);
    if (existing.rowCount === 0) return notFound(res, 'IT asset not found.');

    const finalCode = existing.rows[0].product_code || formatAssetCode(id);
    const userId = req.user?.id || null;

    await pool.query(
      'INSERT INTO public.it_product_categories (name, created_by) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [value.category, userId]
    );
    if (value.brand) {
      await pool.query(
        'INSERT INTO public.it_product_brands (name, created_by) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [value.brand, userId]
      );
    }
    const canonicalVendorOnUpdate = await resolveOrCreateCanonicalVendor(value.vendor, userId);

    const updateRes = await pool.query(
      `UPDATE public.it_products
       SET product_code = $1,
           name = $2,
           category = $3,
           brand = $4,
           model = $5,
           imei_number = $6,
           pc_specs = $7,
           specifications = $8,
           unit = $9,
           quantity = $10,
           min_stock = $11,
           unit_price = $12,
           vendor = $13,
           purchase_date = $14,
           warranty_months = $15,
           status = $16,
           notes = $17,
           updated_by = $18,
           updated_at = NOW()
       WHERE id = $19
       RETURNING *, TO_CHAR(purchase_date, 'YYYY-MM-DD') AS purchase_date`,
      [
        finalCode,
        value.name,
        value.category,
        value.brand,
        value.model,
        value.imei_number,
        value.pc_specs ? JSON.stringify(value.pc_specs) : null,
        value.specifications,
        value.unit,
        value.quantity,
        value.min_stock,
        value.unit_price,
        canonicalVendorOnUpdate,
        value.purchase_date,
        value.warranty_months,
        value.status,
        value.notes,
        userId,
        id,
      ]
    );

    return success(res, updateRes.rows[0]);
  } catch (err) {
    console.error('[ITProduct] updateItProduct error:', err);
    return serverError(res, err, 'Failed to update IT asset');
  }
};

const deleteItProduct = async (req, res) => {
  try {
    await initItProductSchema();
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'Invalid asset ID.');

    const delRes = await pool.query(
      'DELETE FROM public.it_products WHERE id = $1 RETURNING id, product_code, name',
      [id]
    );
    if (delRes.rowCount === 0) return notFound(res, 'IT asset not found.');

    return success(res, { deleted: delRes.rows[0] });
  } catch (err) {
    console.error('[ITProduct] deleteItProduct error:', err);
    return serverError(res, err, 'Failed to delete IT asset');
  }
};

// ── Category Master CRUD ─────────────────────────────────────
const listItCategories = async (_req, res) => {
  try {
    await initItProductSchema();
    const result = await pool.query(
      'SELECT id, name, tag, created_at FROM public.it_product_categories ORDER BY LOWER(name) ASC, id ASC'
    );
    return success(res, result.rows);
  } catch (err) {
    console.error('[ITProduct] listItCategories error:', err);
    return serverError(res, err, 'Failed to load categories');
  }
};

const createItCategory = async (req, res) => {
  try {
    await initItProductSchema();
    const name = cleanStr(req.body?.name, 100);
    if (!name) return fail(res, 'Category name is required.', 400);

    const tag = cleanStr(req.body?.tag, 10).toUpperCase();
    if (!tag) return fail(res, 'Category tag is required (2-10 letters or numbers, e.g. FAN).', 400);
    if (!/^[A-Z0-9]{2,10}$/.test(tag)) {
      return fail(res, 'Category tag must be 2-10 letters or numbers only (e.g. FAN, PC, MOB).', 400);
    }

    const dup = await pool.query(
      'SELECT id, name FROM public.it_product_categories WHERE LOWER(TRIM(name)) = LOWER($1) LIMIT 1',
      [name]
    );
    if (dup.rowCount > 0) {
      return fail(res, `Category "${dup.rows[0].name}" already exists.`, 409);
    }

    const tagDup = await pool.query(
      'SELECT id, name FROM public.it_product_categories WHERE UPPER(TRIM(tag)) = $1 LIMIT 1',
      [tag]
    );
    if (tagDup.rowCount > 0) {
      return fail(res, `Tag "${tag}" is already used by category "${tagDup.rows[0].name}".`, 409);
    }

    const userId = req.user?.id || null;
    const inserted = await pool.query(
      'INSERT INTO public.it_product_categories (name, tag, created_by) VALUES ($1, $2, $3) RETURNING id, name, tag, created_at',
      [name, tag, userId]
    );
    return success(res, inserted.rows[0], 201);
  } catch (err) {
    if (err?.code === '23505') return fail(res, 'Category already exists.', 409);
    console.error('[ITProduct] createItCategory error:', err);
    return serverError(res, err, 'Failed to add category');
  }
};

// Only the tag is editable. Renaming a category would desync it_products.category strings.
const updateItCategoryTag = async (req, res) => {
  try {
    await initItProductSchema();
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'Invalid category ID.', 400);

    const tag = cleanStr(req.body?.tag, 10).toUpperCase();
    if (!tag) return fail(res, 'Category tag is required (2-10 letters or numbers, e.g. FAN).', 400);
    if (!/^[A-Z0-9]{2,10}$/.test(tag)) {
      return fail(res, 'Category tag must be 2-10 letters or numbers only (e.g. FAN, PC, MOB).', 400);
    }

    const catRes = await pool.query('SELECT id, name FROM public.it_product_categories WHERE id = $1', [id]);
    if (catRes.rowCount === 0) return notFound(res, 'Category not found.');

    const tagDup = await pool.query(
      'SELECT id, name FROM public.it_product_categories WHERE UPPER(TRIM(tag)) = $1 AND id <> $2 LIMIT 1',
      [tag, id]
    );
    if (tagDup.rowCount > 0) {
      return fail(res, `Tag "${tag}" is already used by category "${tagDup.rows[0].name}".`, 409);
    }

    const updated = await pool.query(
      'UPDATE public.it_product_categories SET tag = $1 WHERE id = $2 RETURNING id, name, tag, created_at',
      [tag, id]
    );
    return success(res, updated.rows[0]);
  } catch (err) {
    if (err?.code === '23505') return fail(res, 'Tag already in use.', 409);
    console.error('[ITProduct] updateItCategoryTag error:', err);
    return serverError(res, err, 'Failed to update category tag');
  }
};

const deleteItCategory = async (req, res) => {
  try {
    await initItProductSchema();
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'Invalid category ID.', 400);

    const catRes = await pool.query('SELECT id, name FROM public.it_product_categories WHERE id = $1', [id]);
    if (catRes.rowCount === 0) return notFound(res, 'Category not found.');

    const inUse = await pool.query(
      'SELECT COUNT(*)::INT AS cnt FROM public.it_products WHERE LOWER(category) = LOWER($1)',
      [catRes.rows[0].name]
    );
    if (Number(inUse.rows[0]?.cnt || 0) > 0) {
      return fail(
        res,
        `Cannot delete category "${catRes.rows[0].name}" because ${inUse.rows[0].cnt} IT asset(s) use it.`,
        409
      );
    }

    await pool.query('DELETE FROM public.it_product_categories WHERE id = $1', [id]);
    return success(res, { deleted: catRes.rows[0] });
  } catch (err) {
    console.error('[ITProduct] deleteItCategory error:', err);
    return serverError(res, err, 'Failed to delete category');
  }
};

// ── Brand Master CRUD ────────────────────────────────────────
const listItBrands = async (_req, res) => {
  try {
    await initItProductSchema();
    const result = await pool.query(
      'SELECT id, name, created_at FROM public.it_product_brands ORDER BY LOWER(name) ASC, id ASC'
    );
    return success(res, result.rows);
  } catch (err) {
    console.error('[ITProduct] listItBrands error:', err);
    return serverError(res, err, 'Failed to load brands');
  }
};

const createItBrand = async (req, res) => {
  try {
    await initItProductSchema();
    const name = cleanStr(req.body?.name, 120);
    if (!name) return fail(res, 'Brand name is required.', 400);

    const dup = await pool.query(
      'SELECT id, name FROM public.it_product_brands WHERE LOWER(TRIM(name)) = LOWER($1) LIMIT 1',
      [name]
    );
    if (dup.rowCount > 0) {
      return fail(res, `Brand "${dup.rows[0].name}" already exists.`, 409);
    }

    const userId = req.user?.id || null;
    const inserted = await pool.query(
      'INSERT INTO public.it_product_brands (name, created_by) VALUES ($1, $2) RETURNING id, name, created_at',
      [name, userId]
    );
    return success(res, inserted.rows[0], 201);
  } catch (err) {
    if (err?.code === '23505') return fail(res, 'Brand already exists.', 409);
    console.error('[ITProduct] createItBrand error:', err);
    return serverError(res, err, 'Failed to add brand');
  }
};

const deleteItBrand = async (req, res) => {
  try {
    await initItProductSchema();
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'Invalid brand ID.', 400);

    const brandRes = await pool.query('SELECT id, name FROM public.it_product_brands WHERE id = $1', [id]);
    if (brandRes.rowCount === 0) return notFound(res, 'Brand not found.');

    const inUse = await pool.query(
      'SELECT COUNT(*)::INT AS cnt FROM public.it_products WHERE LOWER(COALESCE(brand, \'\')) = LOWER($1)',
      [brandRes.rows[0].name]
    );
    if (Number(inUse.rows[0]?.cnt || 0) > 0) {
      return fail(
        res,
        `Cannot delete brand "${brandRes.rows[0].name}" because ${inUse.rows[0].cnt} IT asset(s) use it.`,
        409
      );
    }

    await pool.query('DELETE FROM public.it_product_brands WHERE id = $1', [id]);
    return success(res, { deleted: brandRes.rows[0] });
  } catch (err) {
    console.error('[ITProduct] deleteItBrand error:', err);
    return serverError(res, err, 'Failed to delete brand');
  }
};

// ── Vendor Master CRUD & Purchase Report (Deduplicated) ──────
const listItVendors = async (req, res) => {
  try {
    await initItProductSchema();
    const q = normalizeSpaces(req.query?.search, 120);
    if (q) {
      const result = await pool.query(
        `SELECT id, name, phone, email, address, notes, created_at
         FROM public.it_product_vendors
         WHERE LOWER(name) LIKE $1
         ORDER BY LOWER(name) ASC, id ASC`,
        [`%${q.toLowerCase()}%`]
      );
      return success(res, result.rows);
    }
    const result = await pool.query(
      'SELECT id, name, phone, email, address, notes, created_at FROM public.it_product_vendors ORDER BY LOWER(name) ASC, id ASC'
    );
    return success(res, result.rows);
  } catch (err) {
    console.error('[ITProduct] listItVendors error:', err);
    return serverError(res, err, 'Failed to load vendors');
  }
};

const getVendorPurchaseList = async (req, res) => {
  try {
    await initItProductSchema();
    const search = normalizeSpaces(req.query?.search, 120);

    const [vendorsRes, productsRes] = await Promise.all([
      pool.query(
        `SELECT v.id, v.name, v.phone, v.email, v.address, v.notes, v.created_at
         FROM public.it_product_vendors v
         ORDER BY LOWER(v.name) ASC, v.id ASC`
      ),
      pool.query(
        `SELECT
           p.id,
           p.product_code,
           p.name,
           p.category,
           p.brand,
           p.model,
           p.imei_number,
           p.pc_specs,
           p.specifications,
           p.unit,
           p.quantity,
           p.unit_price,
           (p.quantity * p.unit_price)::NUMERIC(14, 2) AS total_price,
           p.vendor,
           TO_CHAR(p.purchase_date, 'YYYY-MM-DD') AS purchase_date,
           p.warranty_months,
           p.status,
           p.notes,
           p.created_at
         FROM public.it_products p
         WHERE p.vendor IS NOT NULL AND TRIM(p.vendor) <> ''
         ORDER BY COALESCE(p.purchase_date, p.created_at::DATE) DESC, p.id DESC`
      ),
    ]);

    const normKey = (str) => String(str || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const purchasesByVendor = new Map();

    for (const item of productsRes.rows) {
      const k = normKey(item.vendor);
      if (!k) continue;
      if (!purchasesByVendor.has(k)) purchasesByVendor.set(k, []);
      purchasesByVendor.get(k).push(item);
    }

    let vendors = vendorsRes.rows.map((v) => {
      const items = purchasesByVendor.get(normKey(v.name)) || [];
      let totalUnits = 0;
      let totalSpent = 0;
      let lastPurchaseDate = null;

      for (const it of items) {
        totalUnits += Number(it.quantity || 0);
        totalSpent += Number(it.total_price || 0);
        const dt = it.purchase_date || (it.created_at ? String(it.created_at).slice(0, 10) : null);
        if (dt && (!lastPurchaseDate || dt > lastPurchaseDate)) {
          lastPurchaseDate = dt;
        }
      }

      return {
        ...v,
        asset_count: items.length,
        total_units: totalUnits,
        total_spent: Math.round(totalSpent * 100) / 100,
        last_purchase_date: lastPurchaseDate,
        purchases: items,
      };
    });

    if (search) {
      const q = search.toLowerCase();
      vendors = vendors.filter((v) =>
        v.name.toLowerCase().includes(q) ||
        (v.phone || '').toLowerCase().includes(q) ||
        (v.email || '').toLowerCase().includes(q) ||
        (v.address || '').toLowerCase().includes(q) ||
        v.purchases.some(
          (p) =>
            (p.name || '').toLowerCase().includes(q) ||
            (p.product_code || '').toLowerCase().includes(q) ||
            (p.brand || '').toLowerCase().includes(q) ||
            (p.model || '').toLowerCase().includes(q) ||
            (p.imei_number || '').toLowerCase().includes(q)
        )
      );
    }

    const summary = {
      total_vendors: vendorsRes.rows.length,
      active_vendors_with_purchases: vendors.filter((v) => v.asset_count > 0).length,
      total_purchased_items: productsRes.rows.length,
      total_purchased_units: productsRes.rows.reduce((sum, p) => sum + Number(p.quantity || 0), 0),
      total_spend: Math.round(
        productsRes.rows.reduce((sum, p) => sum + Number(p.total_price || 0), 0) * 100
      ) / 100,
    };

    return success(res, { vendors, summary });
  } catch (err) {
    console.error('[ITProduct] getVendorPurchaseList error:', err);
    return serverError(res, err, 'Failed to load vendor purchase list');
  }
};

const createItVendor = async (req, res) => {
  try {
    await initItProductSchema();
    const name = normalizeSpaces(req.body?.name, 200);
    if (!name) return fail(res, 'Vendor / Supplier name is required.', 400);

    const phone = cleanStr(req.body?.phone, 60);
    const email = cleanStr(req.body?.email, 150);
    const address = cleanStr(req.body?.address, 255);
    const notes = cleanStr(req.body?.notes, 1000);

    const dup = await pool.query(
      `SELECT id, name
       FROM public.it_product_vendors
       WHERE LOWER(REGEXP_REPLACE(TRIM(name), '\\s+', ' ', 'g')) = LOWER($1)
       LIMIT 1`,
      [name]
    );
    if (dup.rowCount > 0) {
      return fail(res, `Vendor "${dup.rows[0].name}" already exists. Duplicate vendor is not allowed.`, 409);
    }

    const userId = req.user?.id || null;
    const inserted = await pool.query(
      `INSERT INTO public.it_product_vendors (name, phone, email, address, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, phone, email, address, notes, created_at`,
      [name, phone, email, address, notes, userId]
    );
    return success(res, inserted.rows[0], 201);
  } catch (err) {
    if (err?.code === '23505') return fail(res, 'Vendor already exists. Duplicate vendor is not allowed.', 409);
    console.error('[ITProduct] createItVendor error:', err);
    return serverError(res, err, 'Failed to add vendor');
  }
};

const updateItVendor = async (req, res) => {
  try {
    await initItProductSchema();
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'Invalid vendor ID.', 400);

    const name = normalizeSpaces(req.body?.name, 200);
    if (!name) return fail(res, 'Vendor / Supplier name is required.', 400);

    const phone = cleanStr(req.body?.phone, 60);
    const email = cleanStr(req.body?.email, 150);
    const address = cleanStr(req.body?.address, 255);
    const notes = cleanStr(req.body?.notes, 1000);

    const existingRes = await pool.query('SELECT id, name FROM public.it_product_vendors WHERE id = $1', [id]);
    if (existingRes.rowCount === 0) return notFound(res, 'Vendor not found.');
    const oldName = existingRes.rows[0].name;

    const dup = await pool.query(
      `SELECT id, name
       FROM public.it_product_vendors
       WHERE LOWER(REGEXP_REPLACE(TRIM(name), '\\s+', ' ', 'g')) = LOWER($1) AND id <> $2
       LIMIT 1`,
      [name, id]
    );
    if (dup.rowCount > 0) {
      return fail(res, `Vendor "${dup.rows[0].name}" already exists. Duplicate vendor is not allowed.`, 409);
    }

    const updated = await pool.query(
      `UPDATE public.it_product_vendors
       SET name = $1, phone = $2, email = $3, address = $4, notes = $5
       WHERE id = $6
       RETURNING id, name, phone, email, address, notes, created_at`,
      [name, phone, email, address, notes, id]
    );

    if (oldName !== name) {
      await pool.query(
        `UPDATE public.it_products
         SET vendor = $1
         WHERE LOWER(REGEXP_REPLACE(TRIM(COALESCE(vendor, '')), '\\s+', ' ', 'g')) = LOWER($2)`,
        [name, oldName]
      );
    }

    return success(res, updated.rows[0]);
  } catch (err) {
    if (err?.code === '23505') return fail(res, 'Vendor already exists. Duplicate vendor is not allowed.', 409);
    console.error('[ITProduct] updateItVendor error:', err);
    return serverError(res, err, 'Failed to update vendor');
  }
};

const deleteItVendor = async (req, res) => {
  try {
    await initItProductSchema();
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'Invalid vendor ID.', 400);

    const vendorRes = await pool.query('SELECT id, name FROM public.it_product_vendors WHERE id = $1', [id]);
    if (vendorRes.rowCount === 0) return notFound(res, 'Vendor not found.');

    const inUse = await pool.query(
      `SELECT COUNT(*)::INT AS cnt
       FROM public.it_products
       WHERE LOWER(REGEXP_REPLACE(TRIM(COALESCE(vendor, '')), '\\s+', ' ', 'g')) = LOWER($1)`,
      [vendorRes.rows[0].name]
    );
    if (Number(inUse.rows[0]?.cnt || 0) > 0) {
      return fail(
        res,
        `Cannot delete vendor "${vendorRes.rows[0].name}" because ${inUse.rows[0].cnt} IT asset(s) use it.`,
        409
      );
    }

    await pool.query('DELETE FROM public.it_product_vendors WHERE id = $1', [id]);
    return success(res, { deleted: vendorRes.rows[0] });
  } catch (err) {
    console.error('[ITProduct] deleteItVendor error:', err);
    return serverError(res, err, 'Failed to delete vendor');
  }
};

module.exports = {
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
};
