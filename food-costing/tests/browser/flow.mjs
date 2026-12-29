import { open } from './lib.mjs'; import fs from 'fs'; import assert from 'assert';
const { b, p, errs, go } = await open('owner'); const say = (m) => console.log('ok ', m), main = () => p.locator('main').innerText(), idle = () => p.waitForTimeout(900);
// ingredient
await go('costing/ingredients'); await p.click('text=Add ingredient or packaging'); await p.getByLabel('Name', { exact: true }).fill('Test chicken'); await p.getByLabel('Purchase price (₱)').fill('200'); await p.getByLabel('Usable yield %').fill('80'); await idle();
assert.match(await main(), /₱0\.25/); say('live unit cost 200/(1000x0.8)=0.25'); await p.click('button:text-is("Add")'); await p.waitForSelector('text=Saved.'); await p.waitForSelector('text=Test chicken'); say('ingredient saved');
// product
await go('costing/products'); await p.click('text=New product'); await p.getByLabel('Name', { exact: true }).fill('Chicken Rice'); await p.getByLabel('Selling price (₱)').fill('100'); await p.click('text=Add line'); await p.getByLabel('Ingredient or sub-recipe').selectOption({ label: 'Test chicken' }); await p.getByLabel('Quantity').fill('120'); await idle();
let t = await main(); assert.match(t, /Total production cost\s*₱30\.00/); assert.match(t, /33\.6% \(target 35/); say('live recipe costing'); await p.screenshot({ path: 'f-product.png', fullPage: true });
await p.click('button:text-is("Add")'); await p.waitForSelector('text=Saved.'); await p.getByPlaceholder('Name or code').fill('Chicken Rice'); await p.click('button:text-is("Chicken Rice")'); await p.waitForSelector('text=Save changes'); await idle(); assert.match(await main(), /₱30\.00/); say('reopened with its recipe');
// price change preview, then save
await go('costing/ingredients'); await p.click('button:text-is("Test chicken")'); await p.waitForSelector('text=Save changes'); await p.getByLabel('Purchase price (₱)').fill('300'); await idle(); assert.match(await main(), /Saving this changes 1 product/); say('impact preview'); await p.screenshot({ path: 'f-ing.png', fullPage: true }); await p.click('text=Save changes'); await p.waitForSelector('text=Saved.');
await go('costing/products'); await p.getByPlaceholder('Name or code').fill('Chicken Rice'); assert.match(await main(), /₱45\.00/); say('product cost followed the ingredient price');
// promo
await go('costing/promos'); await p.click('text=New simulation'); await p.getByLabel('Promotion name').fill('BOGO test'); await p.getByLabel('Product', { exact: true }).selectOption({ label: 'Chicken Rice' }); await p.getByLabel('Channel').selectOption({ label: 'GrabFood' }); await idle(); t = await main(); assert.match(t, /loses money/); say('BOGO on Grab warns of a loss'); await p.screenshot({ path: 'f-promo.png', fullPage: true });
await p.click('button:text-is("Save")'); await p.waitForSelector('text=Promotion saved.'); assert.match(await main(), /BOGO test/); say('promotion saved');
// exports
const dl = async (sel, name) => { const [f] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); await f.saveAs('/tmp/dl-' + name); return fs.statSync('/tmp/dl-' + name).size; };
await go('costing/products'); assert(await dl('button:text-is("Excel")', 'p.xlsx') > 3000); assert(await dl('button:text-is("PDF")', 'p.pdf') > 2000); say('Excel and PDF download');
await go('costing/log'); t = await main(); assert.match(t, /Product costing.*\(PDF\)/); assert.match(t, /purchase price: 200 → 300/); say('exports and price change are in the change log');
// imports: xlsx made by a normal spreadsheet library, with a real date cell
const X = await import('./node_modules/xlsx/xlsx.mjs'); X.set_fs(fs); const mk = (n, rows) => { const w = X.utils.book_new(); X.utils.book_append_sheet(w, X.utils.json_to_sheet(rows), 'S'); X.writeFile(w, '/tmp/' + n); };
mk('sales.xlsx', [{ Date: new Date(Date.UTC(2026, 11, 28)), Branch: 'Layover Pelaez', Channel: 'Walk-in / Dine-in', Product: 'Chicken Rice', Quantity: 3, 'Gross sales': 300, Discount: 30 }]); fs.writeFileSync('/tmp/bad.csv', 'Name,Unit,Purchase price\n"Salt, fine",kg,40\nPepper,bucket,10\n');
await go('costing/import'); await p.setInputFiles('input[type=file]', '/tmp/bad.csv'); await p.waitForSelector('text=1 to fix'); assert.match(await main(), /Unknown unit "bucket"/); assert.equal(await p.locator('text=/^Import \\d+ rows/').count(), 0); say('bad file is explained and cannot be imported');
await p.getByLabel('Import type').selectOption('sales'); await p.setInputFiles('input[type=file]', '/tmp/sales.xlsx'); await p.click('text=Import 1 rows'); await p.waitForSelector('text=Import complete.'); await go('costing/sales'); assert.match(await main(), /Chicken Rice/); say('sales file imported');
// settings
await go('costing/setup'); await p.getByLabel('commission pct').nth(2).fill('30'); await p.click('text=Save settings'); await p.waitForSelector('text=Settings saved.'); await go('costing/channels'); assert.match(await main(), /GrabFood\s+30\.0%/); say('commission is editable');
await go('costing/reports'); for (const k of ['history', 'pricing', 'prices', 'compare']) { await p.getByLabel('Report').selectOption(k); await p.waitForTimeout(400); assert.doesNotMatch(await main(), /undefined|NaN/); } say('all four reports run');
console.log('page errors:', errs); await b.close();
