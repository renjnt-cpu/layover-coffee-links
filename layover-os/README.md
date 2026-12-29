# LAYOVER Coffee OS

One integrated management platform: **Sales → Products → Costing → Raw materials → COGS → Inventory → Gross profit → OPEX → Net profit → Cash flow → Executive dashboard.**

Open `index.html` (works on GitHub Pages / any static host; no build step).

## Principles
- Transactions and costing records are the only source of truth. Every KPI, summary, report and export is *computed* from them (`js/engine.js`); no manual summary values exist.
- Historical COGS is never rewritten: each sale line stores the costing version that applied on its date. Cost changes create new versions.
- One write path (`Store.commit`) validates permission, EOD lock, rolls back on error and writes the audit trail.
- No financial data is invented. The app starts empty; "Load sample data" is clearly labelled fictional and removable.

## Accounting definitions used
- Net sales = gross − discounts (completed orders only). Void/refunded orders are excluded from sales, COGS and stock usage (refund cash-out is recorded on refund date).
- COGS = recipe cost at sale time (ingredients + wastage % + packaging) + recorded waste/spoilage + stock-count shortages. OPEX allocation is shown only in *Full product cost*.
- P&L is accrual: approved OPEX counted by expense date. Capex is excluded from P&L and shown as investing in cash flow.
- Cash flow is cash-basis (money counts when it moves). Platform sales (Grab/Foodpanda) are receivables until a payout is recorded.
- Shared expenses split across active branches by share of period sales (or equal), overridable per expense.

## Real data and honesty rules
- **POS import** (Sales → Import POS file): `.csv`/`.xlsx` with INV, PRODUCT, QTY, PRICE and DATETIME. Orders already loaded for the branch are skipped; any bad row stops the whole import. Customer names and room numbers are never stored.
- Imported history has no cash record, so it never changes cash on hand, payouts due, or stock before tracking began.
- Gross/net profit show "not ready" until at least 98% of sales have a recipe cost and expenses are recorded.
- Grab/Foodpanda fees are estimated from the rate in Settings. Approving a "Delivery Platform Fees" expense for a month replaces that month's estimate.
- `node tools/build.js out.html [seed.json]` packs everything into one file. **A seed holds private business data: never commit it or a file built with it.**

## Tests
- `node tests/engine.test.js` – engine/accounting rules and POS import
- `node tests/ui.smoke.js` – Playwright smoke test (desktop + mobile)

## Known limits (important)
- Data is stored in **this browser only** (IndexedDB, with localStorage as fallback). Download backups (Settings → Backup & data).
- Roles/permissions/audit are **UI-level**, not backend security. Real authorization, multi-user sync, and tamper-proof audit require a server database (planned phase: Supabase with row-level security).
- PDF export uses the browser's Print → Save as PDF.
- Not built yet: per-branch product pricing, partial refunds, supplier price lists.

## Online version (Owner login)
- `online/biz_001.sql` adds the private storage: tables in schema `biz` that no app role can read, opened only by `biz_load` / `biz_save`, which let in the designated Owner account alone. Every replaced version is kept in `biz.history`.
- `online/index.html` and `online/online.js` run the same screens inside the Layover Club site at `os/`. `tools/publish.sh /path/to/layover-club` copies them there. Apply the SQL before publishing.
- Tests: `tests/online.db.sh` (access attacks on a local database), then `tests/online.ui.mjs` (real screens, two devices, lost connection).
