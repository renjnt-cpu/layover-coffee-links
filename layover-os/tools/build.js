// Packs the app into one HTML file. Usage: node tools/build.js out.html [seed.json]
// seed.json holds private business data: never commit it, or a file built with it, to this public repository.
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..'), [, , out, seed] = process.argv;
if (!out) { console.error('Give an output file.'); process.exit(1); }
const safe = s => s.replace(/<\/script/gi, '<\\/script');
let h = fs.readFileSync(path.join(R, 'index.html'), 'utf8');
h = h.replace(/<link rel="stylesheet" href="([^"]+)">/, (_, f) => '<style>' + fs.readFileSync(path.join(R, f), 'utf8') + '</style>');
if (seed) h = h.replace('<script src="js/util.js">', () => '<script>window.LOS_SEED=' + JSON.stringify(JSON.parse(fs.readFileSync(seed, 'utf8'))).replace(/</g, '\\u003c') + '</script>\n<script src="js/util.js">');
h = h.replace(/<script src="([^"]+)"><\/script>/g, (_, f) => '<script>' + safe(fs.readFileSync(path.join(R, f), 'utf8')) + '</script>');
fs.writeFileSync(out, h); console.log(out, (h.length / 1024).toFixed(0) + ' KB');
