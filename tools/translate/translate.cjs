// tools/translate/translate.cjs — translates the project's code from Portuguese to English, in place.
//   · identifiers (variables, functions, properties, JSX props, types) — keeping their style (camel, snake, Pascal, UPPER)
//   · SQL inside string literals (table/column names and aliases; quoted values are data and stay)
//   · file and folder names (and the import paths that point to them); old migration files keep their names
//   · .env keys, package.json script paths
// UI text (JSX text, messages, i18n keys) stays Portuguese. Data values ('concluida', 'numerario', 'admin'…) never change.
// Usage: node tools/translate/translate.cjs [--dry]
const fs = require('fs');
const path = require('path');
const ts = require('./ts.cjs');
const { BASE, ROOTS, walk, SQL_WORD, isSqlLike, splitWords, scanFile } = require('./common.cjs');

const DRY = process.argv.includes('--dry');
const lerPares = (f) => {
    const m = new Map();
    for (const l of fs.readFileSync(path.join(__dirname, f), 'utf8').split(/\r?\n/)) {
        const t = l.trim();
        if (!t || t.startsWith('#')) continue;
        const [pt, en] = t.split(/\s+/);
        if (pt && en) m.set(pt.toLowerCase(), en.toLowerCase());
    }
    return m;
};
const WORDS = lerPares('words.txt');
const COMPOUNDS = lerPares('compounds.txt');
const MAX_COMPOUND = Math.max(...[...COMPOUNDS.keys()].map((k) => k.split('_').length));
const SCHEMA = new Set(fs.readFileSync(path.join(__dirname, 'schema-names.txt'), 'utf8').split(/\r?\n/).filter(Boolean));

// names that are reserved words in PostgreSQL are written between double quotes in SQL (ex.: the login-code column "user")
const PG_RESERVED = new Set(['user', 'order', 'table', 'default', 'check', 'column', 'group', 'limit', 'offset', 'end', 'from', 'to', 'when', 'where', 'all', 'any', 'case', 'do', 'else', 'for', 'in', 'on', 'or', 'then', 'with', 'window', 'unique', 'primary', 'references', 'select', 'only', 'some']);

const RESERVED = new Set(('break case catch class const continue debugger default delete do else enum export extends false finally for function if import in ' +
    'instanceof new null return super switch this throw true try typeof var void while with yield let static implements interface package private protected public await').split(' '));

/** Translate a list of lower-case Portuguese words; returns null if nothing changed. */
function traduzirPalavras(ws) {
    const out = [];
    let mudou = false;
    for (let i = 0; i < ws.length;) {
        let feito = false;
        for (let n = Math.min(MAX_COMPOUND, ws.length - i); n >= 2; n--) {
            const k = ws.slice(i, i + n).join('_');
            if (COMPOUNDS.has(k)) { out.push(...COMPOUNDS.get(k).split('_')); i += n; mudou = true; feito = true; break; }
        }
        if (feito) continue;
        const w = ws[i];
        if (COMPOUNDS.has(w)) { out.push(...COMPOUNDS.get(w).split('_')); mudou = true; }
        else if (WORDS.has(w)) { out.push(...WORDS.get(w).split('_')); mudou = true; }
        else out.push(w);
        i++;
    }
    return mudou ? out : null;
}

/** Identifier → English, same style. Unchanged if no Portuguese word. */
function translateIdent(id) {
    const m = /^([_$]*)(.*?)([_$]*)$/.exec(id);
    const [, pre, core, post] = m;
    if (!core || /^\d/.test(core)) return id;
    const ws = splitWords(core);
    const en = traduzirPalavras(ws);
    if (!en) return id;
    let r;
    if (/^[A-Z0-9_]+$/.test(core) && /[A-Z]/.test(core) && (core.includes('_') || core.length > 1 && ws.length === 1 && core === core.toUpperCase() && core.length > 3))
        r = en.join('_').toUpperCase();                                   // UPPER_SNAKE
    // snake_case — also a lower-case single word that becomes several (caixa → cash_register): the same name in SQL and in code
    else if (core.includes('_') || !/[A-Z]/.test(core)) r = en.join('_');
    else if (/^[A-Z]/.test(core)) r = en.map(cap).join('');               // PascalCase
    else r = en[0] + en.slice(1).map(cap).join('');                       // camelCase
    if (RESERVED.has(r)) r += 'Value';
    return pre + r + post;
}
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);

/** File/folder name: lower-case names use kebab-case; Pascal stays Pascal; "x.routes" parts each translated. */
function translateName(name, isDir) {
    const ext = isDir ? '' : path.extname(name);
    const base = isDir ? name : name.slice(0, -ext.length || undefined);
    const parts = base.split('.').map((p) => {
        if (/^\d/.test(p)) return p;
        const ws = splitWords(p.replace(/-/g, '_'));
        const en = traduzirPalavras(ws);
        if (!en) return p;
        if (/^[A-Z]/.test(p)) return en.map(cap).join('');                 // PascalCase (components, models)
        if (/[a-z][A-Z]/.test(p)) return en[0] + en.slice(1).map(cap).join('');   // camelCase (useData)
        return en.join('-');                                                 // kebab-case
    });
    return parts.join('.') + ext;
}

/** "./modules/vendas/vendas.routes" or "@/shared/utils/formatar" → translated path. */
function translateSpecifier(spec) {
    if (!(spec.startsWith('.') || spec.startsWith('@/'))) return spec;
    return spec.split('/').map((seg) => (seg === '.' || seg === '..' || seg === '@' || seg === '' ? seg : translateName(seg, true))).join('/');
}

/** SQL text: names outside quotes translated. */
function translateSql(sql) {
    let out = '', i = 0;
    while (i < sql.length) {
        if (sql[i] === "'") {   // quoted value: unchanged (data) — unless it is a JSON key (->'key', '{a,b}')
            let j = i + 1;
            while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1;
            const dentro = sql.slice(i + 1, j);
            const chaveJson = /->>?\s*$/.test(sql.slice(Math.max(0, i - 4), i)) && /^[a-z][a-z0-9_]*$/.test(dentro);
            const caminho = /^\{[a-z][a-z0-9_,]*\}$/.test(dentro);
            if (chaveJson) out += `'${translateIdent(dentro)}'`;
            else if (caminho) out += `'{${dentro.slice(1, -1).split(',').map(translateIdent).join(',')}}'`;
            else out += sql.slice(i, j + 1);
            i = j + 1; continue;
        }
        if (sql[i] === '-' && sql[i + 1] === '-') { const j = sql.indexOf('\n', i); const e = j < 0 ? sql.length : j; out += sql.slice(i, e); i = e; continue; }
        const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(sql.slice(i));
        if (m && (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1]))) {
            const w = m[0];
            const en = /^[A-Z_]+$/.test(w) || KEEP.has(w) ? w : translateIdent(w);
            // a translated name that is reserved in PostgreSQL goes between quotes ("user")
            out += en !== w && PG_RESERVED.has(en) && sql[i - 1] !== '"' ? `"${en}"` : en;
            i += w.length; continue;
        }
        out += sql[i++];
    }
    return out;
}

// ---------------------------------------------------------------- data values and CSS classes (never translated)
const VALUES = new Set();
const addValue = (v) => { if (/^[a-z][a-z0-9_]*$/.test(v)) VALUES.add(v); };
/** Quoted values in SQL are data — except JSON keys (config->'recibo'->>'icone', '{recibo}'), which are names. */
const valoresSql = (sql) => { for (const m of sql.matchAll(/(->>?\s*)?'([a-z][a-z0-9_]*)'/g)) if (!m[1]) addValue(m[2]); };
// quoted values in SQL (migrations and code)
const migDir = path.join(BASE, 'server/src/db/migracoes');
const migDirEn = path.join(BASE, 'server/src/db/migrations');
for (const d of [migDir, migDirEn]) if (fs.existsSync(d)) walk(d, (f) => { if (!/010_english/.test(f)) valoresSql(fs.readFileSync(f, 'utf8').replace(/--.*$/gm, '')); });
const CSS = new Set();
walk(path.join(BASE, 'client/src'), (f) => { if (f.endsWith('.css')) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\.([a-z][a-z0-9_-]*)/g)) CSS.add(m[1]); });
// payment methods, statuses, roles, business types… found in the code itself
/** Quoted values in SQL are data — except JSON keys (config->'recibo'->>'icone', '{recibo}'), which are names. */
function recolherValores(sf) {
    const visit = (n) => {
        if (ts.isCallExpression(n) && /\.enum$/.test(n.expression.getText(sf)) && n.arguments[0] && ts.isArrayLiteralExpression(n.arguments[0]))
            for (const e of n.arguments[0].elements) if (ts.isStringLiteral(e)) addValue(e.text);
        if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && isSqlLike(n.text)) valoresSql(n.text);
        if (ts.isTemplateExpression(n)) { const j = [n.head, ...n.templateSpans.map((x) => x.literal)].map((x) => x.text).join(' '); if (isSqlLike(j)) valoresSql(j); }
        ts.forEachChild(n, visit);
    };
    visit(sf);
}

// ---------------------------------------------------------------- collect files
const files = [];
for (const r of ROOTS) if (fs.existsSync(r)) walk(r, (f) => files.push(f));
for (const f of ['configurar.mjs', 'verificar.mjs']) if (fs.existsSync(path.join(BASE, f))) files.push(path.join(BASE, f));
const codeFiles = files.filter((f) => /\.(tsx?|mjs|cjs|js)$/.test(f));
const parsed = new Map();
for (const f of codeFiles) {
    const text = fs.readFileSync(f, 'utf8');
    const kind = f.endsWith('.tsx') ? ts.ScriptKind.TSX : f.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS;
    const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, kind);
    parsed.set(f, { text, sf });
    recolherValores(sf);
}
// a few things are names AND data at the same time; these stay data:
const DATA_EXPLICIT = new Set(['admin', 'gerente', 'operador', 'farmacia', 'ferragem', 'comercio', 'restaurante', 'numerario', 'mpesa', 'emola', 'cartao',
    'transferencia', 'credito', 'sinal', 'troca', 'concluida', 'cancelada', 'aberto', 'fechado', 'aberta', 'paga', 'anulada', 'ativa', 'levantada',
    'expirada', 'individual', 'empresa', 'unidade', 'embalagem', 'reembolso', 'entrada', 'ajuste', 'venda', 'perda', 'reserva', 'compra',
    'devolucao', 'cancelamento', 'sangria', 'suprimento', 'recebimento', 'pagamento', 'pago', 'prazo', 'incluido', 'acrescido', 'padrao', 'vd',
    'novo', 'preparacao', 'pronto', 'entregue', 'cancelado', 'mesa', 'levar', 'online', 'balcao', 'teste', 'basico', 'profissional', 'empresarial',
    'topo', 'centro', 'antes', 'rodape', 'esquerda', 'direita', 'claro', 'escuro', 'auto', 'encomendada', 'recebida', 'convertido', 'expirado',
    'pendente', 'confirmado', 'rejeitado', 'aberto', 'respondido', 'fechado', 'computador', 'telemovel', 'tablet', 'ok', 'aviso', 'erro', 'info', 'gestao_inquilino', 'todas', 'todos']);
for (const v of DATA_EXPLICIT) VALUES.add(v);
// table/column names written between quotes in old migrations are NAMES, not data; "empresa" (a purchase type) is mostly the company object
for (const v of [...VALUES]) if ((SCHEMA.has(v) && !DATA_EXPLICIT.has(v)) || v === 'empresa') VALUES.delete(v);
/** Both a column and a data value (ex.: "mesa"): kept as is everywhere, so SQL, rows and values always match. */
const KEEP = new Set([...DATA_EXPLICIT].filter((v) => SCHEMA.has(v) && v !== 'empresa'));
KEEP.add('gestao_inquilino'); KEEP.add('gestao_app');   // database roles

// identifiers that belong to libraries (never renamed even if they look Portuguese)
const LIB_PROPS = new Set(['preprocess', 'refine', 'data']);   // zod, axios response .data
const DOM_NAMES = new Set(['getImageData', 'putImageData', 'createImageData', 'toDataURL', 'characterData', 'dataset', 'dataTransfer', 'clipboardData']);
/** A piece of SQL without keywords (a column list 'c.id, c.empresa_id, …' or a condition 'v.estado = …'). */
const isSqlFrag = (s) => [...s.matchAll(/\b[a-z]{1,3}\.([a-z_]+)\b/g)].some((m) => SCHEMA.has(m[1]) && m[1].length > 2) && !/[À-ú]/.test(s);
const isLibDataFile = (f) => /services[\\/]api[\\/]/.test(f);

// ---------------------------------------------------------------- translate each file's text
const report = { files: 0, idents: 0, sql: 0, strings: 0, renamed: [] };
const isPropertyName = (n) => (ts.isPropertyAssignment(n.parent) && n.parent.name === n) || (ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)
    || (ts.isPropertySignature(n.parent) && n.parent.name === n) || (ts.isBindingElement(n.parent) && n.parent.propertyName === n)
    || (ts.isShorthandPropertyAssignment(n.parent) && n.parent.name === n) || (ts.isMethodDeclaration(n.parent) && n.parent.name === n)
    || (ts.isPropertyDeclaration(n.parent) && n.parent.name === n) || (ts.isQualifiedName(n.parent) && n.parent.right === n)
    || (ts.isJsxAttribute(n.parent) && n.parent.name === n);

function translateFile(f) {
    const { text, sf } = parsed.get(f);
    const edits = [];
    const libData = isLibDataFile(f);
    const legacyFile = /rotas-antigas/.test(f);   // old Portuguese addresses → new ones: the keys must stay Portuguese
    // names imported from packages (sequelize's DataTypes, zod…) are never renamed in this file
    const externos = new Set();
    for (const st of sf.statements) {
        if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && !/^(\.|@\/)/.test(st.moduleSpecifier.text) && st.importClause) {
            const c = st.importClause;
            if (c.name) externos.add(c.name.text);
            if (c.namedBindings && ts.isNamedImports(c.namedBindings)) for (const e of c.namedBindings.elements) externos.add(e.name.text);
            if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) externos.add(c.namedBindings.name.text);
        }
    }
    // a CSS class only when written inside className={…} (or classList)
    const inClassName = (n) => { for (let p = n.parent; p && !ts.isSourceFile(p); p = p.parent) { if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(p.operatorToken.kind)) return false; if (ts.isJsxAttribute(p)) return p.name.getText(sf) === 'className'; if (ts.isPropertyAccessExpression(p) && p.name.text === 'classList') return true; } return false; };
    const visit = (n) => {
        if (ts.isIdentifier(n)) {
            const t = n.text;
            if (externos.has(t) || DOM_NAMES.has(t)) return;
            const pp = n.parent;
            if ((ts.isJsxOpeningElement(pp) || ts.isJsxSelfClosingElement(pp) || ts.isJsxClosingElement(pp)) && pp.tagName === n && /^[a-z]/.test(t)) return;
            if (t === 'empresa' && ts.isPropertyAssignment(pp) && pp.name === n && ts.isObjectLiteralExpression(pp.parent) && (ts.isStringLiteralLike(pp.initializer) || ts.isNumericLiteral(pp.initializer))
                && pp.parent.properties.length > 1 && pp.parent.properties.every((q) => q === pp || (q.name && ts.isIdentifier(q.name) && VALUES.has(q.name.text)))) return;
            if (t === 'empresa' && ts.isPropertyAccessExpression(pp) && pp.name === n && ts.isIdentifier(pp.expression) && /^[A-Z_]+$/.test(pp.expression.text)) return;
            if (LIB_PROPS.has(t) && (libData || t !== 'data')) return;
            // shorthand { pago } / const { pago } = x with a DATA-valued name: the key stays, the variable is translated
            if ((ts.isShorthandPropertyAssignment(n.parent) && n.parent.name === n) || (ts.isBindingElement(n.parent) && !n.parent.propertyName && n.parent.name === n && ts.isObjectBindingPattern(n.parent.parent))) {
                const en = translateIdent(t);
                if (VALUES.has(t) && en !== t) { edits.push([n.getStart(sf), n.end, `${t}: ${en}`]); report.idents++; return; }
            }
            // object keys / property names that are DATA values (FORMAS.numerario, TERMOS.farmacia…) stay
            if (VALUES.has(t) && isPropertyName(n)) return;
            const en = translateIdent(t);
            if (en !== t) { edits.push([n.getStart(sf), n.end, en]); report.idents++; }
            return;
        }
        if (ts.isJsxText(n)) return;
        if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
            const st = n.getStart(sf), raw = text.slice(st + 1, n.end - 1);
            const p = n.parent;
            const isModule = (ts.isImportDeclaration(p) || ts.isExportDeclaration(p)) && p.moduleSpecifier === n
                || (ts.isCallExpression(p) && (p.expression.kind === ts.SyntaxKind.ImportKeyword || p.expression.getText(sf) === 'require'))
                || (ts.isImportTypeNode?.(p.parent) || false);
            let novo = raw;
            if (isModule) novo = translateSpecifier(raw);
            else if (legacyFile || DOM_NAMES.has(raw)) novo = raw;
            else if (isSqlLike(raw) || isSqlFrag(raw)) { novo = translateSql(raw); if (novo !== raw) report.sql++; }
            else if (/^[a-z][a-z0-9_]*$/.test(raw) || /^[a-z]+[A-Z][a-zA-Z0-9]*$/.test(raw)) {
                // a field name passed as text (f.mudar('telefone'), Sequelize attributes, order by…), never a data value or a CSS class
                const typeIndex = ts.isLiteralTypeNode(p) && ts.isIndexedAccessTypeNode(p.parent) && p.parent.indexType === p;   // Page['empresa'] is a field
                if (typeIndex || (!VALUES.has(raw) && raw !== 'empresa' && !(CSS.has(raw) && inClassName(n)))) novo = translateIdent(raw);
            } else if (/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(raw)) {
                novo = raw.split('.').map(translateIdent).join('.');   // field paths: 'empresa.telefone'
            } else if (/[?&][a-z_]+=/.test(raw)) {
                novo = raw.replace(/([?&])([a-z_]+)=/g, (_, s, k) => s + translateIdent(k) + '=');   // query strings
            }
            if (novo !== raw) { edits.push([st + 1, n.end - 1, novo]); report.strings++; }
            return;
        }
        if (ts.isTemplateExpression(n)) {
            const parts = [n.head, ...n.templateSpans.map((s) => s.literal)];
            const joined = parts.map((p) => p.text).join(' ');
            if (isSqlLike(joined) || isSqlFrag(joined)) {
                for (const p of parts) {
                    const st = p.getStart(sf), tail = ts.isTemplateTail(p) || ts.isTemplateMiddle(p) ? 0 : 0;
                    void tail;
                    const s0 = st + 1, e0 = p.end - (ts.isTemplateTail(p) ? 1 : 2);
                    const raw = text.slice(s0, e0);
                    const novo = translateSql(raw);
                    if (novo !== raw) { edits.push([s0, e0, novo]); report.sql++; }
                }
            } else if (parts.some((p) => /[?&][a-z_]+=/.test(p.text))) {
                for (const p of parts) {
                    const s0 = p.getStart(sf) + 1, e0 = p.end - (ts.isTemplateTail(p) ? 1 : 2);
                    const raw = text.slice(s0, e0);
                    const novo = raw.replace(/([?&])([a-z_]+)=/g, (_, s, k) => s + translateIdent(k) + '=');
                    if (novo !== raw) edits.push([s0, e0, novo]);
                }
            }
            for (const s of n.templateSpans) visit(s.expression);
            return;
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    edits.sort((a, b) => b[0] - a[0]);
    let out = text;
    for (const [s, e, v] of edits) out = out.slice(0, s) + v + out.slice(e);
    return out;
}

// ---------------------------------------------------------------- run
module.exports = { translateIdent, translateSql, translateName, VALUES, KEEP, PG_RESERVED };
if (require.main === module) main();
function main() {
const newTexts = new Map();
for (const f of codeFiles) { newTexts.set(f, translateFile(f)); report.files++; }

// new paths (folders and files); migration .sql files keep their names (recorded in the database)
function newPath(f) {
    const root = ROOTS.find((r) => f.startsWith(r + path.sep));
    if (!root) return f;
    const rel = path.relative(root, f).split(path.sep);
    const out = rel.map((seg, i) => {
        const last = i === rel.length - 1;
        if (last && seg.endsWith('.sql')) return seg;
        if (last && /^(index|main|App)\.(tsx?)$/.test(seg)) return seg;
        return translateName(seg, !last);
    });
    return path.join(root, ...out);
}

if (DRY) {
    const ren = files.map((f) => [f, newPath(f)]).filter(([a, b]) => a !== b);
    console.log(JSON.stringify({ ...report, renamed: ren.length }, null, 1));
    for (const [a, b] of ren.slice(0, 400)) console.log(path.relative(BASE, a), '→', path.relative(BASE, b));
    process.exit(0);
}

// write: new texts at the new paths, then remove the old files
for (const f of files) {
    const np = newPath(f);
    const content = newTexts.has(f) ? newTexts.get(f) : fs.readFileSync(f);
    fs.mkdirSync(path.dirname(np), { recursive: true });
    fs.writeFileSync(np + '.novo', content);
}
for (const f of files) { if (newPath(f) !== f) fs.rmSync(f); }
const moveFile = (a, b) => { for (let i = 0; ; i++) { try { fs.renameSync(a, b); return; } catch (e) {
    if (i >= 20) { fs.copyFileSync(a, b); fs.rmSync(a); return; } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150); } } };
for (const f of files) { const np = newPath(f); moveFile(np + '.novo', np); if (np !== f) report.renamed.push(path.relative(BASE, np)); }
// remove empty folders left behind
const limpar = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) limpar(path.join(d, e.name)); if (!fs.readdirSync(d).length) fs.rmdirSync(d); };
for (const r of ROOTS) limpar(r);

// .env keys and package.json paths
for (const envFile of ['.env', '.env.example']) {
    const p = path.join(BASE, envFile);
    if (!fs.existsSync(p)) continue;
    const t = fs.readFileSync(p, 'utf8').replace(/^(\s*#?\s*)([A-Z][A-Z0-9_]*)=/gm, (m, pre, k) => pre + translateIdent(k) + '=');
    fs.writeFileSync(p, t);
}
for (const pj of ['package.json', 'server/package.json', 'client/package.json']) {
    const p = path.join(BASE, pj);
    const t = fs.readFileSync(p, 'utf8').replace(/\b((?:src|scripts)\/[A-Za-z0-9_./-]+)/g, (m) => m.split('/').map((s, i, a) => (i === 0 ? s : s.endsWith('.sql') ? s : translateName(s, i < a.length - 1 || !/\.\w+$/.test(s)))).join('/'));
    fs.writeFileSync(p, t);
}
console.log(JSON.stringify({ files: report.files, idents: report.idents, sql: report.sql, strings: report.strings, renamed: report.renamed.length }));
}
