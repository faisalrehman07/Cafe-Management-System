# TASTE OF REBELLIONS — Complete Business Management Platform

Production-oriented integrated platform for **Taste of Rebellions** (*Premium Cafe | Turf | RC Racing | Events*).

## Architecture Overview
- **Frontend (`client/`)**: React 18, TypeScript, Tailwind CSS, React Router v7, Lucide Icons.
  - **Customer Experience**: Public website (`/`), Cafe Menu (`/menu`), Mobile-first QR Table Ordering (`/t/:token`), Turf Booking (`/turf`), RC Car Racing (`/rc-racing`), Events (`/events`), My Bookings (`/my-bookings`), Contact (`/contact`).
  - **Staff & Owner Workspace (`/admin/*`, `/login`)**: Overview Dashboard, Counter POS with real-time WebSocket + sound alerts, Kitchen Display System (KDS) routed by station, Tables & Signed QR Code Generator/Printer, Menu & Draft Verification Queue, Inventory & Recipes, Turf / RC / Events Admin, Business Finance (Daily Accounts, Expenses, Cash Closing, Monthly Reports, PDF & Excel Exports), Invoices & Refunds, Unified Customer CRM, BI Analytics, Staff & RBAC Permissions + Audit Logs, Indian DLT SMS Notifications, and Settings/CMS.
- **Backend (`server/`)**: Node.js, Express, TypeScript, Zod validation, WebSockets (`ws`), `pdfkit` PDF generator, `exceljs` `.xlsx` generator, `qrcode` PNG generator.
- **Database (`server/src/db/`)**: Normalized 35+ table PostgreSQL schema (`001_initial_schema.sql`).
  - Set `DATABASE_URL` in `.env` for external PostgreSQL / Supabase PostgreSQL.
  - Leave `DATABASE_URL` empty for zero-setup local embedded PostgreSQL (`@electric-sql/pglite` persisted to `./data/pgdata`).

---

## Missing External Credentials (Configure When Ready)
The platform runs completely out-of-the-box for all Cafe, QR, POS, KDS, Turf, RC, Events, Inventory, Invoices, Cash/UPI/Card/Bank finance, and PDF/Excel reports. Configure these optional credentials in `.env` when going live:
1. **`DATABASE_URL`** *(Optional for local dev; recommended for production)*: External PostgreSQL / Supabase connection string.
2. **`JWT_SECRET` & `QR_TOKEN_SECRET`**: Generate strong 32+ char random secrets before production deployment.
3. **`MSG91_AUTH_KEY` & `MSG91_SENDER_ID`**: Indian SMS provider credentials + approved DLT Template IDs (configured in **Admin → SMS & Notifications**). Until configured, SMS status is honestly logged as `unconfigured`.
4. **`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`**: Online payment gateway credentials. Until configured, gateway status honestly displays as `unconfigured`.

---

## Quick Start

1. Copy `.env.example` to `.env` and update secrets as needed:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Install dependencies:
   ```powershell
   npm install
   ```
3. Run database migrations & initial seed:
   ```powershell
   npm run migrate
   npm run seed
   ```
4. Start development servers (Backend API on `:4000`, Vite Frontend on `:5173`):
   ```powershell
   npm run dev
   ```
5. Run the automated end-to-end test suite:
   ```powershell
   npm test
   ```

---

## Administrator Setup Guide (First-Time Launch)
1. **Sign In**: Open `/login` with your seeded owner credentials (default from `.env.example`: `owner@tasteofrebellions.in` / `Rebellion@2026` — change immediately after login).
2. **Review & Publish Imported Menu**: Go to **Admin → Menu & Verification**. All initial menu items from the Taste of Rebellions menu are imported as `draft_imported` records so customers do not see unverified items. Review prices/categories, upload food photos, and click **Verify & Publish All Imported Drafts** (or verify individually).
3. **Configure Business Details & Taxes**: Go to **Admin → Settings & CMS** to set your venue address, phone, opening hours, GSTIN (if applicable), GST/service charge percentages, and homepage announcements.
4. **Print Table QR Codes**: Go to **Admin → Tables & QR Codes** to view, download PNGs, or print table QR cards for `T1`–`T8` (or add more tables).
5. **Create Staff Accounts**: Go to **Admin → Staff, Roles & Audit** to create accounts for Counter Staff, Kitchen Staff, Cashier, Turf Operator, RC Operator, Event Coordinator, or Manager.
