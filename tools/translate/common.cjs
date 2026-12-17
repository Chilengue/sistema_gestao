// tools/translate/common.cjs — shared helpers for the Portuguese → English code translation.
const fs = require('fs');
const path = require('path');

const BASE = path.resolve(__dirname, '../..');
/** Folders whose code is translated (UI text stays Portuguese, through i18n). */
const ROOTS = ['server/src', 'server/scripts', 'client/src'].map((r) => path.join(BASE, r));

function walk(dir, fn) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, fn); else fn(p);
    }
}

/** A literal that holds SQL: its table/column names and aliases are translated (plain UI messages are not). */
const SQL_RX = /\bSELECT\b[\s\S]*\bFROM\b|\bINSERT\s+INTO\b|\bUPDATE\s+\w+\s+(\w+\s+)?SET\b|\bDELETE\s+FROM\b|\bCREATE\s+(TABLE|INDEX|UNIQUE|POLICY|TRIGGER|ROLE|OR\s+REPLACE)\b|\bALTER\s+(TABLE|ROLE|DEFAULT)\b|\bset_config\(|\bGRANT\s+\w+|\bDO \$\$|\bSELECT\s+(COUNT|SUM|COALESCE|EXISTS|set_config|1\b|id\b|pg_)|^\s*SELECT\b|\bFROM\s+\w+\s+\w+\s+(WHERE|JOIN|LEFT|ORDER)\b|\bJOIN\s+\w+\s+\w+\s+ON\b|\bWHERE\s+\w+(\.\w+)?\s*(=|<|>|IS|IN|LIKE)/;
const isSqlLike = (s) => SQL_RX.test(s);
const SQL_WORD = /[A-Za-z_][A-Za-z0-9_]*/g;
/** SQL without the quoted values ('concluida', 'aberta'…): those are data, not names. */
const sqlNames = (s) => s.replace(/--.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''");

/** "precoVenda" / "preco_venda" / "PRECO_VENDA" → ["preco", "venda"] (lower case). */
function splitWords(id) {
    return id
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
        .split(/[_$]+/)
        .filter(Boolean)
        .map((w) => w.toLowerCase());
}

/**
 * Walks a TS/TSX file through its syntax tree (so JSX text — what the user reads — is never touched) and calls:
 *   onIdent(text, start, end)   for identifiers (variables, functions, properties, JSX props, types)
 *   onLiteral(parts, isSql)     for string/template literals; parts = [{ start, end, text }] without quotes and ${ }
 */
function scanFile(ts, text, jsx, onIdent, onLiteral) {
    const sf = ts.createSourceFile('x' + (jsx ? '.tsx' : '.ts'), text, ts.ScriptTarget.Latest, true, jsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node) => {
        if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) {
            onIdent(node.text, node.getStart(sf), node.end);
        } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
            const st = node.getStart(sf);
            const part = { start: st + 1, end: node.end - 1, text: text.slice(st + 1, node.end - 1) };
            onLiteral([part], isSqlLike(part.text), node);
        } else if (ts.isTemplateExpression(node)) {
            const parts = [];
            const h = node.head, hs = h.getStart(sf);
            parts.push({ start: hs + 1, end: h.end - 2, text: text.slice(hs + 1, h.end - 2) });
            for (const span of node.templateSpans) {
                const l = span.literal, ls = l.getStart(sf), tail = ts.isTemplateTail(l);
                parts.push({ start: ls + 1, end: l.end - (tail ? 1 : 2), text: text.slice(ls + 1, l.end - (tail ? 1 : 2)) });
            }
            onLiteral(parts, isSqlLike(parts.map((p) => p.text).join(' ')), node);
            for (const span of node.templateSpans) visit(span.expression);
            return;
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
}

module.exports = { BASE, ROOTS, walk, isSqlLike, SQL_WORD, sqlNames, splitWords, scanFile };
