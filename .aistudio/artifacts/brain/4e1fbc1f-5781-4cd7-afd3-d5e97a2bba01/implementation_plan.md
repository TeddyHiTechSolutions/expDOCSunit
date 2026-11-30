# ExportDocs – International Export Documentation Management System

ExportDocs is a full-stack international trade documentation platform enabling exporters, manufacturers, and trading companies to register master trade entities once and rapidly generate, customize, approve, print, and export A4 Proforma Invoices (PI), Commercial Invoices (CI), and Packing Lists (PL) as production-grade PDFs.

## User Review & Critical Decisions

> [!IMPORTANT]
> **Confirmed Choices & Platform Technical Alignment**: Review the confirmed preferences from our clarification step alongside the platform database and authentication alignment below before proceeding.

- **Pre-Seeded Workspace**: Launches with realistic sample exporter companies, international buyers, HS-coded product catalog items, beneficiary bank accounts, and sample PI/CI/PL documents ready for immediate evaluation.
- **Direct Issuance Default (Optional Approval)**: Documents can be issued directly (`Draft -> Issued`) by default, while an approval workflow (`Draft -> Pending Approval -> Approved -> Issued`) remains configurable and toggleable in System Settings.
- **Default Template Aesthetic — Modern Minimalist Corporate**: Default PI, CI, and PL templates use crisp whitespace, subtle cool-slate dividers, dark navy headers, and Swiss-grid tabular typography across A4 Portrait and Landscape layouts.
- **Global Unified Document Numbering**: Automatic document sequences follow a unified global sequence across all exporter companies (e.g., `PI-2026-0001`, `CI-2026-0001`, `PL-2026-0001`) with configurable format masks and collision prevention.
- **Database & Auth Platform Alignment (Review Notice)**: Your specification requested MySQL + Prisma + JWT authentication. In this runtime environment, managed relational persistence uses **Cloud SQL for PostgreSQL** with **Drizzle ORM** and **Firebase Authentication (Google Sign-In)** for verified identity, paired with server-side RBAC role enforcement and an in-app role/permission matrix (`Super Administrator`, `Administrator`, `Export Manager`, `Export Officer`, `Viewer`). When implementation begins, the environment will prompt once to confirm Cloud SQL provisioning; if Cloud SQL is unavailable or declined, we will fall back cleanly to an embedded relational persistence layer with JWT auth.

---

## 1. Overview & Core Concept

- **What It Does**: Eliminates repetitive trade paperwork by centralizing Exporter Profiles (with logos, stamps, and signatures), International Buyers, Product Catalogs (with HS codes, weights, and customizable units), and Beneficiary Bank Accounts, feeding them into a real-time split-screen Document Studio for generating Proforma Invoices, Commercial Invoices, and Packing Lists.
- **Target Audience / Persona**: Export Managers, Export Officers, Logistics Coordinators, Finance/Compliance Administrators, and Auditors at export-oriented manufacturers and trading firms.
- **Key Value**: Cuts document creation from 45 minutes of spreadsheet editing to under 3 minutes via one-click entity autofill, non-destructive `PI -> CI -> PL` document conversion, automatic line-item and amount-in-words math, immutable issued snapshots, and 1:1 live-preview-to-PDF parity.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Authentication & Workspace Entry**: Authenticated users enter a clean enterprise SaaS workspace with a left navigation rail (`256px`), contextual breadcrumb top bar, and immediate access to the pre-seeded dashboard. Role-based permissions dynamically govern visible actions and backend API access.
2. **Master Data Setup (Once-and-Reuse)**: Users manage Exporter Companies (including logo, stamp, and signature uploads with live preview and delete protection when referenced), Buyers (searchable by company/country with linked document history), Products (searchable by name/SKU/HS code with unit & weight metadata), and Beneficiary Bank Accounts (scoped per company & currency with default toggles).
3. **Dynamic Split-Screen Document Studio**:
   - *Left Panel (Structured Editor)*: Accordion/tabbed workflow for Exporter, Buyer, Document Info, Shipment & Incoterms, Catalog Product Picker (supporting per-document price/description overrides without mutating master records), Financial Adjustments (discounts, freight, insurance, other charges, taxes), Bank Details, Custom Fields/Section Visibility toggles, and Terms/Declarations.
   - *Right Panel (Live A4 Document Preview)*: Updates instantaneously on every keystroke, rendering the selected template (`Modern Minimalist Corporate` by default), company logo, stamp, signature, formatted currency, automatic amount-in-words, and multi-page break indicators.
4. **Document Lifecycle & Conversion**: Users save drafts, submit for optional approval (or issue directly), view full revision history diffs, duplicate documents, and execute one-click non-destructive conversions (`Proforma Invoice -> Commercial Invoice` and `Commercial Invoice -> Packing List`) that carry forward buyer and product details while opening shipment, container, seal, and package-weight fields.
5. **Template Customization, Reports & Settings**: Administrators tailor A4 orientation (Portrait/Landscape), margins, typography, accent colors, logo/stamp placement, repeated multi-page headers, RBAC role-permission matrices, system lookups (currencies, countries, units, Incoterms, payment terms, shipping methods, numbering masks), and exportable PDF/Excel reports.

### Visual Identity & Theme

- **Aesthetic Direction**: Modern Minimalist Corporate — high-clarity Swiss-inspired trade SaaS interface combining authoritative executive navy anchors with crisp white paper surfaces and disciplined hairline dividers.
- **Color Palette & Mood (60-30-10 Distribution)**:
  - *60% Neutral Canvas*: Crisp White (`#FFFFFF`) and Cool Alabaster (`#F8FAFC`) workspace field.
  - *30% Structural Surfaces*: Slate hairline borders (`#E2E8F0`), muted slate secondary text (`#475569`), and subtle table header bands (`#F1F5F9`).
  - *10% Accent Budget*: Dark Navy Blue (`#0F172A`) for primary anchors and document headers, Royal Blue (`#1D4ED8`) for primary interactive CTAs, and Emerald/Teal (`#0D9488`) strictly for verified/issued semantic states paired with explicit text labels.
- **Typography & Hierarchy**:
  - *Display & Navigation*: `Plus Jakarta Sans` (SemiBold 600 / Bold 700) with `text-wrap: balance` on headings.
  - *Body & Form Density*: `DM Sans` (Regular 400 / Medium 500) at `13px–15px` for dense scannability.
  - *Financials, HS Codes & Telemetry*: `JetBrains Mono` with `font-variant-numeric: tabular-nums` across all invoice tables, weights, quantities, and KPI counters.
- **Component Styling & Anti-Slop Discipline**:
  - `shadcn/ui` primitives styled with single-elevation flat bordered surfaces (`1px solid #E2E8F0`), generous whitespace, and zero nested cards-within-cards.
  - Zero-pill metadata discipline: statuses, document types, and dates render as clean unboxed typographic indicators with `·` or `/` separators and accessible text/icon markers rather than floating pill capsules.
  - Strict 3-zone top bar contract (breadcrumb/section context, concise view controls, primary action button) with single-line `whitespace-nowrap` controls.
- **Interactive Feedback & Motion**: Micro-interactions settle within `150ms–200ms` using `cubic-bezier(0.16, 1, 0.3, 1)` on compositor properties (`transform`, `opacity`). Complete loading skeletons, empty states with primary CTAs, confirmation dialogs for destructive/cancellation actions, and non-blocking toast notifications (`sonner`).

---

## 3. Key Product Decisions & Trade-Offs

- **Relational Persistence & ORM Strategy**:
  - *Chosen Approach*: Normalized relational SQL schema managed via Drizzle ORM on Cloud SQL for PostgreSQL (with Firebase Auth verification for API routes), implementing all specified trade tables, foreign keys, soft-deletion flags, transactional sequences, and audit trails.
  - *Why*: Aligns with AI Studio's managed Cloud SQL provisioning (`cloudsql-setup`) while preserving strict relational integrity, decimal precision for multi-currency math, and server-side RBAC enforcement.
  - *Alternatives Considered*: Direct MySQL/Prisma client (unsupported by the managed Cloud SQL connector in this runtime) or browser-only storage (insufficient for multi-user RBAC, audit logs, and server-side PDF rendering).

- **Server-Side A4 PDF Engine with 1:1 Preview Parity**:
  - *Chosen Approach*: Shared declarative document layout schema driving both the React A4 Live Preview component and a server-side PDF generation service (`pdfkit` / structured A4 layout renderer) supporting Portrait (`595.28 × 841.89 pt`) and Landscape (`841.89 × 595.28 pt`), repeated table headers across page breaks, embedded logos/stamps/signatures, page `X of Y` footers, and clean print CSS fallback.
  - *Why*: Guarantees reliable, sharp vector typography, deterministic page breaks for long multi-page product tables, and exact visual consistency between what the exporter edits on screen and the downloaded PDF.
  - *Alternatives Considered*: Client-only `window.print()` or canvas rasterization (`html2canvas`), which produce blurry text, inconsistent browser margins, and broken multi-page table headers.

- **Immutable Issued Document Snapshots**:
  - *Chosen Approach*: Draft documents store live references alongside editable overrides; upon transition to `Pending Approval`, `Approved`, or `Issued`, the server writes an atomic JSON + relational snapshot (`document_revisions` + frozen header/item/bank columns) inside a database transaction.
  - *Why*: Ensures historical customs and banking invoices never silently change if an administrator later updates a company address, product default price, or bank IBAN.
  - *Alternatives Considered*: Live joins to master tables for all documents, which breaks legal auditability of issued trade invoices.

- **Granular RBAC + Configurable Approval Gate**:
  - *Chosen Approach*: Role-permission matrix mapping `Super Administrator`, `Administrator`, `Export Manager`, `Export Officer`, and `Viewer` across modules (`Companies`, `Buyers`, `Products`, `Banks`, `Documents`, `Templates`, `Reports`, `Settings`, `AuditLogs`) and actions (`View`, `Add`, `Edit`, `Delete`, `Approve`, `Reject`, `Print`, `Export`, `Download`, `Manage`), enforced via Express middleware and UI capability guards.
  - *Why*: Meets enterprise trade compliance while honoring your choice of **Direct Issuance by Default** (with optional approval gate toggleable in System Settings).

---

## 4. Technical Architecture & Data Strategy

### System Architecture Diagram

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                         React 19 + TypeScript Frontend                       │
│  ┌──────────────┐  ┌───────────────────────┐  ┌───────────────────────────┐  │
│  │ Auth & RBAC  │  │  Master Data Modules  │  │  Split-Screen Doc Studio  │  │
│  │ Context/Guard│  │ Companies · Buyers    │  │ Left: Dynamic Form Editor │  │
│  │              │  │ Products · Bank Accts │  │ Right: Live A4 Preview    │  │
│  └──────┬───────┘  └───────────┬───────────┘  └─────────────┬─────────────┘  │
│         │                      │                            │                │
│  ┌──────┴──────────────────────┴────────────────────────────┴─────────────┐  │
│  │  Dashboard & Analytics · Document Registry · Templates · Settings      │  │
│  └─────────────────────────────────┬──────────────────────────────────────┘  │
└────────────────────────────────────┼─────────────────────────────────────────┘
                                     │ HTTPS / Bearer Token + JSON / Binary
┌────────────────────────────────────▼─────────────────────────────────────────┐
│                       Node.js + Express.js API Server                        │
│  ┌─────────────────┐  ┌─────────────────────┐  ┌──────────────────────────┐  │
│  │ Auth & RBAC     │  │ Domain Services     │  │ Document & Export Engine │  │
│  │ Middleware      │  │ · Zod Validation    │  │ · A4 PDF Generator       │  │
│  │ · Token Verify  │  │ · Global Sequences  │  │ · PI -> CI -> PL Mapper  │  │
│  │ · Permission    │  │ · Snapshot Freeze   │  │ · Amount-in-Words        │  │
│  │   Enforcement   │  │ · Audit Logger      │  │ · Excel (.xlsx) Reports  │  │
│  └────────┬────────┘  └──────────┬──────────┘  └─────────────┬────────────┘  │
│           └──────────────────────┴───────────────────────────┘               │
│                                  │ Connection Pool (Drizzle ORM)             │
└──────────────────────────────────┼───────────────────────────────────────────┘
                                   ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                  Managed Relational SQL Database + File Store                │
│  Users/Roles/Permissions · Companies/Logos · Buyers · Products/Units         │
│  Bank Accounts · PI / CI / PL & Line Items · Templates · Revisions · Audits  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Core Data Model & Entities

- **Identity & Access (`users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `audit_logs`)**: Users linked to verified auth identities, assigned roles, granular module/action permission overrides, and immutable before/after audit log entries.
- **Master Trade Entities (`companies`, `company_logos`, `buyers`, `products`, `product_categories`, `units`, `countries`, `currencies`, `bank_accounts`)**: Normalized tables with soft-delete flags (`deleted_at`), currency/weight decimals, uploaded image assets (logos, stamps, signatures, product thumbnails), and referential integrity checks preventing deletion of referenced companies.
- **Trade Documents (`proforma_invoices`, `proforma_invoice_items`, `commercial_invoices`, `commercial_invoice_items`, `packing_lists`, `packing_list_items`)**: Store linked master IDs plus per-document snapshot fields (exporter, buyer, bank, shipment/Incoterms, custom headings, custom fields, hidden sections, financial adjustments, total in words, configurable customs declaration for CI, shipping marks/handling remarks for PL) and line-item overrides.
- **Governance & Templates (`document_templates`, `document_revisions`, `document_approvals`, `document_attachments`, `document_sequences`, `system_settings`)**: Store template styling configs (A4 portrait/landscape, margins, font, colors, logo/stamp positions, header/footer), global unified sequence counters with transactional locking, revision snapshots, approval decisions, and system lookup lists (Incoterms 2020, payment terms, shipping methods, tax & date/number formatting).

### Interactive Component & State Mapping

- **Dashboard & Reports View**: Global date range and exporter company filters update KPI cards (`Total Documents`, `PI`, `CI`, `PL`, `Pending Approval`, `Approved`), activity feed, recent documents table, top buyers/products lists, and 7 interactive report tabs with one-click PDF and Excel (`.xlsx`) download handlers.
- **Master Data CRUD Drawers/Pages**: Searchable, sortable tables with country/status filters, detail drawers (including Buyer Document History), validated Zod forms, image upload previews with file-type/size checks, and confirmation dialogs before deactivation or deletion.
- **Document Studio (Create / Edit / Convert)**:
  - Selecting an Exporter, Buyer, or Bank Account populates local draft state without mutating master records; switching Exporter filters default Bank Accounts while retaining manual override capability.
  - Adding catalog products inserts editable line rows; changing quantity, unit price, discount, freight, insurance, or tax recalculates Line Totals, Subtotal, Grand Total, Total Packages, Net/Gross Weight, CBM, and Amount in Words in real time.
  - Toggling optional sections, custom fields, or template layout parameters immediately updates the A4 Live Preview pane.
  - Action bar supports `Save Draft`, `Submit for Approval` / `Issue Document` (per system setting), `Preview PDF`, `Download PDF`, and `Print Document`.
- **Document Registry & Workflow Actions**: Searchable/filterable registry showing Document Number, Type, Exporter, Buyer, Issue Date, Total, Currency, Status, and Creator, wired to `View`, `Edit`, `Duplicate`, `Convert to CI` (on PI), `Convert to PL` (on CI), `Approve`/`Reject`, `Download PDF`, `Print`, `Cancel`, and `Revision History` modal.
- **Settings & RBAC Console**: Tabbed administration for Company & Global Numbering Format, Currencies, Countries, Units, Incoterms, Payment Terms, Shipping Methods, Default Templates, User & Role Assignment, Granular Permission Matrix checkboxes, and searchable Audit Log viewer.

### Security & Verification Strategy

- **Input & Upload Hardening**: Strict Zod schema validation on every API route, parameterized ORM queries preventing SQL injection, MIME/extension + byte-size verification on logo/stamp/signature/product uploads, and sanitized output rendering.
- **Compliance & Disclaimer**: Configurable customs declaration templates with clear UI notice that templates follow standard international trade conventions and exporters should verify country-specific customs or letter-of-credit regulations.
