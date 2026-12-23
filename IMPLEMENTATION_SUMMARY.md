# Recipio — Backend Implementation Summary

**Tagline:** Every Purchase. Always Protected.  
**Status:** Local Backend Complete (Database/Supabase intentionally excluded for now)  
**Storage Layer:** IndexedDB (`recipio_local_db`, v1) behind a swappable `RecipioDataAdapter`

---

## 1. Summary of Implemented Modules

### OCR Engine (`src/ocr/`)
- **[`src/ocr/tesseractWorker.ts`](src/ocr/tesseractWorker.ts)**: Lazily initialized singleton **Tesseract.js v7** worker manager with:
  - Serialized promise job queue (prevents concurrent worker race conditions and avoids spawning duplicate workers).
  - Real-time progress listener bridge.
  - Automatic idle termination after 5 minutes to release WASM memory, plus `beforeunload` cleanup.
  - Crash recovery (terminates and cleanly re-initializes if a worker fails).
- **[`src/ocr/ocrPipeline.ts`](src/ocr/ocrPipeline.ts)**: Full 7-stage OCR pipeline for images:
  1. Image acquisition
  2. Image validation (type, MIME, size, binary signature)
  3. Adaptive image preprocessing
  4. OCR execution via managed Tesseract.js worker (auto-falls back to the original image if preprocessing lowers confidence below `62%` or yields `< 25` alphanumeric characters)
  5. Text recognition (text + confidence score)
  6. Post-processing (`cleanOcrText`)
  7. Information extraction (`parseReceiptText`)
- **[`src/ocr/documentProcessor.ts`](src/ocr/documentProcessor.ts)**: Unified entry point routing uploaded files to `pdfProcessor.ts` (PDF) or `ocrPipeline.ts` (JPG, JPEG, PNG, WEBP).

### Image & PDF Processing (`src/processing/`)
- **[`src/processing/imageProcessor.ts`](src/processing/imageProcessor.ts)**:
  - EXIF orientation-aware loading (`createImageBitmap` with `imageOrientation: "from-image"`, with `HTMLImageElement` fallback).
  - Dimension and megapixel safety guards (max `40 MP`, working OCR canvas capped at `2200px`).
  - Quality metric analyzer: mean brightness, contrast standard deviation, Laplacian-variance sharpness proxy (blur detection).
  - Adaptive preprocessing operations (applied based on image metrics or explicit user selection):
    - Resize/upscale normalization
    - BT.601 luminance grayscale conversion (transparent pixels composited on white)
    - Percentile histogram contrast stretching (2nd–98th percentile)
    - 3×3 median denoising
    - Integral-image adaptive local thresholding
    - Projection-profile skew estimation and rotation correction (`-8°` to `+8°`, applied when `|angle| >= 2°`)
  - Compact JPEG thumbnail generation for safe IndexedDB previews.
  - Supported modes: `auto`, `original`, `enhanced`, `high_contrast`.
- **[`src/processing/pdfProcessor.ts`](src/processing/pdfProcessor.ts)**:
  - Built on **PDF.js (`pdfjs-dist` v6)** with Vite's bundled local worker (`pdfjs-dist/build/pdf.worker.min.mjs?url`).
  - **Case A — Text-based PDF:** Extracts embedded vector text directly, reconstructs reading lines by Y-coordinate clustering and X sorting (`reconstructLinesFromPdfTextItems`), and skips OCR completely.
  - **Case B — Scanned PDF:** Renders image-only/low-text pages onto canvas at `2×` scale (clamped to `2200px`) and sends each page through `runOcrOnCanvas`, preserving page numbers and source metadata.
  - **Mixed PDFs:** Evaluated independently per page (`MAX_PDF_PAGES_FOR_TEXT = 50`, `MAX_PDF_PAGES_FOR_OCR = 10`).
  - Handles password-protected, empty, and corrupted PDFs with clear error messages, and properly cleans up via `pdfDoc.cleanup()` and `loadingTask.destroy()`.

### Regex & Information Extraction (`src/extraction/`)
- **[`src/extraction/patterns.ts`](src/extraction/patterns.ts)**: Modular, extensible Regex pattern library covering:
  - Currencies: `INR` (`₹`, `Rs.`, `INR`), `USD` (`$`, `USD`), `EUR` (`€`, `EUR`), `GBP` (`£`, `GBP`).
  - Dates: ISO (`YYYY-MM-DD`), numeric (`DD/MM/YYYY`, `MM/DD/YYYY`, 2-digit years), day-month-year text (`15 Dec 2026`, `15th December 2026`), month-day-year text (`Dec 15, 2026`).
  - Invoice, receipt, order, and bill numbers (with stopword filtering).
  - Total vs. subtotal, tax (`GST`/`CGST`/`SGST`/`IGST`/`VAT`/`Sales Tax`), discount, shipping, cash tendered, and change due line classification.
  - Warranty durations (days, months, years), explicit expiry dates, provider names, and `"no warranty"` markers.
  - Return periods (`X-day return policy`, `"returnable within X days"`), explicit return deadlines, and `"non-returnable"` / `"final sale"` markers.
  - Merchant skip rules, known store hints, line-item table boundaries, and category keyword hints.
- **[`src/extraction/receiptParser.ts`](src/extraction/receiptParser.ts)**:
  - Normalizes text and strips OCR border artifacts cleanly (`cleanOcrText`).
  - Parses Indian lakh grouping (`1,14,900.00`) and European decimal commas (`1.299,50`).
  - Resolves conflicts between date candidates (ignores warranty/return/due dates when picking purchase date) and total candidates (prefers `Grand Total` / `Amount Payable` and cross-checks `Subtotal + Tax - Discount`).
  - Extracts purchased line items when a recognizable item/price row exists.
  - Returns strictly `null` for missing fields (never fabricates receipt values), with per-field confidence scores, `rawText`, `cleanedText`, and warnings.

### Date, Validation & Warranty Engine (`src/utils/`, `src/warranty/`)
- **[`src/utils/dateUtils.ts`](src/utils/dateUtils.ts)**:
  - Timezone-safe `"YYYY-MM-DD"` calendar utilities using real local time (`getTodayISODate`) and UTC epoch-day integer math (avoids IST/PST/DST off-by-one bugs).
  - Leap-year handling and month-end clamping (`2026-01-31 + 1m → 2026-02-28`, `2028-01-31 + 1m → 2028-02-29`).
  - Strict ISO date validation (`isValidISODate`), safe arithmetic (`addDaysSafe`, `addMonthsSafe`, `addYearsSafe`, `diffCalendarDays`), and local timestamp formatting.
- **[`src/utils/validation.ts`](src/utils/validation.ts)**:
  - Validates receipt file size (`25 MB` max), extension, MIME type, and **leading binary magic bytes** (`JPEG`, `PNG`, `WEBP`, `PDF`) to reject empty, unsupported, corrupted, or renamed files.
  - Safe amount parsing (`parseUserAmount`) and warranty duration parsing (`parseWarrantyMonthsInput`).
- **[`src/warranty/warrantyEngine.ts`](src/warranty/warrantyEngine.ts)**:
  - Calculates warranty expiry dates from explicit start date + months/years (or explicit expiry override).
  - Evaluates warranty status (`active`, `expiring_soon` within 14 days, `expired`, `none`), remaining days, overdue days, and coverage progress percentage.
  - Calculates return deadlines from purchase date + return days, and evaluates return eligibility (`open`, `closing_soon` within 2 days, `closed`, `none`).
  - Never assumes a default warranty or return period when absent.
- **[`src/utils/format.ts`](src/utils/format.ts)**:
  - Preserves existing UI formatting helpers while delegating date/warranty/return calculations to `dateUtils.ts` and `warrantyEngine.ts` using real local today (removed hardcoded `DEMO_REFERENCE_DATE`).
  - Added `convertToBaseInr` and `formatNativeAmount` for multi-currency receipts.

### Reminders & Notifications (`src/reminders/`)
- **[`src/reminders/notificationProviders.ts`](src/reminders/notificationProviders.ts)**:
  - Defines `NotificationProvider` interface (`isAvailable`, `getStatus`, `send`).
  - `BrowserNotificationProvider`: Real Web Notifications API integration with permission checks (`granted`, `denied`, `default`, `unsupported`) and browser-level `tag` deduplication.
  - `EmailNotificationProviderStub`: Explicitly reports unavailable in local mode (never fakes email delivery).
  - `BackendReminderSchedulerContract`: Interface documenting future Supabase Edge Functions + Supabase Cron scheduling.
- **[`src/reminders/reminderEngine.ts`](src/reminders/reminderEngine.ts)**:
  - Generates warranty and return-window reminders using configured intervals (`30d`, `7d`, `3d`, `1d`, and custom reminder date).
  - Classifies active reminders into `upcoming` vs. `overdue`.
  - Prevents duplicates with deterministic IDs: `${category}:${purchaseId}:${milestoneKey}:${dueDate}`.
  - Preserves `completed`, `dismissed`, `read`, and `browserNotifiedAt` state across re-syncs.
  - Merges generated reminders into in-app `NotificationItem[]` without overwriting manual/system notifications.

### Local Data Abstraction, Persistence & Analytics (`src/services/`)
- **[`src/services/dataAdapter.ts`](src/services/dataAdapter.ts)**: Defines `RecipioDataAdapter` repository interface so business logic never depends on a specific database implementation.
- **[`src/services/indexedDbAdapter.ts`](src/services/indexedDbAdapter.ts)**: Native IndexedDB implementation (`recipio_local_db` v1) with object stores:
  - `purchases` — structured purchase records
  - `notifications` — in-app notification feed
  - `reminders` — reminder records and dedupe/action state
  - `receipt_files` — actual uploaded receipt image/PDF `Blob`s
  - `kv` — profile, preferences, local auth state, and initialization/migration flags
  - Includes one-time migration from legacy `localStorage` keys and a safe in-memory fallback if IndexedDB is unavailable.
- **[`src/services/storageService.ts`](src/services/storageService.ts)**: Facade exporting `storageService`, `getDataAdapter()`, and `setDataAdapter()` for future Supabase plug-in.
- **[`src/services/analyticsService.ts`](src/services/analyticsService.ts)**: Pure computation module for Dashboard KPIs, upcoming deadlines, category distribution, top vendors, active warranty value, expired count, and missing-warranty count with full empty-state guards.
- **[`src/services/ocrService.ts`](src/services/ocrService.ts)**: Backwards-compatible bridge exporting real OCR/PDF/parser functions (hardcoded template simulation removed).

### Brand Favicons & Browser Tab Identity (`public/`, `index.html`)
- Created official favicon and manifest assets matching `BrandLogo` (`#1a472a` Royal Green rounded square + `#00b571` Lucide `ShieldCheck` path):
  - `public/favicon.svg`
  - `public/favicon.ico` (multi-size 16×16, 32×32, 48×48)
  - `public/favicon-16x16.png`
  - `public/favicon-32x32.png`
  - `public/favicon-48x48.png`
  - `public/apple-touch-icon.png` (180×180)
  - `public/icon-192.png`
  - `public/icon-512.png`
  - `public/site.webmanifest`
- Updated [`index.html`](index.html) title to `Recipio | Every Purchase. Always Protected.` with full favicon, Apple touch icon, theme color (`#1a472a`), and web manifest links.

---

## 2. Frontend Integration Changes

- **[`src/types/recipio.ts`](src/types/recipio.ts)**: Extended types with `ReceiptFileType` (`webp` added), `ExtractedLineItem`, `ReminderRecord`, `ReminderStatus`, `PreprocessMode`, `ImageQualityMetrics`, `ExtractedReceiptData`, `ProcessedPageResult`, `ScanProgressEvent`, `BrowserPermissionState`, and enriched `Purchase` / `OCRResult` fields.
- **[`src/context/AppContext.tsx`](src/context/AppContext.tsx)**: Async IndexedDB hydration with one-time initial seed (`initialized` flag), automatic reminder syncing, optional browser alert dispatch, real receipt `Blob` persistence/downloads, `completeReminder`, `dismissReminder`, `enableBrowserNotifications`, `sendTestBrowserNotification`, `clearAllLocalData`, and `restoreDemoData`.
- **[`src/pages/SmartScanner/SmartScannerPage.tsx`](src/pages/SmartScanner/SmartScannerPage.tsx)**: Clean initial state (no fake pre-loaded receipt), JPG/JPEG/PNG/WEBP/PDF uploads, real Tesseract.js/PDF.js progress & error states, preprocessing selector + `Re-scan` / `Try Original`, expandable Cleaned/Raw OCR text & line-item inspector, multi-page PDF previews, currency selector, blank defaults for missing fields, real Blob saving, and a `Scan Sample PNG` button that renders a real canvas PNG and runs it through the real OCR pipeline.
- **[`src/pages/Dashboard/DashboardPage.tsx`](src/pages/Dashboard/DashboardPage.tsx)**: Uses `analyticsService` and real local today date with empty-state protection for spending chart peak values.
- **[`src/pages/Analytics/AnalyticsPage.tsx`](src/pages/Analytics/AnalyticsPage.tsx)**: Uses `analyticsService` with real local today date and safe empty-state guards.
- **[`src/pages/WarrantyReturns/WarrantyReturnsPage.tsx`](src/pages/WarrantyReturns/WarrantyReturnsPage.tsx)**: Uses `warrantyEngine` to display active, expiring soon, expired (with overdue days), and return-eligibility states.
- **[`src/pages/Notifications/NotificationsPage.tsx`](src/pages/Notifications/NotificationsPage.tsx)**: Displays generated upcoming/overdue reminders with **Complete** and **Dismiss** controls, Browser Notifications permission status + enable/test buttons, and an honest local-mode notice for email alerts.
- **[`src/pages/Settings/SettingsPage.tsx`](src/pages/Settings/SettingsPage.tsx)**: Wired real Browser Notifications toggle, honest email backend note, active storage adapter readout (`IndexedDB`), and **Clear All Receipts** button alongside **Restore Demo Data**.
- **[`src/components/common/AddPurchaseModal.tsx`](src/components/common/AddPurchaseModal.tsx)**: Stops fabricating invoice numbers/warranties/return deadlines, validates uploads including WEBP via magic bytes, and persists attached files to IndexedDB.
- **[`src/components/common/PurchaseDetailDrawer.tsx`](src/components/common/PurchaseDetailDrawer.tsx)**: Loads real stored image/PDF `Blob`s from IndexedDB for preview and download, shows extracted line items and collapsible raw OCR text, displays overdue warranty days, and uses `warrantyEngine`.

*(Note: `ReceiptVaultPage.tsx` already consumed `AppContext` dynamically and now inherits IndexedDB persistence and real Blob downloads automatically.)*

---

## 3. Dependencies Added

- **`pdfjs-dist` (`^6.5.438`)**: Direct PDF embedded text extraction (Case A) and PDF page canvas rendering for OCR (Case B).
- No other packages added (`tesseract.js` `^7.0.0` was already installed; IndexedDB uses a native wrapper).

---

## 4. Verification & Testing Results

- **TypeScript + Production Build (`npm run build`):** Passed (`tsc -b && vite build`, 0 errors). Emitted `dist/assets/pdf.worker.min-*.mjs` and all 9 branding/manifest files into `dist/`.
- **Automated Unit/Integration Tests (`esbuild` + `node:assert`):** **23/23 passed** covering:
  - Date utilities (month-end clamping, leap years, invalid dates, local timezone safety)
  - Warranty & return engine (active, expiring soon, expired + overdue days, missing fields never invented, return window states)
  - File validation & magic bytes (PNG/JPEG/WEBP/PDF pass; empty, `.txt`, and spoofed `.jpg` rejected; INR lakh & EU decimal amounts)
  - Regex parsing across INR, USD, EUR, GBP, multi-item receipts, tax/discount/subtotal/cash-tendered/change disambiguation, multi-date disambiguation, non-returnable/no-warranty phrases, and empty text
  - *Bug caught & fixed:* `cleanOcrText` now trims indentation before stripping margin `|~`^_` noise so indented receipt headers like `| CROMA ELECTRONICS` parse cleanly as `CROMA ELECTRONICS`.
  - PDF embedded text line reconstruction (`reconstructLinesFromPdfTextItems`)
  - Reminder engine (upcoming/overdue generation, idempotent re-run dedupe, persistent dismissed state, system alert preservation)
  - Analytics service empty-state safety (no `NaN`/undefined crashes)
  - IndexedDB adapter fallback CRUD, Blob storage, deletion, and `clearAllData`
- **Static Check:** Confirmed zero remaining references to `simulateOcrExtraction`, `DEMO_REFERENCE_DATE`, `SAMPLE_TEMPLATES`, or `DEFAULT_OCR_RESULT` in `src/`.
- **Preview HTTP Check (`vite preview` on `localhost:4173`):** All favicon/manifest routes and `/` returned HTTP `200` with accurate `Content-Type` headers and `<title>Recipio | Every Purchase. Always Protected.</title>`.
- **Not run automatically:** Live Chrome E2E click-through (WASM Tesseract execution inside Chrome and real browser IndexedDB reload) could not be automated here because the `chrome_devtools` MCP server failed to initialize (`ECONNRESET` / `EPERM` on `npx` cache).

---

## 5. Known Limitations (Local Mode)

- **Browser notifications when closed:** Web Notifications only fire while the Recipio tab is open; background alerts require a hosted scheduler.
- **Email alerts:** Preference toggle only—actual email delivery requires a future backend email service.
- **First-time OCR language data:** Tesseract.js v7 downloads `eng.traineddata` from CDN on first scan and caches it locally in IndexedDB; fully offline first-time scans require self-hosting `eng.traineddata` in `public/`.
- **Severe image distortion:** Heavy perspective skew, inverted photos, or handwritten text may require switching preprocessing mode (`Try Original` / `High Contrast`) or manual edits.
- **Multi-currency totals:** Non-INR receipts preserve exact `originalAmount` + `currency`; aggregate totals convert to base INR using static display rates in `src/utils/format.ts`.

---

## 6. Remaining Work for Future Supabase Integration

1. Create PostgreSQL tables (`purchases`, `reminders`, `notifications`, `profiles`, `preferences`) with Row-Level Security (RLS).
2. Implement `SupabaseDataAdapter` conforming to [`RecipioDataAdapter`](src/services/dataAdapter.ts) and plug it into [`src/services/storageService.ts`](src/services/storageService.ts) via `setDataAdapter(...)`.
3. Replace local `auth` state in `AppContext` and `SignInPage` with Supabase Auth.
4. Move receipt file `Blob` storage from IndexedDB `receipt_files` to a private Supabase Storage bucket with signed URLs.
5. Implement `BackendReminderSchedulerContract` with Supabase Edge Functions + Supabase Cron and a real `EmailNotificationProvider` (e.g., Resend or SMTP).

---

## 7. Quick Local Testing Checklist

1. Run `npm run dev` (or `npm run build` then `npm run preview`) and open it in Chrome.
2. Verify the tab shows the green Recipio shield favicon and title **`Recipio | Every Purchase. Always Protected.`**.
3. Open **Smart Scanner (`/scanner`)** → click **Scan Sample PNG** (or upload JPG/JPEG/PNG/WEBP, digital PDF, or scanned PDF).
4. Inspect progress states, click **Inspect OCR Text** (`Cleaned` / `Raw`), test **Preprocess** modes (**Re-scan** / **Try Original**), and test an invalid upload (e.g., `.txt` renamed to `.jpg`).
5. Review/edit extracted fields and click **Save Purchase**.
6. In **Receipt Vault (`/vault`)**, refresh the page (`F5`) to confirm IndexedDB persistence, then open **View Receipt → Preview** and **Download**.
7. Test **Warranty & Returns (`/warranty`)** calculations and manual date edits.
8. Test **Reminders & Notifications (`/notifications`)**: save intervals, mark **Complete** / **Dismiss**, refresh to verify no duplicate regeneration, and try **Enable Browser Alerts → Send Test Browser Alert**.
9. In **Settings (`/settings`)**, verify the active adapter shows `IndexedDB`, click **Clear All Receipts** to check empty states on **Dashboard** and **Purchase Analytics**, then optionally click **Restore Demo Data**.
