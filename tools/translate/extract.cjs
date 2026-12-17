// tools/translate/extract.cjs — lists the Portuguese words used in identifiers, file names and SQL (not in UI messages).
// Usage: node tools/translate/extract.cjs  → tools/translate/words.json { word: count }, most frequent first.
const fs = require('fs');
const path = require('path');
const ts = require('./ts.cjs');
const { BASE, ROOTS, walk, SQL_WORD, sqlNames, splitWords, scanFile } = require('./common.cjs');

// ---------------------------------------------------------------- English vocabulary (library type definitions)
const english = new Set();
const addEnglish = (text) => { for (const m of text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) for (const w of splitWords(m[0])) english.add(w); };
for (const d of ['server/node_modules/@types', 'client/node_modules/@types', 'client/node_modules/react-router/dist', 'client/node_modules/lucide-react/dist'])
    if (fs.existsSync(path.join(BASE, d))) walk(path.join(BASE, d), (f) => { if (f.endsWith('.d.ts')) addEnglish(fs.readFileSync(f, 'utf8')); });
const tsLib = path.dirname(require.resolve('./ts.cjs') && require('./ts.cjs').sys.getExecutingFilePath());
walk(tsLib, (f) => { if (/lib\..*\.d\.ts$/.test(f)) addEnglish(fs.readFileSync(f, 'utf8')); });
for (const w of fs.readFileSync(path.join(__dirname, 'english-extra.txt'), 'utf8').split(/\s+/)) if (w) english.add(w.toLowerCase());

// ---------------------------------------------------------------- scan the project
const counts = new Map();
const add = (w) => { if (w.length < 2 || english.has(w) || /^\d/.test(w)) return; counts.set(w, (counts.get(w) || 0) + 1); };
const addIdent = (id) => splitWords(id).forEach(add);

for (const root of ROOTS) {
    walk(root, (file) => {
        addIdent(path.basename(file).replace(/\.[^.]+$/, '').replace(/[.-]/g, '_'));
        const ext = path.extname(file);
        if (ext === '.sql') {
            for (const m of sqlNames(fs.readFileSync(file, 'utf8')).matchAll(SQL_WORD)) addIdent(m[0]);
            return;
        }
        if (ext !== '.ts' && ext !== '.tsx') return;
        if (file.includes(path.sep + 'i18n' + path.sep)) return;   // UI translations: Portuguese text stays as the key
        const text = fs.readFileSync(file, 'utf8');
        scanFile(ts, text, ext === '.tsx', (id) => addIdent(id), (parts, isSql) => {
            if (!isSql) return;
            for (const p of parts) for (const m of sqlNames(p.text).matchAll(SQL_WORD)) addIdent(m[0]);
        });
    });
}
const sorted = Object.fromEntries([...counts.entries()].sort((a, b) => b[1] - a[1]));
fs.writeFileSync(path.join(__dirname, 'words.json'), JSON.stringify(sorted, null, 0).replace(/,"/g, ',\n"'));
console.log(`${counts.size} Portuguese-candidate words → tools/translate/words.json`);
