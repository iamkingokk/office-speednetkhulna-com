# Project Change Log

All code, configuration, database schema, and structural changes to `office-speednetkhulna-com` are documented here.

---

## [2026-12-17 11:38 +06:00] — Filter Warranty Tracker to Warranty Products Only & Auto-Carry IT Asset Warranty on Desk Assignment

- **Git Branch:** `feat/asset-it-category-tags`
- **Author / Session:** Local development (`feat/asset-it-category-tags`)

### Summary & Motivation
The Warranty Tracker previously listed all registered assets, including items that had no warranty coverage set. Updated `WarrantyTab.jsx` to show **only products with warranty coverage** (both registered assets with warranty dates/claims and IT Asset catalog items carrying `warranty_months > 0` with remaining stock), and updated `assignAssetsToDesk` so assigning an IT Asset SKU with `warranty_months > 0` automatically populates `warranty_start_date`, `warranty_end_date`, `warranty_provider`, and `asset_warranties`.

### Modified Files
- `client/src/pages/asset-management/v2/tabs/WarrantyTab.jsx` — Excluded non-warranty products from the Warranty Tracker table and stats; included IT Stock products with `warranty_months > 0` (tagged with `IT Stock (qty unit)`); updated the 4th KPI card to `Warranty Claims`; removed the `No Warranty Set` dropdown option; enhanced vendor filter matching by ID or vendor name.
- `server/controllers/assetManagementController.js` — Updated `assignAssetsToDesk` to compute `warranty_start_date` and `warranty_end_date` from `it_products.purchase_date` + `warranty_months` and sync `asset_warranties` automatically on assignment.
- `docs/CHANGES.md` — Documented this change entry.

### Configuration, Migration & Verification Notes
- No database schema migration or environment variable changes required.
- Verified backend syntax via `node -c server/controllers/assetManagementController.js` (exit `0`).
- Verified zero ESLint errors or warnings (`--max-warnings 0`) on `WarrantyTab.jsx` and clean frontend bundle via `npm.cmd run build` (`vite build`, exit code `0`).

---

## [2026-12-17 11:27 +06:00] — Add Warranty Tracker Tab, Warranty Entry Modal & RMA Claim Tracking in Asset Management

- **Git Branch:** `feat/asset-it-category-tags`
- **Author / Session:** Local development (`feat/asset-it-category-tags`)

### Summary & Motivation
Asset Management previously tracked warranty dates on individual assets and exposed backend `/api/assets/warranties` endpoints, but lacked a dedicated **Warranty Tracker** workspace for monitoring expiring warranties, setting/renewing coverage periods, and logging/resolving vendor warranty (RMA) claims.

1. **Dedicated `Warranty` Tab (`WarrantyTab.jsx` & `WarrantyFormModal.jsx`):**
   - **4 Interactive KPI Filter Cards:** Active Coverage (`> 30d` + `31–90d` hint), Expiring `≤ 30 Days`, Expired Warranty, and Claims & Uncovered (with count of assets missing warranty dates).
   - **Unified Warranty Table:** Merges `asset_warranties` records with all registered assets so IT staff can see covered, expiring, expired, under-claim, and uncovered assets in one view, complete with search/status/vendor/office filters, countdown badges, elapsed warranty progress bars, vendor support contact info, and clickable barcode tracking pills.
   - **Add / Update Warranty Modal (`WarrantyFormModal.jsx`):** Supports asset selection, vendor/provider selection, warranty type, start/end dates, **quick duration presets (`+6 Months`, `+1 Year`, `+2 Years`, `+3 Years`, `+5 Years`)**, coverage terms, and invoice/RMA notes.
   - **RMA / Warranty Claims Workflow:** Built-in **Log Warranty Claim** modal (`POST /api/assets/issues` with `warranty_claimed: true`) and a **Warranty Claims & RMA Log** table with one-click **Mark Resolved** (`PATCH /api/assets/issues/:id`) that closes the claim and restores asset status.
2. **Navigation & Dashboard Integration (`AssetManagementV2.jsx` & `DashboardTab.jsx`):**
   - Added the **Warranty** tab (`fa-shield-halved`) with an expiring count badge right after `Stock`, made the top header `Expiring` chip clickable, and linked Dashboard's `Fleet Health & Alerts` card and `30-Day Warranty Radar` row directly to the `Warranty` tab.
3. **Backend Warranty Sync & Query Enhancements (`assetManagementController.js`):**
   - Enhanced `listWarranties` to return full asset tracking code, category, brand/model, holder/desk info, and vendor phone/warranty contact.
   - Updated `createWarranty` to sync `warranty_start_date`, `warranty_end_date`, `vendor_id`, and `warranty_provider` back onto `assets` so summary pills, Dashboard, Assets tab, and Warranty Tracker stay consistent.
   - Updated `createIssue` (`warranty_claimed: true`) to upsert `asset_warranties` and increment `claim_count` even when an asset didn't have a prior row in `asset_warranties`.

### Added / Modified Files
- **Added** `client/src/pages/asset-management/v2/tabs/WarrantyTab.jsx` — Full Warranty Tracker tab with KPI filter cards, countdown progress bars, RMA claim modal, and claims log.
- **Added** `client/src/pages/asset-management/v2/modals/WarrantyFormModal.jsx` — Add/update warranty modal with quick duration preset pills.
- **Modified** `client/src/pages/asset-management/v2/tabs/index.js` — Exported `WarrantyTab`.
- **Modified** `client/src/pages/AssetManagementV2.jsx` — Added `Warranty` tab, expiring count badge, clickable `Expiring` header pill, and overview refetch hook.
- **Modified** `client/src/pages/asset-management/v2/tabs/DashboardTab.jsx` — Linked `Fleet Health & Alerts` KPI and `30-Day Warranty Radar` directly to the `Warranty` tab.
- **Modified** `server/controllers/assetManagementController.js` — Enriched `listWarranties`, synced `assets` warranty columns in `createWarranty`, and upserted `asset_warranties.claim_count` in `createIssue`.
- **Modified** `docs/CHANGES.md` — Documented this change entry.

### Configuration, Migration & Verification Notes
- No database schema migration or environment variable changes required (`asset_warranties` and `asset_issues` tables already exist).
- Verified backend syntax via `node -c server/controllers/assetManagementController.js` (exit `0`).
- Verified zero ESLint errors or warnings (`--max-warnings 0`) across all 5 added/modified frontend files and clean production bundle via `npm.cmd run build` (`vite build`, exit code `0`).

---

## [2026-12-17 11:18 +06:00] — Reorganize Official Asset Verification Form & Add 1-Page "Print All Assets" Cut-Out Barcode Sheet

- **Git Branch:** `feat/asset-it-category-tags`
- **Author / Session:** Local development (`feat/asset-it-category-tags`)

### Summary & Motivation
The Official Asset Verification Form (`/asset-track/:token`) needed cleaner structural balance between its header letterhead, Desk Barcode+QR card, custodian identity strip, and assigned assets section. In addition, when multiple separate assets exist on a desk or in inventory, IT staff need a **"Print All Assets"** option that lays out all asset barcodes on a single A4 page with dashed cut lines so stickers can be printed together and cut out individually for physical hardware labeling (without employee names on individual asset tags).

1. **1-Page A4 Cut-Out Barcode Print Sheet Utility (`barcodePrintSheet.js`):**
   - Created `printBarcodeCutSheet()` using ISO/IEC 16388 Code-39 SVG barcodes and scannable vector QR codes (`react-qr-code` via `react-dom/server`).
   - Renders an A4 print-ready cut-out sheet with dashed scissor cut lines (`break-inside: avoid`), live **2 / 3 / 4 columns per row** density toggle (auto-selecting 3/row or 4/row compact layout for large batches), and a **Cut Lines ON/OFF** toggle.
   - Keeps individual asset tags strictly clean (product code, barcode, QR, asset title, category/desk — no employee name/contact block), while Desk tags retain Name, Designation, Office Phone, and Office Mail when printed.
2. **Organized Asset Verification Form Layout (`PublicAssetTrack.jsx` & `BarcodeBadge.css`):**
   - Balanced top letterhead band (`.verify-header-band`) with aligned verification metadata strip (`Verified` date, location pill, assigned hardware count) opposite a crisp white Desk Barcode+QR card.
   - Refined custodian identity strip (`.verify-identity-strip`) with accent left border, structured `ID:` pill, improved section headers with count pills, zebra-striped asset details table, and cleaner empty-state styling.
   - Added screen-only **`Print All Assets (N)`** (in both the top toolbar and the Assigned Asset Details header) and **`Print Desk Tag` / `Print Tag`** buttons.
3. **Wired `Print All Assets` Across Asset Management & IT Asset Views:**
   - Added one-click 1-page cut-out sheet buttons in `DesksTab.jsx` (`Assigned Products`), `AssetsTab.jsx` (`All Assets`, respecting active filters), `StockTab.jsx` (`Stock Inventory`, respecting active filters), `TrackCodeModal.jsx` (Desk Tracker modal), and `ItProducts.jsx` (`IT Asset` catalog).

### Added / Modified Files
- **Added** `client/src/utils/barcodePrintSheet.js` — Reusable Code-39 + QR 1-page A4 cut-out barcode sheet generator with 2/3/4-column density controls and dashed cut lines.
- **Modified** `client/src/pages/PublicAssetTrack.jsx` — Reorganized verification form header, custodian card, asset table section, and added `Print All Assets` + `Print Desk Tag` / `Print Tag` actions.
- **Modified** `client/src/styles/BarcodeBadge.css` — Refined `.verify-sheet` Desk Barcode+QR card spacing, border contrast, and alignment.
- **Modified** `client/src/pages/asset-management/v2/tabs/DesksTab.jsx` — Added `Print All Assets` button inside the selected desk's `Assigned Products` header.
- **Modified** `client/src/pages/asset-management/v2/tabs/AssetsTab.jsx` — Added `Print All Assets (N)` button in the `All Assets` card header.
- **Modified** `client/src/pages/asset-management/v2/tabs/StockTab.jsx` — Added `Print All Barcodes (N)` button in the `Stock Inventory` card header.
- **Modified** `client/src/pages/asset-management/v2/modals/TrackCodeModal.jsx` — Added `Print All Assets` button in the Desk Tracker modal's assigned products section.
- **Modified** `client/src/pages/ItProducts.jsx` — Added `Print All (N)` button in the IT Asset catalog header.
- **Modified** `docs/CHANGES.md` — Documented this change entry.

### Configuration, Migration & Verification Notes
- No backend, database, or environment variable changes required.
- Verified zero ESLint errors or warnings (`--max-warnings 0`) across all 7 created/modified JS/JSX files and clean production bundle via `npm.cmd run build` (`vite build`, exit code `0`).

---

## [2026-12-17 10:57 +06:00] — Limit Employee Name/Contact Block on Barcodes & Printed Stickers to Desk Tags Only

- **Git Branch:** `feat/asset-it-category-tags`
- **Author / Session:** Local development (`feat/asset-it-category-tags`)

### Summary & Motivation
When printing individual product/asset barcode tags separately, the custodian Name, Designation, Office Phone, and Office Mail block was appearing on non-desk asset stickers as well. Restricted `contactInfo` (and inline custodian details) exclusively to **Desk** barcode badges/forms (`SNK-DSK-*` / `SN-DSK-*`), so individual asset, stock, and IT product barcode tags print cleanly without employee name/contact details.

### Modified Files
- `client/src/pages/PublicAssetTrack.jsx` — Restricted `contactInfo` and `showContactInBox` on the top-right Barcode + QR card strictly to `data.match_type === 'desk'`.
- `client/src/pages/asset-management/v2/tabs/DesksTab.jsx` — Removed `contactInfo` from assigned individual asset `BarcodeBadge` instances while retaining it on the Desk hero `BarcodeBadge`.
- `client/src/pages/asset-management/v2/modals/TrackCodeModal.jsx` — Removed `contactInfo` from individual product/asset `BarcodeBadge` while retaining it on Desk tracker `BarcodeBadge`.
- `client/src/pages/asset-management/v2/tabs/AssetsTab.jsx` — Removed `contactInfo` from asset table `BarcodeBadge` instances.
- `client/src/pages/asset-management/v2/tabs/StockTab.jsx` — Removed `contactInfo` from stock table `BarcodeBadge` instances.
- `docs/CHANGES.md` — Documented this change entry.

### Configuration, Migration & Verification Notes
- No backend, database, or environment variable changes required.
- Verified zero ESLint errors or warnings (`--max-warnings 0`) across all 5 modified JSX files and clean frontend bundle via `npm.cmd run build` (`vite build`, exit code `0`).

---

## [2026-12-16 18:26 +06:00] — Display Custodian Name, Designation, Office Phone & Mail Inside Barcode/QR Box and Printed Stickers

- **Git Branch:** `feat/asset-it-category-tags`
- **Author / Session:** Local development (`feat/asset-it-category-tags`)

### Summary & Motivation
On the Official Asset Verification Form (`/asset-track/:token`) and printed barcode/QR stickers, the top-right Barcode + QR box previously displayed only the 1D Code-39 barcode and QR code. Updated `BarcodeBadge` so the Barcode + QR box (and printed sticker labels across Asset Management) displays the assigned custodian's **Name**, **Designation**, **Office Phone**, and **Office Mail** directly inside the box.

1. **Inline Custodian Details & Print Sticker Block (`BarcodeBadge.jsx` & `BarcodeBadge.css`):**
   - Added `contactInfo` (`{ name, designation, phone, email }`) and `showContactInBox` props to `BarcodeBadge`.
   - When `showContactInBox` is enabled (on `PublicAssetTrack.jsx`), renders a structured single-line-aligned custodian section inside `.barcode-label-box.has-contact` directly beneath the Barcode + QR row, with forced light-surface contrast on `.verify-sheet`.
   - Updated `handlePrint` in `BarcodeBadge.jsx` so printed physical desk/asset stickers also include Name, Designation, Office Phone, and Office Mail below the Barcode + QR pair.
   - Removed an unreachable duplicate `if (variant === 'table')` block inside `if (variant === 'pill')` in `BarcodeBadge.jsx`.
2. **Backend Phone & Official Email Fields (`assetManagementController.js`):**
   - Added `u.phone AS assigned_user_phone` (and `phone` on `users`) in `getMasterData`, and added `d.official_email AS desk_official_email`, `du.email AS desk_occupant_email`, `du.phone AS desk_occupant_phone`, and `au.phone AS assigned_user_phone` in `listAssets` so sticker prints from `Desks`, `Assets`, and `Stock` tabs always have phone and official email available.
3. **Wired `contactInfo` Across Views:**
   - Passed `contactInfo` (and `showContactInBox` on the verification sheet) in `PublicAssetTrack.jsx`, `DesksTab.jsx`, `TrackCodeModal.jsx`, `AssetsTab.jsx`, and `StockTab.jsx`.

### Modified Files
- `client/src/components/BarcodeBadge.jsx` — Added `contactInfo` / `showContactInBox` rendering inside the Barcode + QR box and in the printed sticker HTML template; cleaned dead `variant` branch.
- `client/src/styles/BarcodeBadge.css` — Added `.barcode-top-row`, `.barcode-label-box.has-contact`, `.barcode-contact-*`, and `.verify-sheet` contrast rules.
- `client/src/pages/PublicAssetTrack.jsx` — Enabled `showContactInBox` with custodian Name, Designation, Office Phone, and Office Mail in the top-right Barcode + QR box.
- `client/src/pages/asset-management/v2/tabs/DesksTab.jsx` — Passed desk custodian `contactInfo` to desk and assigned-asset `BarcodeBadge` instances for sticker printing.
- `client/src/pages/asset-management/v2/modals/TrackCodeModal.jsx` — Passed custodian `contactInfo` to desk and product `BarcodeBadge` instances.
- `client/src/pages/asset-management/v2/tabs/AssetsTab.jsx` — Passed custodian `contactInfo` to asset table `BarcodeBadge` instances.
- `client/src/pages/asset-management/v2/tabs/StockTab.jsx` — Passed custodian `contactInfo` to registered asset rows in the stock table.
- `server/controllers/assetManagementController.js` — Included custodian phone and desk official email fields in `getMasterData` and `listAssets`.
- `docs/CHANGES.md` — Documented this change entry.

### Configuration, Migration & Verification Notes
- No database schema migration or environment variable changes required (`users.phone` and `asset_desks.official_email` already exist).
- Verified backend syntax via `node -c server/controllers/assetManagementController.js` (exit `0`).
- Verified zero ESLint errors or warnings (`--max-warnings 0`) across all 6 modified JSX files and clean frontend bundle via `npm.cmd run build` (`vite build`, exit `0`).

---

## [2026-12-16 18:12 +06:00] — Redesign Asset Management Dashboard with Executive Analytics & Fix Header Toolbar Alignment

- **Git Branch:** `feat/asset-it-category-tags`
- **Author / Session:** Local development (`feat/asset-it-category-tags`)

### Summary & Motivation
The Asset Management **Dashboard** tab previously displayed a `Recent Activity` feed and a `10 RECENT ACTIVITY` stat card that duplicated the dedicated `History` tab, while its `Active Assets` counter only counted literal `status === 'active'` rows rather than actual booked/deployed hardware. In addition, the top-right `Scan` button wrapped onto a second line below the `Track Code / Barcode` bar on standard desktop widths.

1. **Replaced Redundant Activity Feed with Unique Executive Dashboard Widgets (`DashboardTab.jsx`):**
   - **4 Interactive Executive KPI Cards:** Workstation Occupancy (`Assigned / Total Desks` + `% Active` & open desk count), Deployment Split (`Booked` units vs `+Free` stock pool across registered assets and IT Asset catalog), Portfolio Valuation (`৳` total across registered hardware + IT stock pool), and Fleet Health & Alerts (`%` condition health score with expiring warranty, issue, and low-stock counts).
   - **Asset Allocation & Condition Panel:** Pure SVG Donut chart breaking down `Booked on Desks`, `Free Asset Stock`, `IT Catalog Pool`, and `Service / Inactive` units, paired with a Physical Condition stacked bar and PC/IMEI telemetry chips.
   - **Hardware Category & Investment Breakdown:** Proportional dual-segment progress bars (`Booked` vs `Free`) and valuation totals across hardware categories (`PC`, `Monitor`, `Mobile`, `Router`, `UPS`, `Storage`, etc.).
   - **Office & Branch Workstation Matrix + Equipped Workstations Spotlight:** Per-office desk occupancy bars, open seat counts, deployed asset counts, and top equipped workstations with one-click jump-to-desk and instant barcode verification actions.
   - **Operational Radar, Top Suppliers & Command Hub:** 30-day warranty radar, stock replenishment health, hardware incident status, top hardware vendors by spend (linking to `/vendor-list`), and a compact 2×2 workspace shortcut grid (`Manage Desks`, `Asset Registry`, `IT Asset Catalog`, `Audit Trail`).
   - Removed the redundant `useHistory()` call from `DashboardTab.jsx`, saving 5 background API calls on initial Asset Management load.
2. **Single-Line Header Track + Scan Toolbar (`AssetManagementV2.jsx` & `AssetManagementV2.css`):**
   - Grouped the `Track Code / Barcode` form and `Scan` button inside `.header-track-actions` (`flex-wrap: nowrap` on `>= 576px`) with matched `38px` control heights so `Scan` stays aligned on one horizontal row.

### Modified Files
- `client/src/pages/asset-management/v2/tabs/DashboardTab.jsx` — Replaced `Recent Activity` feed and basic quick-actions list with executive asset, desk, category, office, vendor, and health analytics widgets.
- `client/src/pages/AssetManagementV2.jsx` — Passed `summary`, `reports`, `masters`, `onTrackCode`, `onOpenDesk`, and `onOpenScanner` to `DashboardTab`, and wrapped header tracking controls in `.header-track-actions`.
- `client/src/styles/AssetManagementV2.css` — Added `.header-track-actions` / `.header-scan-btn` single-line toolbar rules and `.am-exec-dashboard` theme-aware styles for light and dark modes.
- `docs/CHANGES.md` — Documented this change entry.

### Configuration, Migration & Verification Notes
- No database migration or environment variable changes required.
- Verified zero ESLint errors or warnings via `npx.cmd cross-env ESLINT_USE_FLAT_CONFIG=false eslint --max-warnings 0 "src\pages\AssetManagementV2.jsx" "src\pages\asset-management\v2\tabs\DashboardTab.jsx"`.
- Verified clean production frontend bundle via `npm.cmd run build` (`vite build`, exit code `0`).

---

## [2026-12-16 17:39 +06:00] — Reset Local Dev Super Admin Password & Clear Login Rate-Limit Lockout

- **Git Branch:** `feat/asset-it-category-tags`
- **Author / Session:** Local development (`office_db_backup`)

### Summary & Motivation
The local PostgreSQL `office_db_backup` database had reverted `users.id = 1` (`SN-01` / `Speed Net Admin`) to the original production password hash, causing `POST /api/auth/login` to fail with HTTP `401` (`Invalid login credentials`) and increment `login_rate_limits`. Reset the local Super Admin password back to `Admin@123456` and cleared `login_rate_limits`.

### Modified Data / Files
- **Local Database (`office_db_backup`):** Updated `users` (`id = 1`, `employee_id = 'SN-01'`) bcrypt password hash to `Admin@123456` (`must_change_password = false`, `status = 'Active'`) and cleared rows in `login_rate_limits` (no codebase source files changed).
- `docs/CHANGES.md` — Recorded this local database credential reset.

### Configuration, Migration & Verification Notes
- Verified `POST http://localhost:5000/api/auth/login` with `01576657260` / `Admin@123456` returned HTTP `200` (`Speed Net Admin`, `Super Admin`, `SN-01`).

---

## [2026-12-13 10:30 +06:00] — Editable Desk Code in Asset Management (Desk Form & Update API)

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Desk codes in Asset Management were auto-generated only (`SNK-DSK-0001`) and could not be changed after creation. Users need to assign custom codes such as `SN-TEC-001`. The create endpoint already accepted a custom `desk_code`, but the update endpoint ignored it and the form had no input for it.

1. **Desk Code Field (`DeskFormModal.jsx`):**
   - Added a "Desk Code" input shown in both Add and Edit desk dialogs.
   - Edit mode prefills the current `desk_code`. Create mode leaves it blank, which auto-generates `SNK-DSK-<id>`.
   - Input is uppercased automatically and limited to 60 characters.
2. **Update Endpoint (`assetManagementController.js` → `updateDesk`):**
   - `desk_code` is now saved. A blank value keeps the existing code (`COALESCE`).
   - Validates length (max 60) and checks uniqueness against other desks before updating.
3. **Create Endpoint (`assetManagementController.js` → `createDesk`):**
   - Validates length and uniqueness before insert. Duplicate codes return HTTP `409`.
4. **Error Handling:**
   - Both create and update map PostgreSQL unique violations (`23505`) to HTTP `409 { message: "Desk code already exists" }` instead of a generic `500`.

### Modified Files
- `client/src/pages/asset-management/v2/modals/DeskFormModal.jsx` — Added `desk_code` to form state and a "Desk Code" input.
- `server/controllers/assetManagementController.js` — `createDesk` and `updateDesk`: custom code validation, uniqueness check, 409 handling, and `desk_code` persisted on update.
- `docs/CHANGES.md` — Recorded this update.

### API Behavior
| Endpoint | Field | Behavior |
|---|---|---|
| `POST` create desk | `desk_code` (optional) | Blank → auto `SNK-DSK-<id>`. Non-blank → stored uppercased if unique. |
| `PUT` update desk | `desk_code` (optional) | Blank/missing → existing code kept. Non-blank → updated if unique (excluding the same desk). |

Error responses:
- `400` — code longer than 60 characters.
- `409` — code already used by another desk.

### Configuration, Migration & Verification Notes
- **Migration:** None. The `asset_desks.desk_code` column and its unique partial index (`ux_asset_desks_desk_code`) already exist via `ensureAssetSchema()`.
- **Verification:**
  - `node --check server/controllers/assetManagementController.js` passed.
  - Manual browser test still required: edit a desk, set code to `SN-TEC-001`, save, and confirm the desk card and tracking page show the new code.
  - Duplicate-code behavior should be checked by saving a code already used by another desk.
- **Known Gap:** `DesksTab.jsx` → `handleSubmit` (around line 212) has no try/catch, so the `409 Desk code already exists` message is not shown in the UI. The modal stays open and the error is an unhandled promise rejection. Fix: wrap the call in try/catch and call `notify.error(err?.response?.data?.message || 'Failed to save desk')`.

---

## [2026-12-10 16:04 +06:00] — Display Employee ID Below Designation & Remove Movement History Toggle from Print Form

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Refined the printable Asset Verification Form (`/asset-track/:token`) based on review feedback:
1. **Employee ID Number Below Designation (`PublicAssetTrack.jsx`):**
   - Separated Employee ID (`ID: SNKHL-...`) onto its own full line directly underneath Designation inside the `Assigned User` block so long designations and employee IDs never truncate with an ellipsis.
2. **Removed Movement History Toggle from Print Form (`PublicAssetTrack.jsx`):**
   - Removed the `Show Movement History` link/section completely from the print verification sheet (`PublicAssetTrack.jsx`), keeping the verification form clean and print-focused (movement history remains in `TrackCodeModal` and the History tab inside Asset Management).

### Modified Files
- `client/src/pages/PublicAssetTrack.jsx` — Placed Employee ID on its own line below Designation and removed the movement history toggle block (`showHistory`, `movements`, unused `formatDateTime`).
- `docs/CHANGES.md` — Recorded this update.

### Configuration, Migration & Verification Notes
- **Verification:**
  - ESLint (`--max-warnings 0`) passed with `0` errors and `0` warnings on `client/src/pages/PublicAssetTrack.jsx`.
  - `npm.cmd run build` (`vite build`) succeeded cleanly in `8.88s`.

---

## [2026-12-10 16:00 +06:00] — Verification Form Single-Line Alignment & Bengali Additional Note

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Fixed multi-line field wraps on `/asset-track/:token` and added the required Bengali custody/responsibility instructions:
1. **Single-Line Custodian Grid & Desk Deduplication (`PublicAssetTrack.jsx`):**
   - Converted `.verify-meta-grid` to a clean balanced 2×2 grid (`Assigned User`, `Desk Number`, `Office Mail`, `Office Number`) with single-line ellipsis protection (`white-space: nowrap`) so long office emails (`...@gmail.com`) and desk numbers never wrap awkwardly onto two lines.
   - Removed duplicate employee-name suffix when `desk_label` matches `assigned_user_name`, keeping **Desk Number** clean (`Desk 1`).
   - Added minimum width & nowrap spacing on asset table columns (`Asset / Product`, `Code`, `Category`, `Status`).
2. **Formal Bengali Additional Note Section (Above Signatures):**
   - Added `.verify-note-box` (`জরুরি নির্দেশনা ও শর্তাবলী (Additional Note)`) with numbered clauses covering:
     1. Strict management disciplinary decision if assigned desk assets are found at another desk or with another employee.
     2. Full employee responsibility if any assigned product is lost.
     3. Mandatory written damage note submission to the IT Department if a product is damaged or faulty.

### Modified Files
- `client/src/pages/PublicAssetTrack.jsx` — Converted custodian card to a balanced 2×2 single-line grid, deduplicated desk labels, tightened asset table column proportions, and added the formal Bengali Additional Note block above the signature row.
- `docs/CHANGES.md` — Recorded this update.

### Configuration, Migration & Verification Notes
- **Note on Employee Photo Display:** `/uploads/*` is configured in `client/vite.config.js` to proxy to `http://localhost:5000`; users whose portrait binary exists under `server/uploads/` render their photo, while missing local backup files gracefully fall back to initials.
- **Verification:**
  - ESLint (`--max-warnings 0`) passed with `0` errors/warnings on `client/src/pages/PublicAssetTrack.jsx`.
  - `npm.cmd run build` (`vite build`) completed cleanly in `8.73s`.

---

## [2026-12-10 15:52 +06:00] — Minimalist Print Verification Form, Strict Single-Desk Locking & Cohesive Vendor List Theme

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Completed three key operational and UI refinements across `/asset-track/:token`, **Asset Management**, **IT Asset**, and **Vendor List**:
1. **Minimalist Printable Online Verification Form (`PublicAssetTrack.jsx`, `assetManagementController.js`):**
   - Redesigned `/asset-track/:token` as a clean A4-friendly printable Verification Sheet (`@media print` hides the search toolbar and screen action buttons).
   - Included employee portrait (`profile_pic` / initials fallback), **Employee Name & Designation**, **Desk Number**, **Office Email**, **Office Number** (`phone`), concise **Asset Details Table** (no stacked 11-badge walls), dual **1D Barcode + QR Code**, and signature lines (`Employee Signature`, `IT Admin Signature`), plus a screen-only toggle for full movement history.
   - Updated both authenticated `trackByCode()` and public `trackPublicByToken()` to return `assigned_user_photo`, `assigned_user_phone`, `official_email`, and `assigned_user_employee_id` alongside desk & asset records.
2. **Strict Single-Desk Locking (`assetManagementController.js`, `AssetFormModal.jsx`):**
   - Prevented assets assigned to one Desk from being reassigned directly to another Desk without first being released back to **In Stock**:
     - Added server-side guards in `updateAsset()` (`PUT /api/assets/:id`) and `moveAsset()` (`POST /api/assets/:id/move`) rejecting cross-desk transfers with HTTP `400` (`assignAssetsToDesk()` already enforces free `in_stock` status).
     - Locked Office / Desk / Assigned User controls in `AssetFormModal.jsx` when editing a desk-assigned asset, providing an explicit **`Release to Stock`** action button.
3. **Cohesive Executive UI Across Vendor List, IT Asset & Asset Management (`VendorList.jsx`, `ItProducts.css`):**
   - Unified `VendorList.jsx` with the same compact header toolbar card, `.metric-icon-box` KPI strip, tight filter row, clean single-line `text-nowrap` table cells, and compact purchased product summaries used across `ItProducts.jsx` and `AssetManagementV2.jsx`.

### Modified Files
- `server/controllers/assetManagementController.js` — Added cross-desk assignment lock in `updateAsset()` & `moveAsset()`; added `profile_pic`, `phone`, `employee_id`, and `official_email` fields to `trackByCode()` & `trackPublicByToken()`.
- `client/src/pages/asset-management/v2/modals/AssetFormModal.jsx` — Disabled Office/Desk/User reassignment while an item is locked to a desk and added a `Release to Stock` action button.
- `client/src/pages/PublicAssetTrack.jsx` — Rebuilt into a minimalist print-ready Desk & Asset Verification Sheet with user photo, desk number, office mail, office number, compact asset details table, barcode + QR, signature footer, and screen-only history toggle.
- `client/src/pages/VendorList.jsx` — Aligned page header, KPI strip, filter bar, table rows, and actions with `ItProducts.jsx` and `AssetManagementV2.jsx`.
- `client/src/styles/ItProducts.css` — Added `white-space: nowrap` rule on `.it-products-page .btn`.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **API Lock & Payload Verification (`http://localhost:5000`):**
  - Verified `GET /api/public/assets/track/c59d83a3-ae72-4908-8a8b-86aacd61e997` returned Desk `1` with custodian name, photo, phone, office email, and 5 assigned assets.
  - Verified cross-desk assignment on `SNK-PRD-0105` (assigned to Desk 1) was rejected with HTTP `400` across all 3 endpoints (`POST /api/assets/:id/move`, `PUT /api/assets/:id`, and `POST /api/assets/desks/2/assign-assets`).
- **Checks & Build:**
  - `node --check server/controllers/assetManagementController.js` passed.
  - ESLint (`--max-warnings 0`) passed cleanly (`0` errors, `0` warnings) across `PublicAssetTrack.jsx`, `VendorList.jsx`, `AssetFormModal.jsx`, and `ItProducts.jsx`.
  - `npm.cmd run build` (`vite build`) completed cleanly in `10.44s`.

---

## [2026-12-10 15:40 +06:00] — Add Overall Details Popup Modal for IT Asset, Assets & Stock Tables

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Added a click-anywhere **Overall Details Popup Modal** across **IT Asset** (`/it-assets`) as well as **Assets** and **Stock** tables in `/asset-management`:
1. **IT Asset Overall Details Modal (`ItProducts.jsx`):**
   - Clicking any row, the **`11 Specs` badge**, or the **`View Details` (`fa-eye`)** button opens a full-detail popup showing SKU code, category, status, low-stock alert, brand/model, IMEI, dual **1D Barcode + QR Sticker** (`BarcodeBadge showQr`), 4 summary stat tiles (Stock, Unit Price, Total Value, Purchase Date & Warranty), vendor & audit metadata, specifications/notes, complete **PC Hardware Configuration** grid (all components), and live **Allocated Desk Units** (via `trackAssetOrDeskByCode`) plus quick buttons to **Open Online Tracking Page** or **Edit Asset**.
   - Replaced the inline table spec drawer so all rows in `IT Asset` remain uniformly compact (~60px) while full specs open cleanly in the popup.
2. **Unified Details Popup Trigger in Assets & Stock Tabs (`AssetsTab.jsx`, `StockTab.jsx`):**
   - Clicking any row or the **`fa-eye`** button in `AssetsTab.jsx` and `StockTab.jsx` now opens the **Overall Details Popup (`TrackCodeModal`)** showing full product details, current desk/employee, PC parts, barcode/QR label, and movement trail (while the Edit pencil button continues opening `AssetFormModal`).

### Modified Files
- `client/src/pages/ItProducts.jsx` — Added `openDetailModal()`, `detailItem`/`detailTrack` state, row-click handler, `View Details` (`fa-eye`) action button (visible to all view/manage users), and complete **Overall IT Asset Details Popup** modal.
- `client/src/pages/asset-management/v2/tabs/AssetsTab.jsx` — Updated row click to open `onTrackCode` details popup and added explicit **`fa-eye`** action button.
- `client/src/pages/asset-management/v2/tabs/StockTab.jsx` — Enabled row click & **`fa-eye`** action button on Asset and IT Asset stock rows to inspect full details popup.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Verification:**
  - ESLint (`--max-warnings 0`) passed with `0` errors and `0` warnings across `ItProducts.jsx`, `AssetsTab.jsx`, and `StockTab.jsx`.
  - `npm.cmd run build` (`vite build`) succeeded in `10.77s`.

---

## [2026-12-10 15:38 +06:00] — Standardize Uniform Table Rows, Expandable PC Specs & Compact Barcodes Across IT Asset & Assets

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Fixed uneven row heights, oversized inline barcode cards, and stacked specification pills across the **IT Asset** (`/it-assets`), **Assets**, and **Stock** tables:
1. **Slim Table Barcode Variant (`BarcodeBadge.jsx`, `BarcodeBadge.css`):**
   - Added `variant="table"` (`height={15}`) rendering a borderless slim barcode strip with tight ghost action icons (`Print Barcode + QR Label` and `Open Online Verification Page`), eliminating chunky double-bordered boxes in multi-row tables.
2. **Uniform Compact Rows & Expandable PC Specs (`ItProducts.jsx`, `ItProducts.css`):**
   - Replaced the tall 11-pill stacked hardware spec dump on PC rows with a sleek toggle pill (**`11 Specs`** / **`Hide Specs`**) that expands an organized `.specs-drawer-grid` inline on click while keeping all default table rows symmetrical (~60px height).
   - Tightened header card toolbar, `.metric-icon-box` KPI cards, compact filter row, single-line `date · warranty` formatting, and crisp `tabular-nums` pricing formatting (`formatCurrency` omits `.00` on whole amounts).
3. **Clean Separate `Code` Column & Compact Parts Badge (`AssetsTab.jsx`, `StockTab.jsx`, `AssetManagementV2.css`):**
   - Moved Asset Tracking Code Barcodes (`variant="table"`) into a dedicated first column `Code` in `AssetsTab.jsx` and replaced multi-line inline hardware chips with a clickable **`N Parts`** badge opening `PcConfigModal`.
   - Updated `StockTab.jsx` to use `variant="table"` and applied soft `var(--bs-tertiary-bg)` table header shading consistently.

### Modified Files
- `client/src/components/BarcodeBadge.jsx` & `client/src/styles/BarcodeBadge.css` — Added compact `table` barcode display mode with ghost Print/Online buttons.
- `client/src/pages/ItProducts.jsx` & `client/src/styles/ItProducts.css` — Polished header card, KPI icons, compact filter bar, expandable `PC Specs` drawer per row, and concise 2-line uniform table rows.
- `client/src/pages/asset-management/v2/tabs/AssetsTab.jsx` & `StockTab.jsx` — Separated slim `Code` column, condensed hardware parts into interactive badge opening `PcConfigModal`, and adopted `variant="table"`.
- `client/src/styles/AssetManagementV2.css` — Added soft tinted table headers matching `ItProducts.css`.
- `docs/CHANGES.md` — Recorded this UI organization update.

### Configuration, Migration & Verification Notes
- **Verification:**
  - ESLint (`--max-warnings 0`) passed with `0` errors and `0` warnings across `BarcodeBadge.jsx`, `ItProducts.jsx`, `AssetsTab.jsx`, and `StockTab.jsx`.
  - `npm.cmd run build` (`vite build`) completed cleanly in `8.79s` with zero CSS or build warnings.

---

## [2026-12-10 15:30 +06:00] — Seed Demo / Mock Inventory, Desk Assignments & Tracking Data (Local DB)

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Populated realistic demo/sample data into the local `office_db_backup` database via live authenticated API calls so all features of **IT Asset**, **Vendor List**, **Asset Management** (Desks, Assets, In-Stock vs Booked, PC Config, Mobile IMEI, History), **Barcode/QR Labels**, and **Online Tracking (`/asset-track/:token`)** can be tested end-to-end:
1. **IT Asset Categories, Brands & Vendors:**
   - Added categories (`PC`, `Mobile`, `Monitor`, `Router`, `UPS`), brands (`ASUS`, `Dell`, `Samsung`, `MikroTik`, `APC`, `Logitech`, `HP`), and vendors (`Star Tech & Engineering Ltd`, `Ryans Computers Ltd`, `Global Brand Pvt. Ltd.`).
2. **IT Asset SKUs (`public.it_products`):**
   - `ITP-0001`: `Demo Workstation PC i5-12400` (with full `pc_specs` JSONB + custom Wi-Fi Card; initial Qty `4`, `2` assigned to Desk 1 & Desk 2, `2` In Stock).
   - `ITP-0002`: `Demo Dell 24-inch IPS Monitor` (initial Qty `6`, `2` assigned to Desk 1 + `1` to Desk 2, `3` In Stock).
   - `ITP-0003`: `Demo Samsung Galaxy A55 5G Phone` with IMEI `358942110482915` (initial Qty `3`, `1` assigned to Desk 1, `2` In Stock).
   - `ITP-0004`: `Demo MikroTik hEX Gigabit Router` (Qty `5` In Stock).
   - `ITP-0005`: `Demo APC Back-UPS 1100VA` (initial Qty `4`, `1` assigned to Desk 1, `3` In Stock).
3. **Desk Assignments & Free Stock Registered Assets (`assets`, `asset_components`, `asset_movements`):**
   - Assigned 5 products (`SNK-PRD-0105`–`SNK-PRD-0109`) to **Desk 1** (`SNK-DSK-0001` — Shaikh Azmal Hossain), including `11` synced PC components (`asset_components`), dual monitors, corporate mobile with IMEI, UPS, and movement logs.
   - Assigned 2 products to **Desk 2** (`SNK-DSK-0002` — Md. Sabbir Hossain).
   - Added 2 free `in_stock` assets: `SNK-PRD-0103` (`DEMO-KBD-001` — Logitech MK270 Combo) and `SNK-PRD-0104` (`DEMO-PRT-001` — HP LaserJet Pro M404dn with near-expiry warranty `2026-12-28`).

### Modified Data / Files
- **Database (`office_db_backup` local PostgreSQL):** Seeded sample rows via `/api/it-products`, `/api/assets/desks/:id/assign-assets`, and `/api/assets` (codebase files unchanged).
- `docs/CHANGES.md` — Recorded mock data seeding details and verification.

### Configuration, Migration & Verification Notes
- Verified via live API calls against `http://localhost:5000`:
  - `GET /api/assets/track?code=SNK-DSK-0001` returned `5` assigned assets (`SNK-PRD-0105` with `11` PC components, dual monitors `SNK-PRD-0106`/`SNK-PRD-0107`, mobile `SNK-PRD-0108` with IMEI `358942110482915`, UPS `SNK-PRD-0109`) and `5` movement history rows.
  - Unauthenticated `GET /api/public/assets/track/c59d83a3-ae72-4908-8a8b-86aacd61e997` returned `match_type: desk`, `items: 5`.

---

## [2026-12-10 14:37 +06:00] — Online Barcode & QR Scan Details Page + Live Camera/USB Scanner

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Added complete end-to-end **scan-to-view online details** support so scanning any printed/on-screen QR or 1D barcode opens live Desk, Asset, or IT Product details online:
1. **Non-Enumerable Public UUID Tokens (`public_id`) & Public Tracking API (`assetManagementController.js`, `itProductInit.js`, `publicRoutes.js`):**
   - Added `public_id UUID NOT NULL DEFAULT gen_random_uuid()` and unique indexes on `asset_desks`, `assets`, and `public.it_products` (with automatic idempotent backfill for all existing records).
   - Added rate-limited `GET /api/public/assets/track/:token` (`trackPublicByToken()`) strictly keyed by UUID `public_id` to safely serve online verification details (location/desk, assignee name/designation, availability `in_stock` vs `booked`, IMEI/serial, hardware/PC specs, assigned desk hardware, and movement summary) to smartphone QR scans without exposing private emails or pricing, and without allowing sequential ID enumeration.
   - Enhanced authenticated `GET /api/assets/track?code=...` (`trackByCode()`) to extract tokens/codes from scanned URLs (`.../asset-track/<token>`) and match by `public_id` UUID as well as desk/product codes, serials, IMEIs, and SKUs.
2. **Standalone Online Tracking Page (`/asset-track/:token` & `PublicAssetTrack.jsx`):**
   - Created mobile-responsive online details view supporting both public QR UUID scans (without requiring login) and authenticated internal SKU/barcode lookups (`SNK-DSK-*`, `SNK-PRD-*`, `ITP-*`), with full Desk hardware lists, PC config specs, movement history, Print Verification Sheet, Copy Online Link, and post-login redirect support in `Login.jsx` (`?redirect=...`).
3. **Dual 1D Barcode + QR Code Labels (`BarcodeBadge.jsx`, `BarcodeBadge.css`):**
   - Upgraded `BarcodeBadge` to render companion QR codes (`react-qr-code`) pointing to `${origin}/asset-track/<public_id>` alongside the 1D Code-39 barcode in `card` / `showQr` views and printed stickers, plus a quick **Open Online Page** action button.
4. **Live Camera, Photo & USB Barcode Scanner Modal (`ScanBarcodeModal.jsx`):**
   - Added **Scan** button in `AssetManagementV2.jsx` header and `TrackCodeModal.jsx` launching live `BarcodeDetector` camera scanning, photo/screenshot barcode decoding, USB/Bluetooth hardware scanner capture, and direct online-page launch option.

### Added Files
- `client/src/pages/PublicAssetTrack.jsx` — Standalone mobile/desktop online verification sheet for scanned QR tokens and tracked codes (`/asset-track/:token`, `/asset-track`).
- `client/src/pages/asset-management/v2/modals/ScanBarcodeModal.jsx` — Live webcam/rear-camera (`BarcodeDetector`), uploaded image, and USB barcode gun scanner modal.

### Modified Files
- `server/controllers/assetManagementController.js` — Added `public_id` UUID schema/backfill on `asset_desks` and `assets`, URL/UUID resolution in `trackByCode()`, and rate-limited `trackPublicByToken()`.
- `server/utilities/itProductInit.js` — Added `public_id` UUID column, backfill, and unique index on `public.it_products`.
- `server/routes/publicRoutes.js` — Mounted `GET /api/public/assets/track/:token` under `publicRateLimiter`.
- `client/src/components/BarcodeBadge.jsx` — Integrated companion QR codes (`react-qr-code`), QR+1D printable stickers, `publicId` URL generation, and online detail page shortcut.
- `client/src/styles/BarcodeBadge.css` — Added QR pair and camera scanner reticle/sweep CSS animations.
- `client/src/pages/AssetManagementV2.jsx` — Added header `Scan` button and wired `ScanBarcodeModal`.
- `client/src/pages/asset-management/v2/modals/TrackCodeModal.jsx` — Displayed live QR + Barcode pair (`showQr`), added `Scan` trigger and **Open Online Details Page** footer action.
- `client/src/pages/asset-management/v2/modals/index.js` — Exported `ScanBarcodeModal`.
- `client/src/pages/asset-management/v2/tabs/DesksTab.jsx`, `AssetsTab.jsx`, `StockTab.jsx`, and `client/src/pages/ItProducts.jsx` — Passed `publicId` into `BarcodeBadge` labels.
- `client/src/App.jsx` — Registered `/asset-track` and `/asset-track/:token` routes.
- `client/src/pages/Login.jsx` — Added safe relative `?redirect=` navigation after sign-in.
- `docs/CHANGES.md` & `README.md` — Recorded changes and updated Asset Management verification features.

### Configuration, Migration & Verification Notes
- **Database Migration:** Idempotent startup schema updates verified in `office_db_backup`: `asset_desks` (`31 / 31` `public_id` UUIDs), `assets` (`91 / 91` `public_id` UUIDs), `public.it_products` (`public_id` NOT NULL UUID column & index).
- **Live API Verification (`http://localhost:5000`):**
  - Unauthenticated `GET /api/public/assets/track/c59d83a3-ae72-4908-8a8b-86aacd61e997` returned Desk `SNK-DSK-0001` (`is_public: true`, private `official_email` omitted).
  - Unauthenticated `GET /api/public/assets/track/bf93f731-a25f-426c-80a0-14e231529f8e` returned Product `SNK-PRD-0099` (`is_public: true`, `availability: booked`).
  - Authenticated `GET /api/assets/track?code=http%3A%2F%2Flocalhost%3A5173%2Fasset-track%2Fc59d83a3-ae72-4908-8a8b-86aacd61e997` resolved full Desk details (`emailPresent: true`).
- **Checks & Build:**
  - `node --check` passed on `server/controllers/assetManagementController.js`, `server/routes/publicRoutes.js`, and `server/utilities/itProductInit.js`.
  - ESLint (`--max-warnings 0`) passed cleanly (`0` errors, `0` warnings) across all modified/added page, modal, and component JS/JSX files (note: `client/src/App.jsx` has 3 pre-existing unused catch `e` warnings on lines 18, 22, 24 outside our edits).
  - `npm.cmd run build` (`vite build`) completed in `10.07s` producing `PublicAssetTrack` bundle cleanly.

---

## [2026-12-10 11:33 +06:00] — Enforce Single-Line Alignment Across Cards, Tables & Tracking Modal

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Eliminated multi-line text wrapping across Asset Management cards, tables, headers, badges, buttons, and the tracking modal:
1. **CSS No-Wrap Discipline (`AssetManagementV2.css`):**
   - Added `white-space: nowrap` to `.header-kpi-chip`, `.metric-value`, `.metric-label`, `.tab-btn`, `.table th`, `.badge`, `.btn`, `.desk-number`, `.desk-code-mini`, `.desk-status`, `.desk-stats span`, `.btn-primary-v2`, and `.btn-secondary-v2`.
   - Widened `.desk-grid` minimum card track to `235px` cleanly fitting Desk cards in balanced columns.
2. **Desk Cards & Details Panel (`DesksTab.jsx`):**
   - Moved `deskCode` into the clean bottom bar opposite asset/stock counts so the card top row keeps `Desk X` and `Assigned`/`Open` cleanly on one line.
   - Shortened the right-panel title to **`Desk Details`** with non-wrapping action buttons (`+ Assign Products`, `Edit`), and tightened the 3-metric strip labels (`Assets`, `Stock`, `Issues`).
3. **Full-Width Tracker Metadata (`TrackCodeModal.jsx`):**
   - Moved `.track-kv-grid` below the `.track-hero-top` header/barcode row so all 3 metadata boxes (`Assigned Employee`, `Official Email`, `Assigned Products` / Location & Purchase) span the full modal width instead of wrapping names/designations onto multiple lines inside narrow columns.
4. **Crisp Table Columns (`AssetsTab.jsx`, `StockTab.jsx`, `HistoryTab.jsx`, `ItProducts.jsx`):**
   - Shortened multi-word table headers (`Product`, `Category`, `Assigned To`, `Purchase`, `Warranty`, `Status`, `Condition`, `Actions`) and applied `text-nowrap` on dates, currencies, badges, quantities, and action buttons (including shortening `Book / Assign` to `Assign`).

### Modified Files
- `client/src/styles/AssetManagementV2.css` — Enforced single-line whitespace rules, widened desk grid card width to `235px`, and added `.track-hero-top` stacked hero layout.
- `client/src/pages/asset-management/v2/modals/TrackCodeModal.jsx` — Restructured hero cards so `.track-kv-grid` spans full modal width cleanly.
- `client/src/pages/asset-management/v2/tabs/DesksTab.jsx` — Kept desk card headers, footers, panel headers, and summary labels single-line.
- `client/src/pages/asset-management/v2/tabs/AssetsTab.jsx` — Single-line table headers and `text-nowrap` cells/actions.
- `client/src/pages/asset-management/v2/tabs/StockTab.jsx` — Concise single-line headers, `text-nowrap` quantity/value/action cells, and `Assign` button label.
- `client/src/pages/asset-management/v2/tabs/HistoryTab.jsx` — Concise headers and `text-nowrap` timestamp column.
- `client/src/pages/ItProducts.jsx` — Added `text-nowrap` to category, stock, unit price, vendor/date, status, and actions cells and shortened header `Vendor / Date`.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Verification:**
  - ESLint (`--max-warnings 0`) passed cleanly (`0` errors/warnings) across all modified client JSX files.
  - `npm.cmd run build` (`vite build`) completed cleanly in `8.62s` (`dist/` built with zero warnings).

---

## [2026-12-10 11:18 +06:00] — Streamline Asset Management Layout, Fix Overflow & Declutter UI

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Reorganized and decluttered the **Asset Management** workspace to eliminate redundant headers/KPI rows, repetitive instructional copy, card density, and text overflow:
1. **Compact Executive Header (`AssetManagementV2.jsx`):**
   - Replaced the tall gradient hero + duplicate global 4-card KPI row with a slim single-row header containing inline status chips (`Offices`, `Assets`, `Expiring`, `Low Stock`) and the barcode/code tracker bar, freeing vertical workspace height across every tab.
2. **Clean 3-Row Desk Cards & Balanced Desk Details (`DesksTab.jsx`):**
   - Simplified `.desk-card` items to show Desk number + inline `SNK-DSK-*` code + status badge, initials avatar + truncated employee name, concise role/location line, and asset/stock counters (removed raw email addresses from grid cards).
   - Placed the Desk Barcode side-by-side in the Desk Details hero without duplicating employee titles, removed stretched `h-100` / `min-height: calc(100vh - 120px)` blank void on the sticky detail panel, and enabled wrapping/breaking for long email addresses.
3. **Fix Modal Overflow & Formatting (`TrackCodeModal.jsx`, `AssetManagementV2.css`, `BarcodeBadge.css`):**
   - Replaced raw backticks in the tracker modal subtitle with plain readable text.
   - Added `min-width: 0` and `overflow-wrap: anywhere; word-break: break-word;` on `.track-kv-grid > div` and `.desk-summary-meta-item` so long emails never overflow into adjacent cards.
   - Normalized metric cards and trimmed verbose subtitles across `DashboardTab.jsx`, `AssetsTab.jsx`, `StockTab.jsx`, and `HistoryTab.jsx`.

### Modified Files
- `client/src/pages/AssetManagementV2.jsx` — Converted header to a compact toolbar with inline KPI chips + barcode search bar and removed duplicate global KPI cards.
- `client/src/pages/asset-management/v2/tabs/DesksTab.jsx` — Streamlined desk cards (removed raw emails/filler prose), balanced side-by-side Desk Details hero + barcode, and removed `h-100` empty vertical stretch.
- `client/src/pages/asset-management/v2/modals/TrackCodeModal.jsx` — Removed markdown backticks from subtitle and adjusted hero barcode size.
- `client/src/pages/asset-management/v2/tabs/DashboardTab.jsx` — Standardized compact KPI cards using `.metric-icon-box`.
- `client/src/pages/asset-management/v2/tabs/AssetsTab.jsx` — Standardized compact KPI cards and concise header count pill.
- `client/src/pages/asset-management/v2/tabs/StockTab.jsx` — Consolidated repetitive KPI card markup and simplified header status badges.
- `client/src/pages/asset-management/v2/tabs/HistoryTab.jsx` — Simplified section header with record count badge.
- `client/src/styles/AssetManagementV2.css` — Added inline header KPI chip styles, tightened desk grid spacing, removed forced full-height void on `.desk-detail-panel`, fixed orphaned CSS declaration in `.desk-summary-meta-item`, and added word-wrapping safeguards to `.track-kv-grid`.
- `client/src/styles/BarcodeBadge.css` — Polished alignment and compact sizing for barcode strips and icon actions.
- `docs/CHANGES.md` — Recorded this UI organization update.

### Configuration, Migration & Verification Notes
- **Verification:**
  - ESLint (`--max-warnings 0`) passed with `0` errors/warnings across all modified JS/JSX files.
  - `npm.cmd run build` (`vite build`) succeeded cleanly with zero CSS syntax warnings in `8.44s`.

---

## [2026-12-10 11:10 +06:00] — Asset Management Theme Polish, Desk/Product Barcodes & Code Tracking

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Upgraded the **Asset Management** visual theme and introduced unique scannable barcode codes with end-to-end live tracking across Desks, Assets, Stock, History, and IT Asset:
1. **Auto-Generated Desk & Product Tracking Codes (`assetManagementController.js`):**
   - Added unique `desk_code` (`SNK-DSK-0001`, ...) column + unique partial index to `asset_desks` and automatically backfilled all 31 existing desks as well as newly created desks in `createDesk()`.
   - Added unique `tracking_code` (`SNK-PRD-0001`, ...) column + unique partial index to `assets` and automatically backfilled all 91 existing assets as well as new units created via `createAsset()` and `assignAssetsToDesk()`.
   - Propagated `desk_code` and `tracking_code` into `getMasterData()`, `listAssets()` (searchable & returned), and `listMovements()`.
2. **Code Tracking API (`GET /api/assets/track?code=...`):**
   - Registered `GET /api/assets/track` (before `/:id` routes) handled by `trackByCode()`.
   - Resolves exact and partial matches across **Desk Code** (`SNK-DSK-...`, `Desk N`), **Product Tracking Code** (`SNK-PRD-...`), **Asset Tag**, **Serial Number**, **IMEI Number**, and **IT Asset SKU** (`ITP-...`), returning current assignee, location/desk, availability (`in_stock` vs `booked`), hardware/PC configuration, allocated desk items, and full movement history.
3. **Genuine SVG Code-39 Barcodes & Label Printing (`BarcodeBadge.jsx`, `BarcodeBadge.css`):**
   - Built a dependency-free SVG **Code-39** barcode generator rendering high-contrast scannable barcode strips with copy-to-clipboard, print-ready sticker popup, and click-to-track actions across **Desks** (`desk_code` & assigned product `tracking_code`), **Assets**, **Stock**, **History**, and **IT Asset** (`product_code`).
4. **Refined Asset Management Theme & Tracker Modal (`AssetManagementV2.css`, `AssetManagementV2.jsx`, `TrackCodeModal.jsx`):**
   - Redesigned the page header with an architectural gradient card, eyebrow pill, and an inline **Track Desk / Product Code** lookup bar (`Enter` or `Track`).
   - Upgraded metric cards, frosted segmented pill tab navigation, `.desk-card` (top status accent bar, `SNK-DSK-...` code chip, employee initials avatar badge), and replaced the flat sky-blue desk hero panel with a crisp structured header displaying employee details alongside the printable Desk Barcode sticker.
   - Built `TrackCodeModal.jsx` to inspect tracked desks, products, PC components, availability, and movement timelines, plus an **"Open in Desks Tab"** shortcut.

### Added Files
- `client/src/components/BarcodeBadge.jsx` — Pure React Code-39 SVG barcode renderer with Copy, Print Label, and Track actions.
- `client/src/styles/BarcodeBadge.css` — Light/dark compatible barcode badge, high-contrast strip, and code pill styling.
- `client/src/pages/asset-management/v2/modals/TrackCodeModal.jsx` — Interactive lookup & audit trail modal for Desk Codes, Product Tracking Codes, IT Asset SKUs, Serials, and IMEIs.

### Modified Files
- `server/controllers/assetManagementController.js` — Added `desk_code` / `tracking_code` schema columns, unique indexes, idempotent backfills, auto-generation on insert, search/select propagation, and `trackByCode()`.
- `server/routes/assetManagementRoutes.js` — Registered `GET /api/assets/track` before `/:id` wildcard routes.
- `client/src/services/assetService.js` — Added `trackAssetOrDeskByCode(code)` API helper.
- `client/src/hooks/useAssetData.js` — Added `tracking_code` and `desk_code` to asset search and movement history normalization; cleaned unused catch bindings.
- `client/src/styles/AssetManagementV2.css` — Modernized Asset Management light/dark theme surfaces, desk cards, desk hero header, track bar, `.v2-modal-*`, and `.track-*` timeline UI.
- `client/src/pages/AssetManagementV2.jsx` — Added inline header barcode/code track bar, `TrackCodeModal` integration, and desk focus deep-linking.
- `client/src/pages/asset-management/v2/modals/index.js` — Exported `TrackCodeModal`.
- `client/src/pages/asset-management/v2/tabs/DesksTab.jsx` — Displayed `desk_code` chips, employee avatar initials, printable Desk Barcode in Desk Details, and product tracking barcodes on assigned items.
- `client/src/pages/asset-management/v2/tabs/AssetsTab.jsx` — Displayed scannable product barcodes (`tracking_code`) and clickable `desk_code` pills.
- `client/src/pages/asset-management/v2/tabs/StockTab.jsx` — Displayed barcodes for stock items / products and clickable `desk_code` pills for booked locations.
- `client/src/pages/asset-management/v2/tabs/HistoryTab.jsx` — Displayed clickable tracking & desk code pills and indexed codes in search.
- `client/src/pages/ItProducts.jsx` — Upgraded SKU Code column to render compact printable `BarcodeBadge` for every `ITP-XXXX` item.
- `docs/CHANGES.md` — Recorded this change.
- `README.md` — Updated IT Assets & Procurement summary with Desk/Product Barcode & tracking capabilities.

### Configuration, Migration & Verification Notes
- **Database Migration:** Automatically applied on backend load via `ensureAssetSchema()`:
  - Verified in PostgreSQL `office_db_backup`: `asset_desks` (`31` total, `31` coded with `SNK-DSK-XXXX`) and `assets` (`91` total, `91` coded with `SNK-PRD-XXXX`).
- **Live API Verification:**
  - Authenticated via `POST http://localhost:5000/api/auth/login` (`SN-01`), verified `GET /api/assets/masters` (`desk_code=SNK-DSK-0001`), `GET /api/assets/track?code=SNK-DSK-0001` (`match_type=desk`), and `GET /api/assets/track?code=SNK-PRD-0099` (`match_type=asset`, `availability=booked`, `movements=1`).
- **Syntax, Lint & Build Verification:**
  - `node --check` passed on `server/controllers/assetManagementController.js` and `server/routes/assetManagementRoutes.js`.
  - ESLint (`--max-warnings 0`) passed with 0 errors and 0 warnings across all 10 modified/created JS/JSX files.
  - `npm.cmd run build` (`vite build`) succeeded cleanly in `8.70s`.

---

## [2026-12-10 11:08 +06:00] — Add Full PC Hardware Configuration Support to IT Asset & Sync to Desks

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Added full **PC Hardware Configuration** entry and display inside **IT Asset** (`/it-assets`), with automatic component sync when assigning a PC from IT Asset stock to a Desk:
1. **Dynamic PC Configuration Section (`ItProducts.jsx`):** Whenever `PC` (or Desktop / Computer / Workstation / Server) is selected as the Category in **Add / Edit IT Asset**, a dedicated **PC Full Hardware Configuration** section automatically appears with fields for:
   - **Motherboard**, **Processor (CPU)**, **RAM (Memory)**, **SSD (Primary Storage)**, **HDD (Secondary Storage)**, **Power Supply (PSU)**, **Graphics Card (GPU)**, **Casing / Chassis**, **CPU Cooler**, **OS / Software**, plus **`+ Add Extra Part`** for any additional custom components.
2. **Database & API (`itProductInit.js`, `itProductController.js`):**
   - Added `pc_specs JSONB NULL` to `public.it_products` and seeded default `'PC'` category in `public.it_product_categories`.
   - Validated, stored, searched, and returned `pc_specs` across `GET/POST/PUT /api/it-products` and `GET /api/it-products/vendors/purchases`.
3. **Automatic Sync to Desk `asset_components` (`assetManagementController.js`):**
   - When an IT Asset PC with `pc_specs` is assigned to a Desk via `POST /api/assets/desks/:id/assign-assets`, all configured hardware components (`Motherboard`, `Processor`, `RAM`, `SSD`, `HDD`, `Power Supply (PSU)`, `Graphics Card (GPU)`, `Casing`, `CPU Cooler`, `Operating System`, and custom parts) are automatically inserted into `asset_components` so **Desks** and **Assets** show the full PC specification right away.
4. **Display Everywhere:** Rendered `pc_specs` hardware badges in the **IT Asset** table, **Vendor List** purchase detail modal, **Stock** tab, and **Assign Free Stock Products** modal.

### Modified Files
- `server/utilities/itProductInit.js` — Added `pc_specs JSONB NULL` on `public.it_products` and seeded default `'PC'` category.
- `server/controllers/itProductController.js` — Added `sanitizePcSpecs()` validation, `pc_specs` persistence, search indexing, and vendor purchase list output.
- `server/controllers/assetManagementController.js` — Auto-populated `asset_components` from `it_products.pc_specs` during `assignAssetsToDesk()`.
- `client/src/pages/ItProducts.jsx` — Added dynamic **PC Full Hardware Configuration** section (with Motherboard, CPU, RAM, SSD, HDD, PSU, GPU, Casing, Cooler, OS + custom parts) and PC spec badges in the table.
- `client/src/pages/VendorList.jsx` — Displayed PC configuration badges in vendor purchase history.
- `client/src/pages/asset-management/v2/tabs/StockTab.jsx` — Included PC configuration summary for IT Asset PC stock rows.
- `client/src/pages/asset-management/v2/modals/DeskAssignProductsModal.jsx` — Displayed PC configuration summary in the IT Asset Free Stock selection tab.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Database Migration:** Automatically applied on server reload via `initItProductSchema()` (`pc_specs` JSONB column and `'PC'` category verified in `office_db_backup`).
- **Verification:**
  - `node --check` passed on all modified server files.
  - Verified `/api/it-products` categories (`Mobile, PC`) and PostgreSQL schema (`pc_specs jsonb`, `imei_number character varying`).
  - ESLint (0 errors/warnings) and `vite build` verified.

---

## [2026-12-10 11:02 +06:00] — Restrict Desk Assignment to Free Stock Items Only & Unify Stock Pool

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Aligned the **Desks** and **Stock** assignment flow with inventory-first operations:
1. **Free-Stock-Only Desk Assignment:** Removed inline "new product with price" creation (`+ Add New Products` and `+ Quick New Asset`) from the Desk assignment flow so products are registered in **IT Asset** / **Assets** first and **Desks** strictly assigns free/unassigned items from stock (`Free In-Stock Assets` and `IT Asset Free Stock`).
2. **Backend Validation (`assignAssetsToDesk`):** Removed `new_assets` creation from `POST /api/assets/desks/:id/assign-assets` and added server-side validation rejecting any asset ID that is already booked or not `in_stock`.
3. **Unified Stock Tab (`StockTab.jsx`):** Added remaining free **IT Asset** catalog stock (`it_products` with `quantity > 0`) as **`In Stock`** rows in the **Stock** tab alongside registered `assets` (`In Stock` vs `Booked`) and spare stock items, with direct **Book / Assign** quantity support.

### Modified Files
- `server/controllers/assetManagementController.js` — Removed `new_assets` creation path in `assignAssetsToDesk()` and enforced `in_stock` + unassigned checks before assigning `asset_ids`.
- `client/src/pages/asset-management/v2/modals/DeskAssignProductsModal.jsx` — Simplified to strictly select free stock from **Free In-Stock Assets** (checkbox multi-select) and **IT Asset Free Stock** (quantity allocation).
- `client/src/pages/asset-management/v2/tabs/DesksTab.jsx` — Removed `+ Quick New Asset` creation button and replaced it with `+ Assign from Stock`.
- `client/src/pages/asset-management/v2/tabs/StockTab.jsx` — Included free `it_products` stock rows (`In Stock`) alongside `assets` (`In Stock` vs `Booked`) and enabled direct desk booking from any free pool item.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Verification:** Passed `node --check` on `assetManagementController.js`, zero ESLint errors/warnings on modified files, and clean `vite build`.

---

## [2026-12-10 10:59 +06:00] — Add Multi-Row New Product Entry Inside Desk Assignment Modal

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Extended the **Assign Multiple Products to Desk** modal (`DeskAssignProductsModal.jsx`) and `POST /api/assets/desks/:id/assign-assets` so users can combine **In-Stock Assets**, **IT Asset Catalog**, and a new **`+ Add New Products`** multi-row builder in the same popup (for example, adding a Monitor + Mobile with IMEI simultaneously to a desk in one submit).

### Modified Files
- `server/controllers/assetManagementController.js` — Added `new_assets` array handling in `assignAssetsToDesk()` to create multiple new `assets` rows in one transaction, auto-generate category-prefixed tags, assign them to the desk and occupant, and record `asset_movements` entries.
- `client/src/pages/asset-management/v2/modals/DeskAssignProductsModal.jsx` — Added the **`+ Add New Products`** multi-row tab with **`+ Add Product Row`**, dynamic **IMEI Number** field when a Mobile category is chosen, and combined `Total Selected` counter across all three tabs.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Verification:** Passed `node --check` on `assetManagementController.js`, zero ESLint errors/warnings on `DeskAssignProductsModal.jsx`, and clean `vite build`.

---

## [2026-12-10 10:55 +06:00] — Serial Desk Ordering from 1, Multi-Product Desk Assignment & PC Configuration

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Enhanced **Asset Management V2 → Desks & Assets** (`/asset-management`) per user feedback:
1. **Serial Desk Ordering Starting from 1:** Updated desk sorting in `DesksTab.jsx` to sort strictly by `desk_no` numerically (`1, 2, 3, ..., 13, 13N, ..., 26, 27, 28, 29, 30`) across offices instead of sorting alphabetically by office name first (which previously placed Branch desks `26–28` before `Desk 1`).
2. **Multi-Product Desk Assignment (`+ Assign Products`):** Added a transactional bulk assignment API (`POST /api/assets/desks/:id/assign-assets`) and a multi-select modal (`DeskAssignProductsModal.jsx`) directly inside the **Desks** tab so users can assign multiple products to one desk at once (e.g., 3 monitors + 1 PC + peripherals), either from existing **In-Stock Assets** (`assets`) or from the **IT Asset Catalog** (`it_products`, automatically decrementing catalog stock and creating tracked desk asset records). Also added a 1-click **Release to Stock** action on each assigned desk asset.
3. **PC Configuration View & Management (`PcConfigModal.jsx`):** Included active hardware `components` (`Processor`, `RAM`, `Motherboard`, `Storage`, `GPU`, etc.) in `GET /api/assets`, displayed PC configuration badges directly on PC cards inside **Desks** and **Assets**, and added a **`PC Config`** modal to add/edit hardware specs for any PC asset.

### Added Files
- `client/src/pages/asset-management/v2/modals/DeskAssignProductsModal.jsx` — Multi-select modal for assigning multiple In-Stock assets or IT Asset catalog quantities to a desk.
- `client/src/pages/asset-management/v2/modals/PcConfigModal.jsx` — Modal for inspecting, adding, and editing PC hardware components (`Processor`, `RAM`, `Motherboard`, `Storage`, `GPU`, `PSU`, etc.).

### Modified Files
- `server/controllers/assetManagementController.js` — Embedded active `components` JSON array in `listAssets` and added transactional `assignAssetsToDesk` controller supporting bulk `asset_ids` and `it_product_assignments` with automatic `asset_movements` audit logging.
- `server/routes/assetManagementRoutes.js` — Registered `POST /api/assets/desks/:id/assign-assets` (`assets.manage`).
- `client/src/services/assetService.js` — Added `assignAssetsToDesk(deskId, payload)`.
- `client/src/pages/asset-management/v2/tabs/DesksTab.jsx` — Sorted desks serially starting from `1`, added **`Assign Products`** + **`Quick New Asset`** + **`Release`** actions, and displayed **PC Configuration** specs & **`PC Config`** button on PC cards.
- `client/src/pages/asset-management/v2/tabs/AssetsTab.jsx` — Displayed PC configuration component badges and **`PC Config`** action on PC rows.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Database Migration:** Uses existing `asset_components` and `asset_movements` tables; no manual SQL needed.
- **Verification:**
  - `node --check` passed on modified backend files.
  - Verified `GET /api/assets` returns populated `components` (`PC-DESK30-001` returned 4 active components: Processor, RAM, Motherboard, Storage).
  - ESLint passed with 0 errors and 0 warnings on all modified/added frontend files, and `vite build` completed cleanly.

---

## [2026-12-10 10:48 +06:00] — Polish Asset Management (Desks, Assets, Stock In-Stock/Booked, History) & Add Mobile IMEI Support

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Polished the **Asset Management V2** workspace (`/asset-management`) and extended **IT Asset** (`/it-assets`) + **Asset Management** with **Mobile** & **IMEI Number** support:
1. **IT Asset & Asset Management Mobile + IMEI Support:**
   - Added `imei_number VARCHAR(120) NULL` to both `public.it_products` and `public.assets`.
   - Seeded default `Mobile` category in `public.it_product_categories` and `public.asset_categories`.
   - Dynamically displays the **IMEI Number** input whenever a Mobile/Phone/Smartphone category is selected in either **Add/Edit IT Asset** (`ItProducts.jsx`) or **Add/Edit Asset** (`AssetFormModal.jsx`), and displays `IMEI` in asset tables, search, and **Vendor List** purchase history.
2. **Desks Tab (`DesksTab.jsx`):**
   - Sorted desks numerically (`Desk 1, Desk 2, ...`) and added occupancy filtering (`All`, `Assigned`, `Open`).
   - Selecting any desk displays the assigned employee details (name, designation, department, email) alongside full details of every asset assigned to that desk/employee (asset tag, category, brand/model, serial/IMEI, purchase date, condition, and inline Edit/Reassign button).
3. **Assets Tab (`AssetsTab.jsx` & `useAssetData.js`):**
   - Fixed broken search/status/office/category filtering in `useAssets()`.
   - Displays all registered product items with full hardware details (tag, serial, IMEI, brand/model), assigned employee/desk, vendor, purchase date/price, warranty, availability (`In Stock` vs `Booked`), and condition.
4. **Stock Tab (`StockTab.jsx`):**
   - Unified Stock List combining registered assets and spare stock items with clear availability badges: free/unassigned items show **`In Stock`**, while assigned/in-use items show **`Booked`** (along with who booked them), plus quick **Book / Assign** and **Release (Return to Store)** actions.
5. **History Tab (`HistoryTab.jsx` & `assetManagementController.js`):**
   - Enhanced `asset_movements` (`from_user_id`, `to_user_id`) and `listMovements` query to resolve employee names (`to_employee_name`, `from_employee_name`), desk details, and asset brand/model/serial/IMEI so the **History** tab clearly shows which product was given to which employee & desk.

### Modified Files
- `server/utilities/itProductInit.js` — Added `imei_number` column on `public.it_products` and seeded default `'Mobile'` category.
- `server/controllers/itProductController.js` — Validated, stored, searched, and returned `imei_number` in IT Asset and Vendor Purchase History endpoints.
- `server/controllers/assetManagementController.js` — Added `imei_number` on `assets`, `from_user_id` / `to_user_id` on `asset_movements`, seeded `'Mobile'` in `asset_categories`, sorted desks numerically in `getMasterData`, enriched `listAssets` and `listMovements` with employee/desk/IMEI details, and logged employee/desk transitions on `createAsset`, `updateAsset`, and `moveAsset`.
- `client/src/pages/ItProducts.jsx` — Added dynamic IMEI field when Mobile category is selected and IMEI badge in table.
- `client/src/pages/VendorList.jsx` — Displayed IMEI number in vendor purchase detail table.
- `client/src/hooks/useAssetData.js` — Fixed `useAssets` search/filter behavior, added `isAssetBooked` / `isAssetInStock` helpers, and enriched `useHistory` movement records with employee/location/hardware metadata.
- `client/src/pages/asset-management/v2/modals/AssetFormModal.jsx` — Added dynamic IMEI input when Mobile category is selected.
- `client/src/pages/asset-management/v2/tabs/DesksTab.jsx` — Polished desk grid and detailed employee + assigned asset panel.
- `client/src/pages/asset-management/v2/tabs/AssetsTab.jsx` — Added summary cards, working filters, and full product/assignee detail columns.
- `client/src/pages/asset-management/v2/tabs/StockTab.jsx` — Unified Stock List with `In Stock` vs `Booked` availability badges and quick assign/release workflows.
- `client/src/pages/asset-management/v2/tabs/HistoryTab.jsx` — Table view highlighting product, receiving employee & desk, source, event/reason, and timestamp.
- `client/src/styles/AssetManagementV2.css` — Theme-aware light/dark styling and detailed desk asset card styles.
- `README.md` — Updated Asset Management & IT Asset feature summary.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Database Migration:** Automatically applied on server reload via `initItProductSchema()` and `ensureAssetSchema()` (`imei_number`, `asset_movements.from_user_id/to_user_id`, and `'Mobile'` categories verified in `office_db_backup`).
- **Verification:**
  - `node --check` passed on all modified server files.
  - Verified live `/api/it-products`, `/api/assets/masters`, and `/api/assets/movements` endpoints against `office_db_backup`.
  - ESLint and `vite build` verified with zero errors.

---

## [2026-12-10 10:35 +06:00] — Add Purchase Date, Add Vendor Modal, Polished IT Asset Form & Vendor List Page

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Expanded and polished the **IT Asset** & **Work & Assets** modules per user feedback:
1. **Add Vendor Management in IT Asset:** Added an **`Add Vendor`** button in the IT Asset page header alongside `Add Category` and `Add Brand`, plus an inline `+ Add Vendor` link inside the Add/Edit IT Asset modal and an **Add / Manage Vendors** modal supporting optional phone, email, and address with automatic duplicate prevention.
2. **Purchase Date Support:** Added `purchase_date` (`DATE`) to `public.it_products`, a **Purchase Date** picker in the Add/Edit IT Asset popup (defaulting to today's date when adding a new asset), and Purchase Date display in both the IT Asset table and Vendor Purchase History.
3. **Redesigned Add/Edit IT Asset Popup:** Upgraded the modal layout with an icon-badged header, three structured form sections (*Asset Identification*, *Stock, Pricing & Purchase Details*, *Specifications & Notes*), a live calculated **Total Value** indicator (`Quantity × Unit Price`), clean dropdown placeholders, and vendor filter support.
4. **Vendor List Page (`/vendor-list`) under Work & Assets:** Added a new **Vendor List** sidebar menu item under **Work & Assets** (`sort_order = 63`, gated by `assets.view` / `assets.manage`). The page displays all deduplicated vendors, summary metrics, search & activity filters, vendor Add/Edit/Delete management, and a **Purchased Items** detail modal showing every IT asset purchased from each vendor (code, name, brand/model, category, purchase date, quantity, unit price, total spend, warranty, and status).

### Added Files
- `client/src/pages/VendorList.jsx` — Vendor List & vendor-wise purchase history page.

### Modified Files
- `server/utilities/itProductInit.js` — Added `purchase_date DATE NULL` on `public.it_products`, optional contact columns (`phone`, `email`, `address`, `notes`) on `public.it_product_vendors`, `idx_it_products_purchase_date`, and seeded `Vendor List` (`/vendor-list`) into `public.sidebar_menus` under `Work & Assets`.
- `server/controllers/itProductController.js` — Added `purchase_date` validation & persistence, vendor contact fields, `vendor` filter on `GET /api/it-products`, `updateItVendor` (`PUT /api/it-products/vendors/:id`), and `getVendorPurchaseList` (`GET /api/it-products/vendors/purchases`).
- `server/routes/itProductRoutes.js` — Added `GET /api/it-products/vendors/purchases` and `PUT /api/it-products/vendors/:id`.
- `server/controllers/sidebarController.js` — Permitted `/vendor-list` for `assets.view` / `assets.manage` and added fallback menu entries under `Work & Assets`.
- `client/src/services/itProductService.js` — Added `getVendorPurchaseList` and `updateItVendor`, and extended `createItVendor` to accept optional contact details.
- `client/src/pages/ItProducts.jsx` — Added `Add Vendor` button & modal, `Purchase Date` field & column, vendor filter dropdown, and polished 3-section Add/Edit modal UI.
- `client/src/styles/ItProducts.css` — Added modal polish, section cards, total value pill, and vendor detail modal styles.
- `client/src/components/Sidebar.jsx` — Added client fallback link for `Vendor List` (`/vendor-list`).
- `client/src/routes/routeConfig.js` — Registered `{ path: '/vendor-list', key: 'VendorList' }`.
- `client/src/App.jsx` — Lazy-loaded and registered `VendorList` component.
- `README.md` — Documented Vendor List & purchase tracking (`/vendor-list`).
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Database Migration:** Automatically applied on server reload via `initItProductSchema()` (`purchase_date` column, `it_product_vendors` contact columns, and `sidebar_menus` entry `Vendor List` verified in `office_db_backup`).
- **Verification:**
  - `node --check` passed on all modified server files.
  - Authenticated API checks passed against `http://localhost:5000/api/it-products` and `http://localhost:5000/api/it-products/vendors/purchases`.
  - ESLint check on modified client files and `vite build` verified.

---

## [2026-12-09 14:13 +06:00] — Add Vendor / Supplier Live Suggestions & Duplicate Prevention in IT Asset

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Added live autocomplete suggestions and strict duplicate prevention for the **Vendor / Supplier** input field inside the **IT Asset** Add/Edit modal (`/it-assets`):
- While typing a Vendor / Supplier name, matching saved vendors appear immediately in a keyboard- and mouse-accessible suggestion dropdown.
- Duplicate vendors are prevented at three layers:
  1. **UI Autocomplete & Normalization:** Typing a name that matches an existing vendor (case-insensitive and collapsing extra spaces, e.g., `"ryans  computers"` vs `"Ryans Computers"`) highlights the existing vendor, hides the `+ Add new vendor` option, and snaps to the canonical vendor name on blur/save.
  2. **API Enforcement (`POST /api/it-products/vendors` & asset create/update):** `createItVendor` rejects duplicates with `409 Conflict`, and `resolveOrCreateCanonicalVendor()` reuses the existing canonical vendor name on asset creation/updates without creating duplicate rows.
  3. **Database Unique Constraint:** `idx_it_product_vendors_name_norm` enforces uniqueness on `LOWER(REGEXP_REPLACE(TRIM(name), '\s+', ' ', 'g'))`.

### Modified Files
- `server/utilities/itProductInit.js` — Added `public.it_product_vendors` table, normalized case/whitespace-insensitive unique index `idx_it_product_vendors_name_norm`, and backfill from any existing `public.it_products.vendor` values.
- `server/controllers/itProductController.js` — Added `normalizeSpaces()`, `resolveOrCreateCanonicalVendor()`, `vendors` array in `GET /api/it-products`, and deduplicated vendor CRUD handlers (`listItVendors`, `createItVendor`, `deleteItVendor`).
- `server/routes/itProductRoutes.js` — Registered `/api/it-products/vendors` GET/POST/DELETE routes (`assets.view` / `assets.manage`).
- `client/src/services/itProductService.js` — Added `getItVendors`, `createItVendor`, and `deleteItVendor` helpers.
- `client/src/pages/ItProducts.jsx` — Replaced plain Vendor input with live autocomplete suggestion dropdown supporting keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), quick `+ Add "..." as new vendor` when no match exists, and automatic canonical matching to block duplicate vendor entries.
- `client/src/styles/ItProducts.css` — Added theme-aware styling for `.it-vendor-autocomplete` and `.it-vendor-suggestions`.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Database Migration:** Automatically applied on server reload via `initItProductSchema()` (`public.it_product_vendors` and `idx_it_product_vendors_name_norm` verified in `office_db_backup`).
- **Verification:** Passed `node --check` on backend files, zero ESLint warnings/errors on modified frontend files, and clean `vite build`.

---

## [2026-12-09 14:06 +06:00] — Add Category/Brand Management & Auto-Generated Asset Code in IT Asset

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Enhanced the **IT Asset** module (`/it-assets`) per user requirements:
1. **Asset Name:** Kept as a standard text input.
2. **Asset Code:** Made strictly auto-generated (`ITP-0001`, `ITP-0002`, ...) and read-only in the Add/Edit popup so users never have to type SKU codes manually.
3. **Category & Brand Master Management (`Add Category` & `Add Brand`):** Added dedicated database tables (`public.it_product_categories` and `public.it_product_brands`), REST endpoints, and **Add Category** / **Add Brand** management popups on the IT Asset page (plus quick `+ Add Category` / `+ Add Brand` triggers inside the Add New IT Asset modal).
4. **Category & Brand Dropdowns:** Converted Category (required) and Brand into `<select>` dropdowns populated directly from the saved Categories and Brands, while keeping **Model** as a free-text input and retaining all other fields unchanged. Also added a Brand filter dropdown to the page filter bar.

### Modified Files
- `server/utilities/itProductInit.js` — Added `public.it_product_categories` and `public.it_product_brands` tables with case-insensitive unique indexes on `LOWER(TRIM(name))` and automatic backfill from any existing `public.it_products` rows.
- `server/controllers/itProductController.js` — Added `computeNextAssetCode()` preview, automatic unique `ITP-XXXX` assignment on create (immutable on update), brand query filter on `GET /api/it-products`, and master CRUD handlers (`listItCategories`, `createItCategory`, `deleteItCategory`, `listItBrands`, `createItBrand`, `deleteItBrand`) with in-use deletion protection.
- `server/routes/itProductRoutes.js` — Added `/api/it-products/categories` and `/api/it-products/brands` GET/POST/DELETE routes gated by `assets.view` / `assets.manage`.
- `client/src/services/itProductService.js` — Added API helpers for listing, creating, and deleting IT asset categories and brands.
- `client/src/pages/ItProducts.jsx` — Added **Add Category** and **Add Brand** header buttons & management modals, inline `+ Add Category` / `+ Add Brand` triggers inside the asset form modal, Category & Brand `<select>` dropdowns, Brand list filter, and read-only auto-generated Asset Code display.
- `client/src/styles/ItProducts.css` — Added styling for read-only auto-code field, layered master management modals, and category/brand item lists.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Database Migration:** Automatically applied on server reload via `initItProductSchema()` (`it_products`, `it_product_categories`, and `it_product_brands` verified in `office_db_backup`).
- **Verification:** Passed `node --check` on all backend files and `eslint` check on `ItProducts.jsx` and `itProductService.js` with zero warnings or errors.

---

## [2026-12-09 13:39 +06:00] — Order IT Asset Before Asset Management in Sidebar

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Updated the **Work & Assets** sidebar menu serial order so **IT Asset** (`/it-assets`) appears immediately before **Asset Management** (`/asset-management`) across database-driven menus as well as server and client fallback menus.

### Modified Files
- `server/utilities/itProductInit.js` — Updated `sidebar_menus` initializer to seed `IT Asset` at `sort_order = 61` and automatically place `IT Asset` ahead of `Asset Management` (`61` vs `62`) when `IT Asset` had an equal or higher `sort_order`.
- `server/controllers/sidebarController.js` — Ordered `IT Asset` before `Asset Management` in both the empty-DB Super Admin fallback and RBAC fallback injections (`assets.view` / `assets.manage`).
- `client/src/components/Sidebar.jsx` — Ordered `IT Asset` (`sort_order: 61`) before `Asset Management` (`sort_order: 62`) in client fallback menu construction.
- `docs/CHANGES.md` — Recorded this change.

### Configuration, Migration & Verification Notes
- **Database Migration:** Automatically applied on server reload via `initItProductSchema()`; `sidebar_menus` verified with `IT Asset` (`sort_order = 61`) followed by `Asset Management` (`sort_order = 62`).
- **Verification:** Passed `node --check` on modified backend files and `eslint` check on `Sidebar.jsx`.

---

## [2026-12-09 13:35 +06:00] — Rename IT Product Module to IT Asset

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Renamed the newly added **IT Product** sidebar menu item and page UI under **Work & Assets** to **IT Asset** (`/it-assets`, with `/it-products` retained as a backward-compatible route alias) per user request.

### Modified Files
- `server/utilities/itProductInit.js` — Updated `sidebar_menus` seeding to `menu_name = 'IT Asset'` and `link = '/it-assets'`, and added an idempotent migration updating any existing `/it-products` sidebar row to `IT Asset` (`/it-assets`).
- `server/controllers/sidebarController.js` — Updated `Work & Assets` fallback menu label to `IT Asset` (`/it-assets`) and permission filter to cover both `/it-assets` and `/it-products`.
- `client/src/components/Sidebar.jsx` — Updated client-side fallback menu label and link to `IT Asset` (`/it-assets`).
- `client/src/routes/routeConfig.js` — Added primary route `/it-assets` alongside `/it-products`.
- `client/src/pages/ItProducts.jsx` — Renamed all user-facing headings, summary cards, buttons, modal labels, confirmation dialogs, and toast notifications to **IT Asset**.
- `README.md` — Updated module description to `IT Asset` (`/it-assets`).
- `docs/CHANGES.md` — Added this changelog entry.

### Configuration, Migration & Verification Notes
- **Database Migration:** Automatically applied on server reload via `initItProductSchema()` (`sidebar_menus` entry updated in-place to `IT Asset` / `/it-assets`).
- **Verification:** Verified `sidebar_menus` row in `office_db_backup`, `node --check` on server files, and `eslint` check on modified frontend files.

---

## [2026-12-09 13:30 +06:00] — Add IT Product Module under Work & Assets

- **Git Branch:** `abu-bakkar-work`
- **Author / Session:** Local development (`abu-bakkar-work`)

### Summary & Motivation
Added a full **IT Product** management page (`/it-products`) and REST API (`/api/it-products`) under the **Work & Assets** sidebar module so authorized staff can catalog and track IT hardware, networking equipment, peripherals, software licenses, stock quantities, minimum-stock thresholds, unit pricing, vendor details, and warranty terms.

Access is aligned with **Asset Management** RBAC permissions:
- **View (`GET /api/it-products`, `/it-products` UI & sidebar link):** Super Admin / `all_access` / `assets.view` (`p_assets_view`) / `assets.manage` (`p_assets_manage`).
- **Create / Update / Delete (`POST`, `PUT`, `DELETE /api/it-products`):** Super Admin / `all_access` / `assets.manage` (`p_assets_manage`).

### Added Files
- `server/utilities/itProductInit.js` — Idempotent startup/on-demand PostgreSQL initializer (guarded by `pg_advisory_xact_lock`) creating `public.it_products`, indexes, and seeding the `IT Product` (`/it-products`) row into `public.sidebar_menus` under `Work & Assets` (`sort_order = 62`).
- `server/controllers/itProductController.js` — CRUD controller (`listItProducts`, `getItProductById`, `createItProduct`, `updateItProduct`, `deleteItProduct`) with input validation, auto-generated SKU codes (`ITP-0001`), search/category/status/low-stock filtering, and inventory summary metrics.
- `server/routes/itProductRoutes.js` — Authenticated Express router enforcing `requireAnyPermission(['assets.view', 'assets.manage'])` on reads and `requirePermission('assets.manage')` on mutations.
- `client/src/services/itProductService.js` — Axios API client wrapper for `/api/it-products`.
- `client/src/pages/ItProducts.jsx` — Responsive React page featuring summary metric cards, debounced search, category/status/low-stock filters, product table, Add/Edit modal, SweetAlert2 delete confirmation, and RBAC view/manage gating.
- `client/src/styles/ItProducts.css` — Theme-aware (light/dark mode) styling aligned with `AssetManagementV2`.
- `docs/CHANGES.md` — Project change log tracking all repository modifications.

### Modified Files
- `server/index.js` — Registered `initItProductSchema()` during server startup.
- `server/routes/index.js` — Mounted `/api/it-products` via `itProductRoutes`.
- `server/controllers/sidebarController.js` — Permitted `/it-products` for users holding either `assets.view` or `assets.manage`, and added fallback menu injection under `Work & Assets`.
- `client/src/components/Sidebar.jsx` — Added client-side `Work & Assets` fallback link for `/it-products` when user has asset permissions.
- `client/src/routes/routeConfig.js` — Registered protected route `{ path: '/it-products', key: 'ItProducts' }`.
- `client/src/App.jsx` — Added lazy-loaded `ItProducts` route component.
- `README.md` — Documented IT Product catalog & stock management under *Office Operations, Assets & Procurement*.

### Configuration, Migration & Verification Notes
- **Database Migration:** No manual SQL execution is required. `initItProductSchema()` automatically creates `public.it_products` and seeds `public.sidebar_menus` on server startup.
- **Environment Variables:** None added.
- **Verification Performed:**
  - `node --check` passed on all added and modified backend files.
  - PostgreSQL (`office_db_backup`) verified: `public.it_products` (19 columns + indexes) created and `sidebar_menus` row (`IT Product`, `/it-products`, category `Work & Assets`, `sort_order = 62`) seeded.
  - `cd client && npm run lint && npm run build` passed with exit code `0` (`dist/assets/ItProducts-*.js` built cleanly).
