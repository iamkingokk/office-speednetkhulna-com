const pool = require('./db');

let initialized = false;
let initializing = null;

const initItProductSchema = async () => {
  if (initialized) return true;
  if (initializing) return initializing;

  initializing = (async () => {
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('it_products_schema_v6'))");

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.it_products (
          id SERIAL PRIMARY KEY,
          product_code VARCHAR(60) UNIQUE,
          name VARCHAR(255) NOT NULL,
          category VARCHAR(100) NOT NULL DEFAULT 'Hardware',
          brand VARCHAR(120) NULL,
          model VARCHAR(150) NULL,
          specifications TEXT NULL,
          unit VARCHAR(40) NOT NULL DEFAULT 'pcs',
          quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
          min_stock INTEGER NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
          unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
          vendor VARCHAR(200) NULL,
          purchase_date DATE NULL,
          warranty_months INTEGER NULL CHECK (warranty_months IS NULL OR warranty_months >= 0),
          status VARCHAR(30) NOT NULL DEFAULT 'active',
          notes TEXT NULL,
          created_by INTEGER NULL REFERENCES public.users(id) ON DELETE SET NULL,
          updated_by INTEGER NULL REFERENCES public.users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await client.query(`
        ALTER TABLE public.it_products
        ADD COLUMN IF NOT EXISTS purchase_date DATE NULL
      `);

      await client.query(`
        ALTER TABLE public.it_products
        ADD COLUMN IF NOT EXISTS imei_number VARCHAR(120) NULL
      `);

      await client.query(`
        ALTER TABLE public.it_products
        ADD COLUMN IF NOT EXISTS pc_specs JSONB NULL
      `);

      await client.query(`
        ALTER TABLE public.it_products
        ADD COLUMN IF NOT EXISTS public_id UUID
      `);
      await client.query(`
        ALTER TABLE public.it_products
        ALTER COLUMN public_id SET DEFAULT gen_random_uuid()
      `);
      await client.query(`
        UPDATE public.it_products
        SET public_id = gen_random_uuid()
        WHERE public_id IS NULL
      `);
      await client.query(`
        ALTER TABLE public.it_products
        ALTER COLUMN public_id SET NOT NULL
      `);
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS ux_it_products_public_id
        ON public.it_products(public_id)
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.it_product_categories (
          id SERIAL PRIMARY KEY,
          name VARCHAR(100) NOT NULL,
          created_by INTEGER NULL REFERENCES public.users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_it_product_categories_name_lower
        ON public.it_product_categories (LOWER(TRIM(name)))
      `);

      // Category tag is used in IT unit tracking codes: SN-I-<TAG>-NNNN (e.g. SN-I-FAN-0103)
      await client.query(`
        ALTER TABLE public.it_product_categories
        ADD COLUMN IF NOT EXISTS tag VARCHAR(10) NULL
      `);
      // Backfill legacy categories: first 3 alphanumeric characters of the name (Mobile -> MOB, PC -> PC)
      await client.query(`
        UPDATE public.it_product_categories
        SET tag = UPPER(LEFT(REGEXP_REPLACE(TRIM(name), '[^A-Za-z0-9]', '', 'g'), 3))
        WHERE (tag IS NULL OR TRIM(tag) = '')
          AND REGEXP_REPLACE(TRIM(name), '[^A-Za-z0-9]', '', 'g') <> ''
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.it_product_brands (
          id SERIAL PRIMARY KEY,
          name VARCHAR(120) NOT NULL,
          created_by INTEGER NULL REFERENCES public.users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_it_product_brands_name_lower
        ON public.it_product_brands (LOWER(TRIM(name)))
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.it_product_vendors (
          id SERIAL PRIMARY KEY,
          name VARCHAR(200) NOT NULL,
          phone VARCHAR(60) NULL,
          email VARCHAR(150) NULL,
          address VARCHAR(255) NULL,
          notes TEXT NULL,
          created_by INTEGER NULL REFERENCES public.users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await client.query(`ALTER TABLE public.it_product_vendors ADD COLUMN IF NOT EXISTS phone VARCHAR(60) NULL`);
      await client.query(`ALTER TABLE public.it_product_vendors ADD COLUMN IF NOT EXISTS email VARCHAR(150) NULL`);
      await client.query(`ALTER TABLE public.it_product_vendors ADD COLUMN IF NOT EXISTS address VARCHAR(255) NULL`);
      await client.query(`ALTER TABLE public.it_product_vendors ADD COLUMN IF NOT EXISTS notes TEXT NULL`);

      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_it_product_vendors_name_norm
        ON public.it_product_vendors (LOWER(REGEXP_REPLACE(TRIM(name), '\\s+', ' ', 'g')))
      `);

      // Seed default Mobile and PC categories so IMEI & PC Configuration fields work out of the box
      await client.query(`
        INSERT INTO public.it_product_categories (name)
        VALUES ('Mobile'), ('PC')
        ON CONFLICT DO NOTHING
      `);

      // Backfill any distinct category/brand/vendor already present on existing it_products rows
      await client.query(`
        INSERT INTO public.it_product_categories (name)
        SELECT DISTINCT TRIM(category)
        FROM public.it_products
        WHERE category IS NOT NULL AND TRIM(category) <> ''
        ON CONFLICT DO NOTHING
      `);

      await client.query(`
        INSERT INTO public.it_product_brands (name)
        SELECT DISTINCT TRIM(brand)
        FROM public.it_products
        WHERE brand IS NOT NULL AND TRIM(brand) <> ''
        ON CONFLICT DO NOTHING
      `);

      await client.query(`
        INSERT INTO public.it_product_vendors (name)
        SELECT DISTINCT REGEXP_REPLACE(TRIM(vendor), '\\s+', ' ', 'g')
        FROM public.it_products
        WHERE vendor IS NOT NULL AND TRIM(vendor) <> ''
        ON CONFLICT DO NOTHING
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_it_products_category_status
        ON public.it_products (category, status)
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_it_products_name_lower
        ON public.it_products (LOWER(name))
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_it_products_purchase_date
        ON public.it_products (purchase_date DESC NULLS LAST)
      `);

      // Ensure 'IT Asset' (/it-assets), 'Asset Management' (/asset-management), and
      // 'Vendor List' (/vendor-list) exist in proper order under 'Work & Assets'.
      await client.query(`
        DO $$
        DECLARE
          v_it_id INT;
          v_it_sort INT;
          v_asset_id INT;
          v_asset_sort INT;
          v_vendor_sort INT;
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'sidebar_menus'
          ) THEN
            UPDATE public.sidebar_menus
            SET menu_name = 'IT Asset', link = '/it-assets'
            WHERE LOWER(TRIM(link)) IN ('/it-products', '/it-assets');

            INSERT INTO public.sidebar_menus
              (menu_name, link, icon, permission_column, category, sort_order, parent_id, is_visible)
            SELECT
              'IT Asset', '/it-assets', 'fa-microchip',
              'p_assets_view', 'Work & Assets', 61, NULL, 1
            WHERE NOT EXISTS (
              SELECT 1 FROM public.sidebar_menus
              WHERE LOWER(TRIM(link)) = '/it-assets'
            );

            SELECT id, sort_order INTO v_it_id, v_it_sort
            FROM public.sidebar_menus
            WHERE LOWER(TRIM(link)) = '/it-assets'
            ORDER BY id ASC LIMIT 1;

            SELECT id, sort_order INTO v_asset_id, v_asset_sort
            FROM public.sidebar_menus
            WHERE LOWER(TRIM(link)) = '/asset-management'
            ORDER BY id ASC LIMIT 1;

            IF v_it_id IS NOT NULL AND v_asset_id IS NOT NULL AND COALESCE(v_it_sort, 62) >= COALESCE(v_asset_sort, 61) THEN
              UPDATE public.sidebar_menus SET sort_order = COALESCE(v_asset_sort, 61) WHERE id = v_it_id;
              UPDATE public.sidebar_menus SET sort_order = COALESCE(v_asset_sort, 61) + 1 WHERE id = v_asset_id;
            END IF;

            SELECT COALESCE(MAX(sort_order), 62) + 1 INTO v_vendor_sort
            FROM public.sidebar_menus
            WHERE LOWER(TRIM(link)) IN ('/it-assets', '/asset-management');

            INSERT INTO public.sidebar_menus
              (menu_name, link, icon, permission_column, category, sort_order, parent_id, is_visible)
            SELECT
              'Vendor List', '/vendor-list', 'fa-building',
              'p_assets_view', 'Work & Assets', v_vendor_sort, NULL, 1
            WHERE NOT EXISTS (
              SELECT 1 FROM public.sidebar_menus
              WHERE LOWER(TRIM(link)) = '/vendor-list'
            );
          END IF;
        END $$;
      `);

      await client.query('COMMIT');
      initialized = true;
      console.log('[ITProduct] it_products, categories, brands & vendors schema ready');
      return true;
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('[ITProduct] schema initialization failed:', error.message);
      throw error;
    } finally {
      if (client) client.release();
      initializing = null;
    }
  })();

  return initializing;
};

module.exports = { initItProductSchema };
