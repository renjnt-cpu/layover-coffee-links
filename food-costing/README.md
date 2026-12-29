# Food Costing & Profitability (owner only)

An add-on for the existing Layover Club app (`layover-club`) and its Supabase database (`layover-staff-ops`).

| Folder | What it is |
|---|---|
| `sql/` | Three database migrations, run in order. They only add things: a private `costing` schema and `public.cost_*` functions. |
| `app/` | Files to copy over `layover-club`. Only `js/app.js` and `css/app.css` already exist there; `BASE_COMMIT` is the version they were made from. |
| `tests/` | `db.sh` runs the calculation and attack tests on a throwaway local database. `browser/` drives the real screens. |

## How access is locked
1. Costing tables sit in a schema the API does not expose, and no app role has any right on it.
2. The only way in is `public.cost_*`. Each one first checks for the account listed in `costing.owners` **and** an active owner role. A second "owner" added in Staff Ops does not get in.
3. The menu entry appears only after the server says yes. Staff browsers never request costing data.
4. Changes and exports go to a separate, append-only log. The shared `audit_logs` table is readable by managers, so nothing is written there.

To move access to another account, change `costing.owners` in the Supabase SQL editor. No screen can do it.

## How the money is calculated
- Usable quantity = bought × yield % × (1 − wastage %). Loss is applied here and nowhere else.
- Net sales = price − discount − VAT. Gross profit = net sales − (ingredients + packaging + direct labor).
- Contribution = net sales − platform fee − the same product costs. Overhead appears only in total production cost and profit after overhead.
- Food cost % = ingredients ÷ selling price (without VAT). Suggested price = ingredients ÷ target food cost %.
- Sales keep the cost in force on their date. Snapshots cannot be edited.
