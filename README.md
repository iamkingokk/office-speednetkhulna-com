# Speed Net Khulna — Office Management & ISP Operations Platform

[![CI](https://github.com/jonyspeednet-alt/office-speednetkhulna-com/actions/workflows/deploy.yml/badge.svg)](https://github.com/jonyspeednet-alt/office-speednetkhulna-com/actions/workflows/deploy.yml)

Full-stack ERP, HR, support ticketing, and channel partner billing platform for **Speed Net Khulna** (`office.speednetkhulna.com` & `partner.speednetkhulna.com`).

---

## 🏗️ Repository Architecture

This repository contains the backend API, web portals, and background workers.

| Directory | Description | Stack / Runtime |
|---|---|---|
| [`server/`](server/) | Core REST API, cron jobs, biometric push receiver, 3CX CDR webhook, PDF/Excel exports, and host-based static serving | Node.js (`>=22.12`), Express 5, PostgreSQL |
| [`client/`](client/) | Internal Office Management SPA (`office.speednetkhulna.com`) | React 18, Vite 5, React Query, Bootstrap 5 |
| [`client-partner/`](client-partner/) | Channel Partner Portal SPA (`partner.speednetkhulna.com`), served by `server/` via host-based routing | React 18, Vite 5, Bootstrap 5 |
| [`whatsapp-worker/`](whatsapp-worker/) | Standalone WhatsApp automation service for approvals and notifications | `whatsapp-web.js`, Puppeteer, Express (`:4010`) |
| [`docs/`](docs/) | Developer documentation | Markdown |

---

## 🚀 Key Modules & Features

### 1. HR, Attendance & Biometric Access
- **Biometric & Door Access:** ZKTeco push integration, biometric PIN management (with masked/admin-reveal controls), Face/Fingerprint attendance verification, and door/device access logs.
- **Attendance & Leave:** Real-time attendance dashboard, personal attendance (`MyAttendance`), monthly attendance sheets & summaries, leave requests, entitlements, leave reports, and an interactive Leave Calendar (`@fullcalendar/react`).
- **HR Document Generators:** Automated generation for Appointment, Promotion, Salary Increment, NOC, Experience, No-Dues, PIP, Department Change, Punishment, Termination, and Employee of the Month/Year certificates.

### 2. Support Tickets, Call Verification & Field Operations
- **Ticket Lifecycle:** Support ticket queue, status transitions, duplicate detection, search, history, and reporting.
- **3CX CDR & Verification:** 3CX call detail record integration (`3cx-cdr-integration`), verification call workflows, and direct ticket creation from verification calls.
- **Field & Network Ops:** Technician support register, route visits, engineer tasks, router tracking, and live sync with the Expo **SpeedNet Technician** mobile app (`POST /api/support/device-token` FCM push on assignment).

### 3. Channel Partner Billing & Reseller Management
- **Reseller & Bandwidth:** Reseller onboarding, profiles, NOC status, bandwidth requests, and client-grouped Bandwidth Report with styled Excel export.
- **Standardized Partner Billing:** Realized vs. deferred commission calculation, service-period vs. billing-period separation, partner advances (single & bulk Excel import), month-end reconciliation & locking, and immutable financial audit logs (`reseller_financial_audit_log_immutable`).
- **Partner Portal (`client-partner/`):** Dedicated portal for channel partners to view commissions, payment history, invoices, and submit new/edit requests.

### 4. Office Operations, Assets & Procurement
- **IT Assets & Procurement:** Asset Management (V1 & V2 with Desk/Asset/In-Stock-vs-Booked/Allocation History views, auto-generated `SNK-DSK-*` & `SNK-PRD-*` Code-39 + QR labels, live camera/USB barcode scanner, public `/asset-track/:token` online verification page, and `/api/assets/track`), IT Asset catalog & stock management (`/it-assets` with Mobile IMEI, full PC specs, and barcodes), Vendor List & purchase tracking (`/vendor-list`), Purchase Orders (Create/View POs), and device handover forms.
- **Internal Workflows:** Office work tracker, implementation approval forms, monthly all-employee meeting minutes, notice management, employee suggestions, and internal phone directory.

### 5. Security, RBAC & Observability
- **Dynamic Access Control:** Database-backed dynamic menus/sidebar, role management, and granular permission overrides.
- **Security Hardening:** JWT authentication, rate limiting, `helmet`, upload magic-byte validation, private upload directory gating, DB SSL verification, and tracked-secrets CI scanning.
- **Logs & Audits:** System logs, billing logs, and immutable audit trails.

---

## 🛠️ Quick Start (Local Development)

### Prerequisites
- **Node.js** `>= 22.12.0`
- **PostgreSQL** (local instance or SSH tunnel to staging/dev DB)
- Environment configuration (see [`docs/SETUP_ENV.md`](docs/SETUP_ENV.md) — never commit `.env` or `secrets/`)

### 1. Start the Backend API
```bash
cd server
npm install
npm run dev          # Starts Express API with --watch (default port 5000)
```

### 2. Start the Office Frontend
```bash
cd client
npm install
npm run dev          # Starts Vite dev server (default port 5173)
```

### 3. Optional Sub-Apps
```bash
# Channel Partner Portal
cd client-partner && npm install && npm run dev

# WhatsApp Worker
cd whatsapp-worker && npm install && npm start

```


---

## 🧪 Testing & Validation

```bash
# Backend security & regression test suite (requires PostgreSQL)
cd server
ATTENDANCE_TEST_DATABASE_URL="postgres://<user>:<pass>@127.0.0.1:5432/<db>" npm test

# Backend syntax check
find server -path '*/node_modules' -prune -o -type f \( -name '*.js' -o -name '*.cjs' \) -print0 | xargs -0 -n1 node --check

# Office client lint & production build
cd client && npm run lint && npm run build

# Partner portal production build
cd client-partner && npm run build
```

---

## Continuous integration

GitHub Actions runs server tests, frontend builds, and secret scanning on pushes and pull requests to `main`.
