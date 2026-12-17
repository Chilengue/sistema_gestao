// tools/translate/ts.cjs — the classic TypeScript API (5.x). The project compiles with TypeScript 7 (native), which has no
// scanner API yet, so this one-off tool uses a 5.x copy (the desktop project's) or a global install.
const path = require('path');
const candidates = [
    path.resolve(__dirname, '../../../gestao-desktop-comercio/node_modules/typescript'),
    path.join(process.env.APPDATA || '', 'npm/node_modules/typescript'),
];
for (const c of candidates) {
    try { const ts = require(c); if (ts.createScanner) { module.exports = ts; return; } } catch { /* next */ }
}
throw new Error('TypeScript 5.x (with the scanner API) not found. Run: npm i -g typescript@5');
