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

## Tests
- `node tests/engine.test.js` – engine/accounting rules (21 tests)
- `node tests/ui.smoke.js` – Playwright smoke test (desktop + mobile)

## Known limits (important)
- Data is stored in **this browser only** (localStorage). Download backups (Settings → Backup & data).
- Roles/permissions/audit are **UI-level**, not backend security. Real authorization, multi-user sync, and tamper-proof audit require a server database (planned phase: Supabase with row-level security).
- PDF export uses the browser's Print → Save as PDF.
- Not built yet: bulk CSV import of sales, per-branch product pricing, partial refunds, supplier price lists.
