/* Hipermodelo — motor de leitura (.pbit) e renderização do documento.
   Tudo roda no navegador: nenhum dado sai da máquina. */
'use strict';
var HM_VERSION = '__VERSION__';
var PBIDoc = (function () {

/* ===================== utilitários ===================== */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' }[c]));
const wbr = s => esc(s).replace(/_/g, '_<wbr>');
const key = s => String(s == null ? '' : s).toLowerCase();
const joinExpr = e => Array.isArray(e) ? e.join('\n') : (e == null ? '' : String(e));
const fold = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const plural = (n, s, p) => n + ' ' + (n === 1 ? s : (p || s + 's'));
const fmtDate = d => d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR');
const safeJSON = s => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch (e) { return null; } };
const trunc = (s, n) => (s = String(s).replace(/\s+/g, ' ').trim()).length > n ? s.slice(0, n - 1) + '…' : s;
function slugger() {
  const used = new Set();
  return (prefix, s) => {
    const b = prefix + '-' + (fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x');
    let id = b, i = 2; while (used.has(id)) id = b + '-' + (i++);
    used.add(id); return id;
  };
}

/* ===================== leitura do pacote ===================== */
async function readZip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('O arquivo não é um pacote válido. Carregue um .pbit exportado pelo Power BI Desktop.');
  let n = dv.getUint16(eocd + 10, true), cd = dv.getUint32(eocd + 16, true);
  if (cd === 0xFFFFFFFF || n === 0xFFFF) {
    const loc = eocd - 20;
    if (loc >= 0 && dv.getUint32(loc, true) === 0x07064b50) { const z = Number(dv.getBigUint64(loc + 8, true)); n = Number(dv.getBigUint64(z + 32, true)); cd = Number(dv.getBigUint64(z + 48, true)); }
  }
  const entries = {}; let p = cd;
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    let csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    let off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    if (csize === 0xFFFFFFFF || usize === 0xFFFFFFFF || off === 0xFFFFFFFF) {
      let q = p + 46 + nl; const end = q + xl;
      while (q < end) {
        const id = dv.getUint16(q, true), sz = dv.getUint16(q + 2, true);
        if (id === 1) { let r = q + 4; if (usize === 0xFFFFFFFF) { usize = Number(dv.getBigUint64(r, true)); r += 8; } if (csize === 0xFFFFFFFF) { csize = Number(dv.getBigUint64(r, true)); r += 8; } if (off === 0xFFFFFFFF) off = Number(dv.getBigUint64(r, true)); }
        q += 4 + sz;
      }
    }
    entries[name] = { method, csize, off };
    p += 46 + nl + xl + cl;
  }
  return {
    names: Object.keys(entries),
    has: nm => nm in entries,
    async bytes(nm) {
      const e = entries[nm]; if (!e) return null;
      const start = e.off + 30 + dv.getUint16(e.off + 26, true) + dv.getUint16(e.off + 28, true);
      const data = u8.subarray(start, start + e.csize);
      if (e.method === 0) return data;
      if (e.method === 8) {
        const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
        return new Uint8Array(out);
      }
      throw new Error('Método de compressão não suportado (' + e.method + ') em ' + nm);
    }
  };
}
function decodeText(b) {
  if (!b) return null;
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return new TextDecoder().decode(b.subarray(3));
  if (b.length > 1 && b[1] === 0 && b[0] !== 0) return new TextDecoder('utf-16le').decode(b);
  return new TextDecoder().decode(b);
}
const parseText = s => JSON.parse(String(s).replace(/^﻿/, ''));

async function load(file) {
  const buf = await file.arrayBuffer();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'bim' || ext === 'json') return { fileName: file.name, schema: parseText(decodeText(new Uint8Array(buf))), layout: null, pbir: null };
  const z = await readZip(buf);
  const get = async nm => decodeText(await z.bytes(nm));
  if (!z.has('DataModelSchema')) {
    if (z.has('DataModel')) throw new Error('Este arquivo é um .pbix. O modelo dentro do .pbix é binário e fechado, então não dá para lê-lo no navegador. No Power BI Desktop, use Arquivo › Exportar › Modelo do Power BI e carregue aqui o .pbit gerado.');
    throw new Error('Não encontrei o modelo (DataModelSchema) dentro do arquivo. Confirme que é um .pbit exportado pelo Power BI Desktop.');
  }
  const schema = parseText(await get('DataModelSchema'));
  let layout = null, pbir = null;
  if (z.has('Report/Layout')) layout = parseText(await get('Report/Layout'));
  const pageFiles = z.names.filter(n => /^Report\/definition\/pages\/[^/]+\/page\.json$/.test(n));
  if (!layout && pageFiles.length) {
    pbir = { pages: [], report: null };
    for (const pf of pageFiles) {
      const dir = pf.replace(/page\.json$/, '');
      const page = parseText(await get(pf)); page.visuals = [];
      for (const vf of z.names.filter(n => n.startsWith(dir + 'visuals/') && n.endsWith('/visual.json'))) page.visuals.push(parseText(await get(vf)));
      pbir.pages.push(page);
    }
    if (z.has('Report/definition/pages/pages.json')) {
      const ord = (safeJSON(await get('Report/definition/pages/pages.json')) || {}).pageOrder || [];
      pbir.pages.sort((a, b) => ord.indexOf(a.name) - ord.indexOf(b.name));
    }
    if (z.has('Report/definition/report.json')) pbir.report = safeJSON(await get('Report/definition/report.json'));
  }
  // temas: lê só a propriedade "name" de cada JSON de tema guardado no pacote
  const themes = {};
  for (const nm of z.names.filter(n => /(RegisteredResources|BaseThemes)\/[^/]+\.json$/i.test(n))) {
    try { const j = safeJSON(decodeText(await z.bytes(nm))); themes[nm.split('/').pop().toLowerCase()] = { file: nm.split('/').pop(), name: j && typeof j.name === 'string' ? j.name : null }; } catch (e) { }
  }
  return { fileName: file.name, schema, layout, pbir, themes };
}

/* ===================== Power Query (M) ===================== */
// Extrai os argumentos de uma chamada a partir do índice do "(" — respeita strings e aninhamento.
function callArgs(code, open) {
  const args = []; let depth = 0, i = open, start = open + 1, spans = [];
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === '"') { i++; while (i < code.length && !(code[i] === '"' && code[i + 1] !== '"')) { if (code[i] === '"') i++; i++; } continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) { spans.push([start, i]); break; } }
    else if (c === ',' && depth === 1) { spans.push([start, i]); start = i + 1; }
  }
  for (const [a, b] of spans) args.push({ text: code.slice(a, b).trim(), a, b });
  return { args, end: i };
}
function scanCalls(code, fname, cb) {
  const re = new RegExp('(^|[^\\w.])' + fname.replace(/\./g, '\\.') + '\\s*\\(', 'g'); let m;
  while ((m = re.exec(code))) { const open = m.index + m[0].length - 1; const r = callArgs(code, open); cb(r.args.map(x => x.text), r.args, m.index + m[1].length); }
}
const mStr = s => { const m = /^"((?:[^"]|"")*)"$/.exec(String(s).trim()); return m ? m[1].replace(/""/g, '"') : null; };
const mStrs = s => [...String(s).matchAll(/"((?:[^"]|"")*)"/g)].map(m => m[1].replace(/""/g, '"'));
const mIdent = s => { s = String(s).trim(); const m = /^#"((?:[^"]|"")*)"$/.exec(s); return m ? m[1].replace(/""/g, '"') : s; };

const CONNECTORS = [
  ['PostgreSQL.Database', 'PostgreSQL', 'db'], ['Sql.Database', 'SQL Server', 'db'], ['Sql.Databases', 'SQL Server', 'db'],
  ['Oracle.Database', 'Oracle', 'db'], ['MySQL.Database', 'MySQL', 'db'], ['Databricks.Catalogs', 'Databricks', 'db'],
  ['Databricks.Query', 'Databricks', 'db'], ['Databricks.Contents', 'Databricks', 'db'], ['DatabricksMultiCloud.Catalogs', 'Databricks', 'db'],
  ['Snowflake.Databases', 'Snowflake', 'db'], ['GoogleBigQuery.Database', 'BigQuery', 'db'], ['AmazonRedshift.Database', 'Amazon Redshift', 'db'],
  ['Teradata.Database', 'Teradata', 'db'], ['DB2.Database', 'IBM Db2', 'db'], ['SapHana.Database', 'SAP HANA', 'db'],
  ['AnalysisServices.Database', 'Analysis Services', 'db'], ['AnalysisServices.Databases', 'Analysis Services', 'db'],
  ['Odbc.DataSource', 'ODBC', 'db'], ['Odbc.Query', 'ODBC', 'db'], ['OleDb.DataSource', 'OLE DB', 'db'], ['OleDb.Query', 'OLE DB', 'db'],
  ['Lakehouse.Contents', 'Fabric Lakehouse', 'db'], ['Fabric.Warehouse', 'Fabric Warehouse', 'db'],
  ['PowerPlatform.Dataflows', 'Dataflow', 'svc'], ['PowerBI.Dataflows', 'Dataflow', 'svc'],
  ['AzureStorage.DataLake', 'Azure Data Lake', 'svc'], ['AzureStorage.Blobs', 'Azure Blob Storage', 'svc'],
  ['SharePoint.Files', 'SharePoint', 'file'], ['SharePoint.Contents', 'SharePoint', 'file'], ['SharePoint.Tables', 'Lista do SharePoint', 'file'],
  ['Excel.Workbook', 'Excel', 'file'], ['Csv.Document', 'CSV', 'file'], ['Json.Document', 'JSON', 'file'], ['Xml.Tables', 'XML', 'file'],
  ['Folder.Files', 'Pasta', 'file'], ['Folder.Contents', 'Pasta', 'file'], ['OData.Feed', 'OData', 'svc'], ['Web.Contents', 'Web/API', 'svc']
];

const M_TYPE_PT = { date: 'Data', datetime: 'Data e hora', datetimezone: 'Data/hora com fuso', time: 'Hora', duration: 'Duração', text: 'Texto', number: 'Número decimal', logical: 'Verdadeiro/falso', any: 'Qualquer', int64: 'Número inteiro', int32: 'Número inteiro', int16: 'Número inteiro', int8: 'Número inteiro', byte: 'Número inteiro', currency: 'Decimal fixo (moeda)', percentage: 'Percentual', double: 'Número decimal', single: 'Número decimal', decimal: 'Número decimal', binary: 'Binário' };
const mTypePt = t => { const k = String(t).trim().replace(/^type\s+/i, '').replace(/\.Type$/i, '').toLowerCase(); return M_TYPE_PT[k] || String(t).trim(); };
const TXF = { 'Text.Trim': 'remove espaços nas pontas', 'Text.Clean': 'remove caracteres não imprimíveis', 'Text.Upper': 'converte para MAIÚSCULAS', 'Text.Lower': 'converte para minúsculas', 'Text.Proper': 'iniciais em maiúsculas', 'Number.Round': 'arredonda o valor', 'Number.Abs': 'valor absoluto', 'Date.Year': 'extrai o ano', 'Date.Month': 'extrai o mês', 'Date.From': 'converte para data', 'DateTime.Date': 'mantém só a data' };
const JOINK = { LeftOuter: 'junção à esquerda', Inner: 'junção interna', RightOuter: 'junção à direita', FullOuter: 'junção completa', LeftAnti: 'anti-junção à esquerda', RightAnti: 'anti-junção à direita' };
// Tratamentos do Power Query no formato DE → PARA, na ordem em que aparecem no código
function mTransforms(code) {
  const out = [];
  const add = (pos, k, de, para) => out.push({ pos, k, de, para });
  const C = s => '<code>' + esc(s) + '</code>';
  const M_ = s => '<span class="muted">' + s + '</span>';
  const lit = s => { const v = mStr(s || ''); return v != null ? C(v) : C(trunc(s || '', 50)); };
  const list = (arr, n) => { n = n || 6; const show = arr.slice(0, n).map(C).join(', '); return arr.length > n ? show + ' ' + M_('+ ' + (arr.length - n)) : show; };
  scanCalls(code, 'Table.PromoteHeaders', (a, x, p) => add(p, 'Cabeçalhos promovidos', 'primeira linha de dados', 'nomes das colunas'));
  scanCalls(code, 'Table.TransformColumnTypes', (a, x, p) => { for (const m of (a[1] || '').matchAll(/\{\s*"((?:[^"]|"")*)"\s*,\s*(type\s+[A-Za-z.]+|[A-Za-z0-9.]+\.Type)\s*\}/g)) add(p, 'Alteração de tipo', C(m[1].replace(/""/g, '"')) + ' ' + M_('(tipo da origem)'), mTypePt(m[2])); });
  scanCalls(code, 'Table.RenameColumns', (a, x, p) => { for (const m of (a[1] || '').matchAll(/\{\s*"((?:[^"]|"")*)"\s*,\s*"((?:[^"]|"")*)"\s*\}/g)) add(p, 'Renomeação', C(m[1].replace(/""/g, '"')), C(m[2].replace(/""/g, '"'))); });
  scanCalls(code, 'Table.RemoveColumns', (a, x, p) => mStrs(a[1] || '').forEach(s => add(p, 'Remoção de coluna', C(s), M_('removida'))));
  scanCalls(code, 'Table.SelectColumns', (a, x, p) => add(p, 'Seleção de colunas', 'todas as colunas', plural(mStrs(a[1] || '').length, 'coluna mantida', 'colunas mantidas')));
  scanCalls(code, 'Table.AddColumn', (a, x, p) => add(p, 'Coluna criada', M_('—'), C(mStr(a[1] || '') || trunc(a[1] || '?', 40)) + ' ' + M_('(nova)')));
  scanCalls(code, 'Table.DuplicateColumn', (a, x, p) => add(p, 'Coluna duplicada', C(mStr(a[1] || '') || '?'), C(mStr(a[2] || '') || '?')));
  scanCalls(code, 'Table.SelectRows', (a, x, p) => add(p, 'Filtro de linhas', 'todas as linhas', 'apenas onde ' + C(trunc((a[1] || '').replace(/^each\s+/, ''), 90))));
  const join = (a, x, p, ti) => { const kind = (/JoinKind\.(\w+)/.exec(a.join(',')) || [])[1]; add(p, 'Mesclagem', 'tabela atual' + (mStrs(a[1] || '').length ? ' ' + M_('(chave ' + mStrs(a[1]).join(', ') + ')') : ''), '+ dados de ' + C(mIdent(a[ti] || '?')) + (kind ? ' ' + M_('(' + (JOINK[kind] || kind) + ')') : '')); };
  scanCalls(code, 'Table.NestedJoin', (a, x, p) => join(a, x, p, 2));
  scanCalls(code, 'Table.Join', (a, x, p) => join(a, x, p, 2));
  scanCalls(code, 'Table.Combine', (a, x, p) => add(p, 'Acréscimo de consultas', list((a[0] || '').replace(/^\{|\}$/g, '').split(',').map(s => mIdent(s)).filter(Boolean)), 'uma única tabela'));
  scanCalls(code, 'Table.Group', (a, x, p) => add(p, 'Agrupamento', 'linhas detalhadas', 'agrupadas por ' + list(mStrs((a[1] || '').split('{{')[0])) ));
  scanCalls(code, 'Table.Distinct', (a, x, p) => add(p, 'Remoção de duplicatas', 'linhas repetidas', 'linhas únicas'));
  scanCalls(code, 'Table.ReplaceValue', (a, x, p) => add(p, 'Substituição de valores', lit(a[1]), lit(a[2]) + (a[4] && mStrs(a[4]).length ? ' ' + M_('em ' + mStrs(a[4]).join(', ')) : '')));
  scanCalls(code, 'Table.ExpandTableColumn', (a, x, p) => add(p, 'Expansão de coluna', C(mStr(a[1] || '') || '?'), list(mStrs(a[3] || a[2] || ''))));
  scanCalls(code, 'Table.ExpandRecordColumn', (a, x, p) => add(p, 'Expansão de coluna', C(mStr(a[1] || '') || '?'), list(mStrs(a[3] || a[2] || ''))));
  scanCalls(code, 'Table.Pivot', (a, x, p) => add(p, 'Pivotação', 'valores em linhas', 'valores em colunas'));
  scanCalls(code, 'Table.Unpivot', (a, x, p) => add(p, 'Despivotação', list(mStrs(a[1] || '')), 'linhas de atributo/valor'));
  scanCalls(code, 'Table.UnpivotOtherColumns', (a, x, p) => add(p, 'Despivotação', 'demais colunas', 'linhas de atributo/valor'));
  scanCalls(code, 'Table.SplitColumn', (a, x, p) => add(p, 'Divisão de coluna', C(mStr(a[1] || '') || '?'), list(mStrs(a[3] || '')) || 'várias colunas'));
  scanCalls(code, 'Table.TransformColumns', (a, x, p) => { for (const m of (a[1] || '').matchAll(/\{\s*"((?:[^"]|"")*)"\s*,\s*([^,{}]+?)\s*(?:,[^{}]*)?\}/g)) { const fn = m[2].trim(); add(p, 'Transformação de valores', C(m[1]), TXF[fn] || 'aplica ' + C(trunc(fn, 50))); } });
  scanCalls(code, 'Table.Sort', (a, x, p) => add(p, 'Ordenação', 'ordem da origem', 'ordenado por ' + list(mStrs(a[1] || ''))));
  scanCalls(code, 'Table.FirstN', (a, x, p) => add(p, 'Limitação de linhas', 'todas as linhas', 'primeiras ' + esc(a[1] || '?') + ' linhas'));
  return out.sort((a, b) => a.pos - b.pos);
}
function transformSummary(list) {
  const c = new Map(); list.forEach(t => c.set(t.k, (c.get(t.k) || 0) + 1));
  return [...c.entries()].map(([k, n]) => esc(k) + (n > 1 ? ' (' + n + ')' : '')).join('<br>');
}

/* ===================== DAX ===================== */
function daxTokens(s) {
  const out = []; let i = 0; const n = s.length;
  while (i < n) {
    const c = s[i];
    if ((c === '/' && s[i + 1] === '/') || (c === '-' && s[i + 1] === '-')) { while (i < n && s[i] !== '\n') i++; continue; }
    if (c === '/' && s[i + 1] === '*') { const j = s.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; continue; }
    if (c === '"') { let j = i + 1; while (j < n) { if (s[j] === '"') { if (s[j + 1] === '"') { j += 2; continue; } break; } j++; } out.push({ t: 'S' }); i = j + 1; continue; }
    if (c === "'") { let j = i + 1, v = ''; while (j < n) { if (s[j] === "'") { if (s[j + 1] === "'") { v += "'"; j += 2; continue; } break; } v += s[j++]; } out.push({ t: 'T', v }); i = j + 1; continue; }
    if (c === '[') { let j = i + 1, v = ''; while (j < n) { if (s[j] === ']') { if (s[j + 1] === ']') { v += ']'; j += 2; continue; } break; } v += s[j++]; } out.push({ t: 'B', v }); i = j + 1; continue; }
    if (/[A-Za-z_À-ɏ]/.test(c)) { let j = i; while (j < n && /[\wÀ-ɏ]/.test(s[j])) j++; out.push({ t: 'I', v: s.slice(i, j) }); i = j; continue; }
    if (/\s/.test(c)) { i++; continue; }
    out.push({ t: 'O', v: c }); i++;
  }
  return out;
}
function daxRefs(expr, D, selfName) {
  const tk = daxTokens(expr || ''), tables = new Map(), deps = new Set();
  const addT = (t, c) => { if (!tables.has(t)) tables.set(t, new Set()); if (c) tables.get(t).add(c); };
  for (let k = 0; k < tk.length; k++) {
    const a = tk[k], b = tk[k + 1];
    if (a.t === 'T' || (a.t === 'I' && D.T[key(a.v)])) {
      const ti = D.T[key(a.v)];
      if (b && b.t === 'B') {
        k++; if (!ti) continue;
        const isCol = ti.colSet.has(key(b.v)), ms = D.MI[key(b.v)];
        if (!isCol && ms) { if (key(ms.name) !== key(selfName)) deps.add(ms.name); } else addT(ti.name, b.v);
        continue;
      }
      if (a.t === 'I' && b && b.t === 'O' && b.v === '(') continue;
      if (ti) addT(ti.name, null);
      continue;
    }
    if (a.t === 'B') { const ms = D.MI[key(a.v)]; if (ms && key(ms.name) !== key(selfName)) deps.add(ms.name); }
  }
  return { tables, deps };
}

/* ===================== análise do modelo ===================== */
const isAutoDate = t => /^(LocalDateTable|DateTableTemplate)_/.test(t.name) || (t.annotations || []).some(a => a.name === '__PBI_LocalDateTable' || a.name === '__PBI_TemplateDateTable');
const MODE = { import: 'Import', directquery: 'DirectQuery', dual: 'Dual', directlake: 'Direct Lake', default: 'Import' };
const DTYPE = { string: 'Texto', int64: 'Número inteiro', double: 'Número decimal', decimal: 'Decimal fixo', datetime: 'Data/hora', boolean: 'Verdadeiro/falso', binary: 'Binário', variant: 'Variante', unknown: '—' };
function typeLabel(c) {
  if (!c.dataType) return '—';
  const dt = key(c.dataType);
  if (dt === 'datetime' && c.format && !/[hHms]/.test(c.format.replace(/General Date/i, 'h'))) return 'Data';
  return DTYPE[dt] || c.dataType;
}

function analyze(src, opts) {
  opts = opts || {};
  const S = src.schema || {}, M = S.model || S;
  const slug = slugger();
  const D = { src, opts, T: {}, tables: [], auto: [], MI: {}, measures: [], rels: [], autoRels: [], roles: [], params: [], queries: [] };
  const baseName = src.fileName.replace(/\.[^.]+$/, '');
  D.name = opts.title || (S.name && !/^[0-9a-f-]{36}$/i.test(S.name) && S.name !== 'SemanticModel' ? S.name : baseName);
  D.fileName = src.fileName;
  D.compat = S.compatibilityLevel || '';
  D.culture = M.culture || '';
  D.pbiVersion = ((M.annotations || []).find(a => a.name === 'PBIDesktopVersion') || {}).value || '';
  D.generated = new Date();

  // expressões compartilhadas e parâmetros
  for (const e of M.expressions || []) {
    const x = { name: e.name, expr: joinExpr(e.expression), desc: joinExpr(e.description) };
    if (/IsParameterQuery\s*=\s*true/i.test(x.expr)) {
      const m = /^\s*("(?:[^"]|"")*"|[^\s]+)\s+meta/.exec(x.expr);
      x.value = m ? (mStr(m[1]) != null ? mStr(m[1]) : m[1]) : '';
      x.ptype = (/Type\s*=\s*"(\w+)"/.exec(x.expr) || [])[1] || '';
      D.params.push(x);
    } else D.queries.push(x);
  }
  const PI = {}; D.params.forEach(p => PI[key(p.name)] = p);
  const QI = {}; D.queries.forEach(q => QI[key(q.name)] = q);

  for (const t of M.tables || []) {
    if (isAutoDate(t)) { D.auto.push(t); continue; }
    const info = { raw: t, name: t.name, id: slug('tb', t.name), cols: [], calc: [], measures: [], hidden: !!t.isHidden, desc: joinExpr(t.description), hier: t.hierarchies || [], colSet: new Set(), autoRel: 0, rels: [] };
    for (const c of t.columns || []) {
      if (c.type === 'rowNumber') continue;
      const o = { name: c.name, type: c.type || 'data', dataType: c.dataType, format: c.formatString, hidden: !!c.isHidden, desc: joinExpr(c.description), expr: joinExpr(c.expression), sortBy: c.sortByColumn, cat: c.dataCategory, folder: c.displayFolder, key: false, uses: [] };
      (o.type === 'calculated' ? info.calc : info.cols).push(o);
      info.colSet.add(key(c.name));
    }
    const part = (t.partitions || [])[0] || {};
    info.mode = MODE[key(part.mode || M.defaultMode || 'import')] || part.mode;
    info.source = part.source || {};
    D.tables.push(info); D.T[key(t.name)] = info;
  }
  D.tables.forEach(t => t.colIndex = Object.fromEntries([...t.cols, ...t.calc].map(c => [key(c.name), c])));

  // medidas
  D.tables.forEach(info => (info.raw.measures || []).forEach(m => {
    const o = { name: m.name, table: info.name, tinfo: info, expr: joinExpr(m.expression), format: m.formatString, folder: m.displayFolder, desc: joinExpr(m.description), hidden: !!m.isHidden, usedBy: [], visualUses: [] };
    info.measures.push(o); D.measures.push(o);
  }));
  D.measures.forEach((m, i) => { m.id = 'm-' + i; D.MI[key(m.name)] = m; });

  // origem das tabelas
  const maskServer = (conn, s) => { if (!opts.mask || s == null) return s; const port = (/:(\d+)$/.exec(s) || [])[1]; const c = fold(conn).replace(/[^a-z0-9]+/g, ''); return '‹servidor' + (c ? '-' + c : '') + '›' + (port ? ':' + port : ''); };
  function literalOrParam(arg) {
    if (arg == null) return null;
    const s = mStr(arg); if (s != null) return { v: s };
    const p = PI[key(mIdent(arg))]; if (p) return { v: p.value, param: p.name };
    return null;
  }
  function originM(code, depth) {
    if (/Binary\.Decompress\s*\(\s*Binary\.FromText/.test(code)) return { group: 'Inseridas manualmente (Inserir dados)', label: 'Inserir dados (Power Query)', cls: 'o-m', kind: 'enter' };
    let best = null;
    for (const [fn, conn, kind] of CONNECTORS) {
      const re = new RegExp('(^|[^\\w.])' + fn.replace(/\./g, '\\.') + '\\s*\\(');
      const m = re.exec(code); if (!m) continue;
      const pos = m.index + m[1].length;
      if (!best || (best.kind !== 'db' && kind === 'db') || (best.kind === kind && pos < best.pos)) best = { fn, conn, kind, pos };
    }
    const native = /Value\.NativeQuery\s*\(|\[\s*Query\s*=\s*"/.test(code);
    if (best) {
      const r = callArgs(code, code.indexOf('(', best.pos)).args;
      const o = { conn: best.conn, kind: best.kind, cls: native ? 'o-sql' : (best.kind === 'file' ? 'o-m' : 'o-pg') };
      if (best.kind === 'db') {
        const a0 = literalOrParam(r[0] && r[0].text), a1 = literalOrParam(r[1] && r[1].text);
        if (best.fn === 'Databricks.Catalogs' || best.fn === 'Databricks.Query' || best.fn === 'DatabricksMultiCloud.Catalogs') { o.server = a0 && a0.v; o.http = a1 && a1.v; }
        else { o.server = a0 && a0.v; o.db = a1 && a1.v; }
        if (a0 && a0.param) o.serverParam = a0.param;
      } else if (r[0]) { const a0 = literalOrParam(r[0].text); if (a0) o.path = a0.v; }
      const nav = [...code.matchAll(/\{\s*\[([^\]]*)\]\s*\}\s*\[\s*(?:Data|Content)\s*\]/g)].map(m => {
        const rec = {}; for (const f of m[1].matchAll(/(\w+)\s*=\s*"((?:[^"]|"")*)"/g)) rec[f[1]] = f[2]; return rec;
      });
      const last = nav[nav.length - 1];
      if (last) o.object = last.Schema && last.Item ? last.Schema + '.' + last.Item : (last.Item || last.Name || '');
      if (native) { o.native = true; o.group = 'Consulta nativa (SQL)'; o.label = best.conn + ' · consulta nativa (SQL)'; }
      else { o.group = 'Importadas do ' + best.conn; o.label = best.conn + (o.object ? ' · ' + o.object : (o.path && best.kind !== 'db' ? ' · ' + trunc(o.path.split(/[\\/]/).pop(), 40) : '')); }
      return o;
    }
    if (depth < 4) {
      const refs = [...code.matchAll(/#"((?:[^"]|"")*)"|\b([A-Za-z_][\w]*)\b/g)].map(m => m[1] || m[2]);
      for (const r of refs) {
        const q = QI[key(r)] || (D.T[key(r)] && D.T[key(r)].source.type === 'm' ? { name: D.T[key(r)].name, expr: joinExpr(D.T[key(r)].source.expression) } : null);
        if (q && q.expr && q.expr !== code) {
          const o = originM(q.expr, depth + 1);
          if (o.conn) return Object.assign({}, o, { group: 'Referências a outras consultas', label: o.conn + ' · via consulta ' + q.name, via: q.name, cls: o.cls });
          if (o.kind === 'gen' || o.kind === 'enter') return Object.assign({}, o, { group: 'Referências a outras consultas', label: 'Referência à consulta ' + q.name, via: q.name });
        }
      }
    }
    if (/#table\s*\(|Table\.From(Rows|Records|List|Columns)\s*\(|List\.(Dates|Numbers|Generate|DateTimes)\s*\(/.test(code))
      return { group: 'Geradas em Power Query (M)', label: 'Power Query (M) · tabela gerada', cls: 'o-m', kind: 'gen' };
    return { group: 'Outras origens', label: 'Power Query (M)', cls: 'o-m', kind: 'other' };
  }
  function maskCode(code, o) {
    if (!opts.mask) return code;
    let out = code;
    for (const [fn, conn, kind] of CONNECTORS) {
      if (kind !== 'db') continue;
      const spans = [];
      scanCalls(out, fn, (_t, args) => { if (args[0] && mStr(args[0].text) != null) spans.push(args[0]); });
      for (const a of spans.reverse()) out = out.slice(0, a.a) + out.slice(a.a, a.b).replace(/"((?:[^"]|"")*)"/, (m0, v) => '"' + maskServer(conn, v.replace(/""/g, '"')) + '"') + out.slice(a.b);
    }
    return out;
  }
  for (const t of D.tables) {
    const s = t.source; const st = key(s.type);
    if (st === 'calculated') { t.origin = { group: 'Tabelas calculadas (DAX)', label: 'Tabela calculada (DAX)', cls: 'o-dax', kind: 'dax' }; t.lang = 'dax'; t.code = joinExpr(s.expression); }
    else if (st === 'm' || (!st && s.expression)) { t.code = joinExpr(s.expression); t.origin = originM(t.code, 0); t.lang = 'm'; t.transforms = mTransforms(t.code); t.code = maskCode(t.code); }
    else if (st === 'entity') { t.origin = { group: 'Direct Lake', label: 'Direct Lake · ' + (s.schemaName ? s.schemaName + '.' : '') + (s.entityName || ''), cls: 'o-pg', kind: 'entity' }; t.lang = ''; t.code = ''; }
    else if (st === 'query') { t.code = joinExpr(s.query); t.origin = { group: 'Consulta nativa (SQL)', label: 'Consulta legada · ' + (s.dataSource || ''), cls: 'o-sql', kind: 'query' }; t.lang = 'sql'; }
    else { t.origin = { group: 'Outras origens', label: s.type ? 'Origem: ' + s.type : 'Sem partição', cls: 'o-m', kind: 'other' }; t.code = ''; }
    if (t.origin.server) t.origin.serverShown = maskServer(t.origin.conn, t.origin.server);
  }
  D.params.forEach(p => { p.shown = opts.mask && /serv|host|endpoint|url|inst/i.test(p.name) ? maskServer('', p.value) : p.value; p.exprShown = opts.mask && p.shown !== p.value ? p.expr.replace(/"((?:[^"]|"")*)"/, '"' + p.shown + '"') : p.expr; });
  D.queries.forEach(q => q.exprShown = maskCode(q.expr));

  // relacionamentos
  const autoNames = new Set(D.auto.map(t => key(t.name)));
  for (const r of M.relationships || []) {
    const o = { from: r.fromTable, fromCol: r.fromColumn, to: r.toTable, toCol: r.toColumn, fc: r.fromCardinality || 'many', tc: r.toCardinality || 'one', both: r.crossFilteringBehavior === 'bothDirections', active: r.isActive !== false, rlsBoth: r.securityFilteringBehavior === 'bothDirections' };
    o.card = (o.fc === 'many' ? 'N' : '1') + ':' + (o.tc === 'many' ? 'N' : '1');
    if (autoNames.has(key(o.to)) || autoNames.has(key(o.from))) { D.autoRels.push(o); const ft = D.T[key(o.from)]; if (ft) ft.autoRel++; continue; }
    D.rels.push(o);
    const ft = D.T[key(o.from)], tt = D.T[key(o.to)];
    if (ft) { ft.rels.push(o); const c = ft.colIndex[key(o.fromCol)]; if (c) c.key = true; }
    if (tt && tt !== ft) { tt.rels.push(o); const c = tt.colIndex[key(o.toCol)]; if (c) c.key = true; }
  }
  // RLS
  for (const r of M.roles || []) D.roles.push({ name: r.name, perm: r.modelPermission || 'read', members: (r.members || []).length, desc: joinExpr(r.description), filters: (r.tablePermissions || []).map(p => ({ table: p.name, expr: joinExpr(p.filterExpression) })).filter(p => p.expr) });

  // dependências DAX das medidas
  for (const m of D.measures) {
    const r = daxRefs(m.expr, D, m.name);
    m.refTables = r.tables; m.deps = [...r.deps].map(n => D.MI[key(n)]).filter(Boolean);
  }
  D.measures.forEach(m => m.deps.forEach(d => d.usedBy.push(m)));
  D.tables.forEach(t => { t.measureRefs = D.measures.filter(m => m.refTables.has(t.name)).length; if (t.lang === 'dax') t.derivedFrom = [...daxRefs(t.code, D, '').tables.keys()].filter(n => n !== t.name); });

  // categorias (regras de nomenclatura)
  const rules = opts.categories || CATEGORIES;
  D.cats = rules.map(c => Object.assign({}, c, { items: [] }));
  for (const m of D.measures) { const c = D.cats.find(c => c.test && c.test.test(m.name)) || D.cats.find(c => !c.test); m.cat = c; c.items.push(m); }
  D.cats = D.cats.sort((a, b) => a.order - b.order).filter(c => c.items.length);

  D.report = opts.noReport ? null : analyzeReport(src, D, slug);
  return D;
}

const CATEGORIES = [
  { id: 'cat-teste', label: 'Teste / diagnóstico', desc: 'Prefixos “Teste” ou “Diagnóstico”', cls: 'c-teste', test: /^\s*(teste|test|diagn[oó]stico)\b/i, order: 5 },
  { id: 'cat-html', label: 'Visual HTML', desc: 'Contêm “HTML” no nome — geram marcação HTML/SVG para visuais', cls: 'c-html', test: /html/i, order: 4 },
  { id: 'cat-cor', label: 'Formatação condicional', desc: 'Prefixo “Cor” — retornam cor para formatação', cls: 'c-cor', test: /^\s*cor[\s_]/i, order: 3 },
  { id: 'cat-card', label: 'Formatação para card', desc: 'Sufixo “Card” — versões formatadas para exibição', cls: 'c-card', test: /card\s*$/i, order: 2 },
  { id: 'cat-neg', label: 'Negócio', desc: 'Indicadores e cálculos de negócio', cls: 'c-neg', test: null, order: 1 }
];

/* ===================== relatório (páginas e visuais) ===================== */
const VTYPES = {
  card: 'Cartão', cardVisual: 'Cartão (novo)', multiRowCard: 'Cartão de várias linhas', kpi: 'KPI', gauge: 'Medidor',
  tableEx: 'Tabela', pivotTable: 'Matriz', slicer: 'Segmentação de dados', advancedSlicerVisual: 'Segmentação de botões', listSlicer: 'Segmentação de lista', textSlicer: 'Segmentação de texto',
  clusteredBarChart: 'Barras clusterizadas', clusteredColumnChart: 'Colunas clusterizadas', barChart: 'Barras empilhadas', columnChart: 'Colunas empilhadas',
  hundredPercentStackedBarChart: 'Barras 100% empilhadas', hundredPercentStackedColumnChart: 'Colunas 100% empilhadas', lineChart: 'Linhas', areaChart: 'Área', stackedAreaChart: 'Área empilhada',
  hundredPercentStackedAreaChart: 'Área 100% empilhada', lineClusteredColumnComboChart: 'Linhas e colunas clusterizadas', lineStackedColumnComboChart: 'Linhas e colunas empilhadas',
  ribbonChart: 'Faixa', waterfallChart: 'Cascata', funnel: 'Funil', pieChart: 'Pizza', donutChart: 'Rosca', treemap: 'Treemap', scatterChart: 'Dispersão',
  map: 'Mapa', filledMap: 'Mapa coroplético', shapeMap: 'Mapa de formas', azureMap: 'Azure Maps', decompositionTreeVisual: 'Árvore de decomposição', keyDriversVisual: 'Principais influenciadores',
  qnaVisual: 'P e R', scriptVisual: 'Visual R', pythonVisual: 'Visual Python', textbox: 'Caixa de texto', image: 'Imagem', shape: 'Forma', basicShape: 'Forma', actionButton: 'Botão',
  pageNavigator: 'Navegador de páginas', bookmarkNavigator: 'Navegador de indicadores', smartNarrativeVisual: 'Narrativa inteligente', narrative: 'Narrativa', paginator: 'Relatório paginado'
};
const DECO = new Set(['textbox', 'image', 'shape', 'basicShape', 'actionButton', 'pageNavigator', 'bookmarkNavigator']);
function vtypeLabel(t) {
  if (!t) return 'Visual';
  if (VTYPES[t]) return VTYPES[t];
  const m = /^([A-Za-z]+?)([0-9A-F]{32})(_\w+)?$/.exec(t);
  if (m) return m[1].replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()) + ' (personalizado)';
  return t.replace(/([a-z])([A-Z])/g, '$1 $2');
}
function literal(o) {
  try { const v = o.expr.Literal.Value; return v.replace(/^'([\s\S]*)'$/, '$1').replace(/''/g, "'"); } catch (e) { return null; }
}
function titleOf(objs) {
  try {
    const p = objs.title[0].properties; let t = null;
    if (p.text && p.text.expr) {
      if (p.text.expr.Literal) t = literal(p.text);
      else if (p.text.expr.Measure) t = { dyn: p.text.expr.Measure.Property };
    }
    const show = p.show && p.show.expr && p.show.expr.Literal ? String(p.show.expr.Literal.Value) : null;
    if (t == null) return null;
    return typeof t === 'string' ? { text: t, hidden: show === 'false' } : Object.assign(t, { hidden: show === 'false' });
  } catch (e) { return null; }
}
function collectFields(node, stack, out) {
  if (Array.isArray(node)) { node.forEach(n => collectFields(n, stack, out)); return; }
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node.From)) { const m = {}; node.From.forEach(f => { if (f && f.Name) m[f.Name] = f.Entity; }); stack = [m].concat(stack); }
  const res = e => { const s = e && e.SourceRef; if (!s) return null; if (s.Entity) return s.Entity; for (const m of stack) if (m[s.Source]) return m[s.Source]; return null; };
  if (node.Measure && node.Measure.Property != null) out.push({ kind: 'measure', table: res(node.Measure.Expression), name: node.Measure.Property });
  if (node.Column && node.Column.Property != null) out.push({ kind: 'column', table: res(node.Column.Expression), name: node.Column.Property });
  if (node.HierarchyLevel && node.HierarchyLevel.Expression && node.HierarchyLevel.Expression.Hierarchy) {
    const h = node.HierarchyLevel.Expression.Hierarchy, e = h.Expression || {};
    if (e.PropertyVariationSource) out.push({ kind: 'column', table: res(e.PropertyVariationSource.Expression), name: e.PropertyVariationSource.Property, level: node.HierarchyLevel.Level });
    else out.push({ kind: 'hier', table: res(e), name: h.Hierarchy, level: node.HierarchyLevel.Level });
  }
  for (const k in node) if (k !== 'From') collectFields(node[k], stack, out);
}
const fieldsOf = (...nodes) => { const out = []; nodes.forEach(n => n && collectFields(n, [], out)); return out; };

// Nome legível do tema: usa o "name" de dentro do JSON do tema; se não houver, limpa o nome do arquivo interno
function themeInfo(tc, files) {
  files = files || {};
  const clean = f => String(f).replace(/\.json$/i, '').replace(/[_-]?\d{6,}$/, '').replace(/_/g, ' ').trim();
  const base = tc.baseTheme && tc.baseTheme.name, cust = tc.customTheme && tc.customTheme.name;
  const look = f => { if (!f) return null; const k = String(f).toLowerCase(); return files[k] || files[k + '.json'] || null; };
  if (cust) { const hit = look(cust); return { kind: 'custom', name: (hit && hit.name) || clean(cust), file: cust, base, fromJson: !!(hit && hit.name) }; }
  if (base) { const hit = look(base); return { kind: 'base', name: (hit && hit.name) || base, file: null, base }; }
  return null;
}
function analyzeReport(src, D, slug) {
  let pages = [], theme = null, custom = new Set(), reportFilters = [];
  const textOf = objs => { try { return objs.general[0].properties.paragraphs.map(p => (p.textRuns || []).map(r => r.value).join('')).join(' ').trim(); } catch (e) { return ''; } };
  if (src.layout) {
    const L = src.layout, cfg = safeJSON(L.config) || {};
    const tc = cfg.themeCollection || {};
    theme = themeInfo(tc, src.themes);
    reportFilters = fieldsOf(safeJSON(L.filters));
    const secs = (L.sections || []).slice().sort((a, b) => (a.ordinal || 0) - (b.ordinal || 0));
    for (const s of secs) {
      const sc = safeJSON(s.config) || {};
      let pageType = '';
      try { pageType = literal(sc.objects.pageSize[0].properties.type) || ''; } catch (e) { }
      const pg = { name: s.displayName || s.name, w: s.width, h: s.height, hidden: sc.visibility === 1, tooltip: /tooltip/i.test(pageType), drill: false, filters: fieldsOf(safeJSON(s.filters)), visuals: [], groups: 0 };
      for (const vc of s.visualContainers || []) {
        const c = safeJSON(vc.config) || {};
        if (c.singleVisualGroup) { pg.groups++; continue; }
        const sv = c.singleVisual; if (!sv) continue;
        const pos = (c.layouts && c.layouts[0] && c.layouts[0].position) || { x: vc.x, y: vc.y, width: vc.width, height: vc.height };
        const title = titleOf(sv.vcObjects);
        pg.visuals.push({ type: sv.visualType, title, pos, hidden: !!(sv.display && sv.display.mode === 'hidden'),
          fields: fieldsOf(sv.prototypeQuery), fmt: fieldsOf(sv.objects, sv.vcObjects), filters: fieldsOf(safeJSON(vc.filters)), text: sv.visualType === 'textbox' ? textOf(sv.objects) : '' });
      }
      pages.push(pg);
    }
  } else if (src.pbir) {
    const R = src.pbir.report || {};
    const tc = R.themeCollection || {};
    theme = themeInfo(tc, src.themes);
    reportFilters = fieldsOf(R.filterConfig);
    for (const p of src.pbir.pages) {
      const pb = (p.pageBinding && p.pageBinding.type) || p.type || '';
      const pg = { name: p.displayName || p.name, w: p.width, h: p.height, hidden: p.visibility === 'HiddenInViewMode', tooltip: /tooltip/i.test(pb), drill: /drill/i.test(pb), filters: fieldsOf(p.filterConfig), visuals: [], groups: 0 };
      for (const v of p.visuals) {
        if (v.visualGroup) { pg.groups++; continue; }
        const vis = v.visual; if (!vis) continue;
        const title = titleOf(vis.visualContainerObjects);
        pg.visuals.push({ type: vis.visualType, title, pos: v.position || {}, hidden: !!v.isHidden, fields: fieldsOf(vis.query), fmt: fieldsOf(vis.objects, vis.visualContainerObjects), filters: fieldsOf(v.filterConfig), text: vis.visualType === 'textbox' ? textOf(vis.objects) : '' });
      }
      pages.push(pg);
    }
  } else return null;

  // resolução dos campos contra o modelo + mapa de uso
  const resolve = f => {
    if (f.kind === 'measure' || (f.kind === 'column' && D.MI[key(f.name)] && !(D.T[key(f.table)] && D.T[key(f.table)].colIndex[key(f.name)]))) {
      const m = D.MI[key(f.name)]; return m ? { kind: 'measure', m, label: m.name } : { kind: 'miss', label: (f.table ? f.table + '[' + f.name + ']' : f.name) };
    }
    const t = D.T[key(f.table)];
    if (f.kind === 'hier') {
      const h = t && (t.hier || []).find(h => key(h.name) === key(f.name));
      const lv = h && (h.levels || []).find(l => key(l.name) === key(f.level));
      const c = lv && t.colIndex[key(lv.column)];
      return c ? { kind: 'column', t, c, label: c.name, level: f.level } : { kind: 'miss', label: (f.table || '') + '[' + f.name + ']' };
    }
    const c = t && t.colIndex[key(f.name)];
    return c ? { kind: 'column', t, c, label: c.name, level: f.level } : { kind: 'miss', label: (f.table ? f.table + '[' + f.name + ']' : f.name) };
  };
  const dedupe = list => { const seen = new Set(), out = []; for (const f of list) { const r = resolve(f); const k = r.kind + '|' + (r.m ? r.m.name : r.t ? r.t.name + '|' + r.c.name : r.label) + '|' + (r.level || ''); if (!seen.has(k)) { seen.add(k); out.push(r); } } return out; };
  let nVis = 0, nDeco = 0;
  pages.forEach((pg, pi) => {
    pg.id = slug('pg', pg.name);
    pg.filters = dedupe(pg.filters);
    pg.visuals.sort((a, b) => ((a.pos.y || 0) - (b.pos.y || 0)) || ((a.pos.x || 0) - (b.pos.x || 0)));
    pg.visuals.forEach((v, vi) => {
      v.n = vi + 1; v.deco = DECO.has(v.type); v.label = vtypeLabel(v.type);
      if (/[0-9A-F]{32}/.test(v.type || '')) custom.add(v.label);
      v.fields = dedupe(v.fields);
      const fk = new Set(v.fields.map(r => r.m ? 'm' + r.m.name : r.c ? 'c' + r.t.name + r.c.name : r.label));
      v.fmt = dedupe(v.fmt).filter(r => !fk.has(r.m ? 'm' + r.m.name : r.c ? 'c' + r.t.name + r.c.name : r.label));
      v.filters = dedupe(v.filters);
      if (v.deco) nDeco++; else nVis++;
      const mark = r => { if (r.kind === 'measure') { if (!r.m.visualUses.some(u => u.pg === pg && u.v === v)) r.m.visualUses.push({ pg, v }); } else if (r.kind === 'column') { if (!r.c.uses.some(u => u.v === v)) r.c.uses.push({ pg, v }); } };
      v.fields.forEach(mark); v.fmt.forEach(mark); v.filters.forEach(mark);
    });
    pg.filters.forEach(r => { if (r.kind === 'measure') r.m.visualUses.push({ pg, v: null }); else if (r.kind === 'column') r.c.uses.push({ pg, v: null }); });
  });
  reportFilters = dedupe(reportFilters);
  reportFilters.forEach(r => { if (r.kind === 'column') r.c.uses.push({ pg: null, v: null }); else if (r.kind === 'measure') r.m.visualUses.push({ pg: null, v: null }); });
  return { pages, theme, custom: [...custom], reportFilters, nVis, nDeco, format: src.layout ? 'Layout' : 'PBIR' };
}

/* ===================== diagrama do modelo (layout em camadas) ===================== */
function splitLabel(s) {
  if (s.length <= 24) return [s];
  const mid = s.length / 2; let best = -1, bd = 1e9;
  for (let i = 1; i < s.length - 1; i++) if (s[i] === ' ' || s[i] === '_') { const d = Math.abs(i - mid) - (s[i] === ' ' ? 3 : 0); if (d < bd) { bd = d; best = i; } }
  if (best < 0) return [s];
  return s[best] === ' ' ? [s.slice(0, best), s.slice(best + 1)] : [s.slice(0, best + 1), s.slice(best + 1)];
}
function diagramSVG(D) {
  const rels = D.rels.filter(r => D.T[key(r.from)] && D.T[key(r.to)]);
  if (!rels.length) return '';
  const used = new Set(); rels.forEach(r => { used.add(key(r.from)); used.add(key(r.to)); });
  const nodes = D.tables.filter(t => used.has(key(t.name))).map((t, i) => ({ t, i, out: [], inn: [] }));
  const NI = new Map(nodes.map(n => [key(n.t.name), n]));
  const edges = rels.map(r => ({ s: NI.get(key(r.to)), d: NI.get(key(r.from)), r }));
  edges.forEach(e => { if (e.s !== e.d) { e.s.out.push(e); e.d.inn.push(e); } });
  // quebra de ciclos (DFS) e ranqueamento por caminho mais longo
  const state = new Map(), back = new Set();
  const dfs = n => { state.set(n, 1); for (const e of n.out) { const st = state.get(e.d); if (st === 1) back.add(e); else if (!st) dfs(e.d); } state.set(n, 2); };
  nodes.forEach(n => { if (!state.get(n)) dfs(n); });
  const fwd = e => e.s !== e.d && !back.has(e);
  const rank = new Map(); const order = [];
  const vis = new Set(); const topo = n => { if (vis.has(n)) return; vis.add(n); n.inn.filter(fwd).forEach(e => topo(e.s)); order.push(n); };
  nodes.forEach(topo);
  order.forEach(n => rank.set(n, Math.max(0, ...n.inn.filter(fwd).map(e => rank.get(e.s) + 1))));
  for (let it = 0; it < 3; it++) nodes.forEach(n => { const ins = n.inn.filter(fwd), outs = n.out.filter(fwd); if (!ins.length && outs.length) rank.set(n, Math.min(...outs.map(e => rank.get(e.d))) - 1); });
  const minR = Math.min(...nodes.map(n => rank.get(n))); nodes.forEach(n => rank.set(n, rank.get(n) - minR));
  const L = []; nodes.forEach(n => (L[rank.get(n)] = L[rank.get(n)] || []).push(n));
  for (let r = 0; r < L.length; r++) L[r] = L[r] || [];
  // ordenação por baricentro
  const pos = new Map(); const setPos = () => L.forEach(l => l.forEach((n, i) => pos.set(n, i / Math.max(1, l.length - 1 || 1))));
  setPos();
  const nb = (n, up) => (up ? n.inn.map(e => e.s) : n.out.map(e => e.d)).concat(up ? n.out.filter(e => rank.get(e.d) < rank.get(n)).map(e => e.d) : n.inn.filter(e => rank.get(e.s) > rank.get(n)).map(e => e.s));
  for (let it = 0; it < 10; it++) {
    const up = it % 2 === 0;
    const rs = up ? [...L.keys()].slice(1) : [...L.keys()].reverse().slice(1);
    for (const r of rs) { const l = L[r]; const bc = new Map(l.map(n => { const ns = nb(n, up); return [n, ns.length ? ns.reduce((s, m) => s + pos.get(m), 0) / ns.length : pos.get(n)]; })); l.sort((a, b) => bc.get(a) - bc.get(b)); l.forEach((n, i) => pos.set(n, i / Math.max(1, l.length - 1))); }
  }
  // quebra de camadas largas em linhas
  const MAXROW = 6, rows = [];
  L.forEach(l => { for (let i = 0; i < l.length; i += MAXROW) rows.push(l.slice(i, i + MAXROW)); });
  const CW = 6.9, LH = 16, PADX = 14, PADY = 9, GAPX = 36, GAPY = 78;
  nodes.forEach(n => { n.lines = splitLabel(n.t.name); n.w = Math.round(Math.max(...n.lines.map(s => s.length)) * CW + PADX * 2); n.h = n.lines.length * LH + PADY * 2; });
  let y = 0; rows.forEach((row, ri) => { const h = Math.max(...row.map(n => n.h)); row.forEach(n => { n.row = ri; n.y = y + (h - n.h) / 2; }); y += h + GAPY; });
  const H = y - GAPY;
  const rowW = row => row.reduce((s, n) => s + n.w, 0) + GAPX * (row.length - 1);
  const W0 = Math.max(...rows.map(rowW));
  rows.forEach(row => { let x = (W0 - rowW(row)) / 2; row.forEach(n => { n.x = x; x += n.w + GAPX; }); });
  for (let it = 0; it < 6; it++) {
    rows.forEach(row => {
      const want = row.map(n => { const ns = n.inn.map(e => e.s).concat(n.out.map(e => e.d)).filter(m => m !== n && m.row !== n.row); return ns.length ? ns.reduce((s, m) => s + m.x + m.w / 2, 0) / ns.length - n.w / 2 : n.x; });
      for (let i = 0; i < row.length; i++) row[i].x = Math.max(want[i], i ? row[i - 1].x + row[i - 1].w + GAPX : -1e9);
      for (let i = row.length - 2; i >= 0; i--) row[i].x = Math.min(row[i].x, row[i + 1].x - row[i].w - GAPX);
    });
  }
  const minX = Math.min(...nodes.map(n => n.x)); nodes.forEach(n => n.x -= minX);
  const W = Math.max(...nodes.map(n => n.x + n.w));
  const P = 24;
  // arestas: pontos de conexão distribuídos ao longo das bordas, ordenados pela posição do outro nó
  const cx = n => n.x + n.w / 2;
  nodes.forEach(n => {
    const bottom = [], top = [];
    for (const e of edges) {
      if (e.s === e.d) continue;
      if (e.s === n) (e.d.row >= n.row ? bottom : top).push({ e, end: 's', o: e.d });
      if (e.d === n) (e.s.row > n.row || e.s.row === n.row ? bottom : top).push({ e, end: 'd', o: e.s });
    }
    [bottom, top].forEach(list => { list.sort((a, b) => cx(a.o) - cx(b.o)); list.forEach((it, i) => { it.e[it.end + 'x'] = n.x + n.w * (i + 1) / (list.length + 1); }); });
  });
  let paths = '', labels = '';
  for (const e of edges) {
    const a = e.s, b = e.d;
    let x1, y1, x2, y2, c1x, c1y, c2x, c2y;
    if (a === b) continue;
    x1 = e.sx; x2 = e.dx;
    if (b.row > a.row) { y1 = a.y + a.h; y2 = b.y; const dy = (y2 - y1) / 2; c1x = x1; c1y = y1 + dy; c2x = x2; c2y = y2 - dy; }
    else if (b.row < a.row) { y1 = a.y; y2 = b.y + b.h; const dy = (y1 - y2) / 2; c1x = x1; c1y = y1 - dy; c2x = x2; c2y = y2 + dy; }
    else { y1 = a.y + a.h; y2 = b.y + b.h; const dip = 34 + Math.abs(x2 - x1) * 0.08; c1x = x1; c1y = y1 + dip; c2x = x2; c2y = y2 + dip; }
    const r = e.r, warn = r.card === 'N:N' || r.both;
    paths += `<path d="M${(x1 + P).toFixed(1)},${(y1 + P).toFixed(1)} C${(c1x + P).toFixed(1)},${(c1y + P).toFixed(1)} ${(c2x + P).toFixed(1)},${(c2y + P).toFixed(1)} ${(x2 + P).toFixed(1)},${(y2 + P).toFixed(1)}" fill="none" stroke="#888" stroke-width="1"${r.active ? '' : ' stroke-dasharray="4 3"'} marker-end="url(#ah)"${r.both ? ' marker-start="url(#ahs)"' : ''}><title>${esc(r.to + '[' + r.toCol + '] → ' + r.from + '[' + r.fromCol + '] · ' + r.card + (r.active ? '' : ' · inativo') + (r.both ? ' · bidirecional' : ''))}</title></path>`;
    const mx = (x1 + 3 * c1x + 3 * c2x + x2) / 8 + P, my = (y1 + 3 * c1y + 3 * c2y + y2) / 8 + P;
    const lw = r.card.length * 6.6 + 8;
    labels += `<rect x="${(mx - lw / 2).toFixed(1)}" y="${(my - 8).toFixed(1)}" width="${lw.toFixed(1)}" height="16" rx="3" fill="#fff" fill-opacity=".85"/><text x="${mx.toFixed(1)}" y="${(my + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="${warn ? '#e52207' : '#333'}">${r.card}</text>`;
  }
  let boxes = '';
  for (const n of nodes) {
    const tx = n.x + n.w / 2 + P, ty = n.y + P + PADY + 12;
    boxes += `<a href="#${n.t.id}"><g><title>${esc(n.t.name)}</title><rect x="${(n.x + P).toFixed(1)}" y="${(n.y + P).toFixed(1)}" width="${n.w}" height="${n.h}" rx="3" fill="#EDF5FF" stroke="#1351B4" stroke-width="1"/>` +
      n.lines.map((s, i) => `<text x="${tx.toFixed(1)}" y="${(ty + i * LH).toFixed(1)}" text-anchor="middle" font-size="12.5" fill="#071D41">${esc(s)}</text>`).join('') + '</g></a>';
  }
  const VW = W + P * 2, VH = H + P * 2 + 40;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW.toFixed(0)} ${VH.toFixed(0)}" width="100%" style="max-width:${VW.toFixed(0)}px;font-family:Rawline,Raleway,Arial,sans-serif" role="img" aria-label="Diagrama de relacionamentos do modelo">` +
    `<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#888"/></marker><marker id="ahs" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M10,0L0,5L10,10z" fill="#888"/></marker></defs>` +
    paths + labels + boxes + '</svg>';
}

function pageMapSVG(pg) {
  const W = pg.w || 1280, H = pg.h || 720;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${Math.min(640, W)}" role="img" aria-label="Disposição dos visuais na página"><rect x="0" y="0" width="${W}" height="${H}" fill="#f8f8f8" stroke="#ccc"/>`;
  const fs = Math.max(16, Math.round(W / 32));
  for (const v of pg.visuals) {
    const p = v.pos, x = +p.x || 0, y = +p.y || 0, w = Math.max(4, +p.width || 0), h = Math.max(4, +p.height || 0);
    s += `<g><title>${esc(v.n + '. ' + v.label + (v.title ? ' — ' + titleText(v) : ''))}</title><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${v.deco ? '#e6e6e6' : '#EDF5FF'}" stroke="${v.deco ? '#888' : '#1351B4'}" stroke-width="${Math.max(1, W / 640)}"${v.hidden ? ' stroke-dasharray="6 4"' : ''}/>` +
      `<text x="${x + w / 2}" y="${y + h / 2 + fs / 3}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${v.deco ? '#636363' : '#0c326f'}" font-family="Rawline,Raleway,Arial,sans-serif">${v.n}</text></g>`;
  }
  return s + '</svg>';
}

/* ===================== renderização ===================== */
const ICON = {
  menu: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  down: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  theme: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor"/></svg>',
  close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  right: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2"/></svg>'
};
const tref = t => t ? `<a href="#${t.id}" class="tref">${wbr(t.name)}</a>` : '';
const trefN = (D, name) => { const t = D.T[key(name)]; return t ? tref(t) : wbr(name); };
const mref = m => `<a href="#${m.id}" class="mref">${esc(m.name)}</a>`;
const code = (txt, lang) => `<pre class="code" data-lang="${lang}"><code>${esc(txt)}</code></pre>`;
/* ===================== camada de linguagem simples ===================== */
const GLOSS = [
  ['modelo', 'Modelo semântico', 'Conjunto de tabelas, ligações e cálculos que o Power BI usa para montar o relatório. É a base por trás dos gráficos.'],
  ['tabela', 'Tabela', 'Conjunto de registros (linhas) que guardam as mesmas informações (colunas), como uma planilha.'],
  ['coluna', 'Coluna', 'Um tipo de informação dentro de uma tabela, como “data de envio” ou “valor total”.'],
  ['coluna-calc', 'Coluna calculada', 'Coluna criada dentro do Power BI por uma fórmula DAX. É calculada linha a linha quando os dados são atualizados.'],
  ['medida', 'Medida', 'Fórmula que calcula um indicador (soma, contagem, percentual…) no momento em que o relatório é usado, respeitando os filtros selecionados.'],
  ['dax', 'DAX', 'Linguagem de fórmulas do Power BI, usada em medidas, colunas calculadas e tabelas calculadas.'],
  ['pq', 'Power Query (M)', 'Etapa de preparação dos dados: conecta-se à fonte, filtra, renomeia e ajusta tipos antes de carregar as tabelas. A linguagem dessa etapa se chama M.'],
  ['sql', 'Consulta nativa (SQL)', 'Consulta escrita diretamente na linguagem do banco de dados e executada na própria fonte.'],
  ['param', 'Parâmetro', 'Valor configurável usado pelas consultas, como o endereço do servidor ou o nome do banco.'],
  ['rel', 'Relacionamento', 'Ligação entre duas tabelas por uma coluna em comum (a chave). É o que permite cruzar as informações das duas.'],
  ['chave', 'Chave', 'Coluna usada para ligar uma tabela a outra, normalmente um código ou identificador.'],
  ['card', 'Cardinalidade', 'Quantos registros de cada lado se correspondem: N:1 (muitos para um), 1:1 (um para um) ou N:N (muitos para muitos).'],
  ['filtro', 'Direção do filtro', 'Sentido em que uma seleção feita em uma tabela se propaga para a outra: em um sentido ou nos dois.'],
  ['inativo', 'Relacionamento inativo', 'Ligação que existe no modelo, mas fica desligada; só é usada quando uma medida a ativa com a função USERELATIONSHIP.'],
  ['fato', 'Tabela fato', 'Tabela que registra acontecimentos ou movimentos (ex.: obras, pagamentos). Costuma ter muitas linhas que apontam para os cadastros.'],
  ['dim', 'Tabela dimensão', 'Tabela de cadastro que descreve itens (ex.: programas, municípios). É usada para filtrar e agrupar os fatos.'],
  ['autodate', 'Tabela automática de data', 'Tabela oculta que o Power BI cria para cada coluna de data quando a opção “Data/hora automática” está ligada. Permite navegar por ano, trimestre, mês e dia.'],
  ['import', 'Modo Import', 'Os dados são copiados para dentro do Power BI a cada atualização. O relatório não consulta a fonte em tempo real.'],
  ['dq', 'DirectQuery', 'Os dados ficam na fonte e são consultados a cada interação com o relatório.'],
  ['rls', 'RLS (segurança em nível de linha)', 'Regras que limitam quais linhas cada perfil de usuário pode ver no relatório.'],
  ['visual', 'Visual', 'Elemento do relatório que exibe dados: gráfico, tabela, cartão, mapa, segmentação etc.'],
  ['slicer', 'Segmentação de dados', 'Visual que funciona como um filtro clicável na página.'],
  ['filtro-pg', 'Filtro de página / de relatório', 'Filtro configurado no painel de filtros que vale para todos os visuais de uma página ou do relatório inteiro.'],
  ['tooltip', 'Página de dica de ferramenta', 'Página oculta exibida como um balão quando o usuário passa o mouse sobre um visual.']
];
const GI = Object.fromEntries(GLOSS.map(g => [g[0], g]));
const term = (id, text) => { const g = GI[id]; return g ? `<a href="#gl-${id}" class="term" title="${esc(g[2])}">${text || esc(g[1])}</a>` : text; };
const intro = (...ps) => `<div class="intro"><b class="lab">Em resumo</b>${ps.map(p => `<p>${p}</p>`).join('')}</div>\n`;
const CARD_WORDS = { 'N:1': 'muitos para um', '1:N': 'um para muitos', '1:1': 'um para um', 'N:N': 'muitos para muitos' };
const MODE_PLAIN = {
  'Import': 'os dados são <b>copiados para o Power BI</b> a cada atualização; o relatório não consulta a fonte em tempo real',
  'DirectQuery': 'os dados são <b>consultados diretamente na fonte</b> a cada interação com o relatório',
  'Dual': 'as tabelas funcionam como cópia ou como consulta direta, conforme a necessidade de cada visual',
  'Direct Lake': 'os dados são lidos diretamente dos arquivos do lakehouse no Fabric, sem cópia prévia'
};

// Significado provável de colunas a partir de prefixos comuns de nomenclatura
const PREFIX = { id: 'Identificador', cd: 'Código', cod: 'Código', nm: 'Nome', no: 'Nome', ds: 'Descrição', desc: 'Descrição', tx: 'Texto', dt: 'Data', data: 'Data', dh: 'Data e hora', hr: 'Hora', vl: 'Valor', valor: 'Valor', qt: 'Quantidade', qtd: 'Quantidade', nr: 'Número', num: 'Número', sg: 'Sigla', in: 'Indicador / situação', fl: 'Indicador (sim/não)', tp: 'Tipo', st: 'Situação', sit: 'Situação', pc: 'Percentual', perc: 'Percentual', pct: 'Percentual', ano: 'Ano', mes: 'Mês', ed: 'Endereço', end: 'Endereço', cnpj: 'CNPJ', cpf: 'CPF', email: 'E-mail', url: 'Endereço web', lat: 'Latitude', lon: 'Longitude', lng: 'Longitude', ind: 'Indicador', obs: 'Observação', uf: 'UF' };
function humanCol(name) {
  const parts = String(name).split(/[_\s]+/).filter(Boolean);
  if (parts.length < 2) return null;
  const p = PREFIX[fold(parts[0])];
  return p ? p + ' — ' + parts.slice(1).join(' ') : null;
}

// Papel da tabela no modelo (heurística por relacionamentos)
function tableRole(t, isHost) {
  if (isHost) return { label: 'Tabela de medidas', hint: 'guarda apenas as medidas (indicadores); não tem dados próprios' };
  if (!t.rels.length) return { label: 'Tabela isolada', hint: 'não se liga a nenhuma outra tabela; costuma servir para parâmetros, controle ou cálculos auxiliares' };
  const one = t.rels.filter(r => key(r.to) === key(t.name) && r.tc === 'one' && key(r.from) !== key(t.name)).length;
  const many = t.rels.filter(r => key(r.from) === key(t.name) && r.fc === 'many').length;
  if (one && !many) return { label: 'Dimensão (cadastro)', hint: 'descreve itens únicos que outras tabelas referenciam', g: 'dim' };
  if (many && !one) return { label: 'Fato (registros)', hint: 'registra acontecimentos ou movimentos que apontam para os cadastros', g: 'fato' };
  return { label: 'Intermediária', hint: 'funciona como cadastro para algumas tabelas e como registro para outras' };
}

// Frase simples para um relacionamento
function relSentence(r) {
  const A = '<b>' + esc(r.from) + '</b>', B = '<b>' + esc(r.to) + '</b>', ca = '<code>' + esc(r.fromCol) + '</code>';
  let s;
  if (r.card === 'N:1') s = `Cada registro de ${A} aponta para um único registro de ${B}, pela coluna ${ca}.`;
  else if (r.card === '1:1') s = `Cada registro de ${A} corresponde a exatamente um registro de ${B}, pela coluna ${ca}.`;
  else if (r.card === 'N:N') s = `Registros de ${A} e de ${B} podem corresponder a vários registros um do outro (coluna ${ca}).`;
  else s = `Cada registro de ${B} aponta para um único registro de ${A}, pela coluna ${ca}.`;
  if (r.both) s += ' Filtros aplicados em qualquer uma das duas tabelas afetam a outra.';
  if (!r.active) s += ' A ligação está desligada e só é usada quando uma medida a ativa.';
  return s;
}

// Leitura automática de uma medida DAX (padrões simples)
const AGG = { SUM: 'Soma de', AVERAGE: 'Média de', MIN: 'Menor valor de', MAX: 'Maior valor de', DISTINCTCOUNT: 'Quantidade de valores distintos de', DISTINCTCOUNTNOBLANK: 'Quantidade de valores distintos de', COUNT: 'Quantidade de valores preenchidos em', COUNTA: 'Quantidade de valores preenchidos em', COUNTBLANK: 'Quantidade de valores vazios em', MEDIAN: 'Mediana de' };
const AGGX = { SUMX: 'Soma', AVERAGEX: 'Média', MINX: 'Menor valor', MAXX: 'Maior valor', COUNTX: 'Contagem' };
function describeMeasure(m, D) {
  if (m.cat && m.cat.id === 'cat-html') return 'Gera código HTML/SVG que é exibido por um visual personalizado no relatório.';
  if (m.cat && m.cat.id === 'cat-cor') return 'Retorna uma cor, usada na formatação condicional de algum visual.';
  if (m.cat && m.cat.id === 'cat-teste') return 'Medida de teste ou diagnóstico, usada para conferência durante o desenvolvimento.';
  let e = (m.expr || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"])\/\/.*$/gm, '$1').replace(/^\s*--.*$/gm, '').trim();
  const varMode = /^VAR\b/i.test(e);
  if (varMode) { const i = e.search(/\bRETURN\b(?![\s\S]*\bRETURN\b)/i); if (i >= 0) e = e.slice(i + 6).trim(); }
  const colRef = s => { const x = /^(?:'((?:[^']|'')+)'|([A-Za-z_][\w]*))\s*\[([^\]]+)\]$/.exec(s.trim()); return x ? { t: (x[1] || x[2]).replace(/''/g, "'"), c: x[3] } : null; };
  const msRef = s => { const x = /^\[([^\]]+)\]$/.exec(s.trim()); return x && D.MI[key(x[1])] ? D.MI[key(x[1])] : null; };
  const tbl = s => { const x = /^(?:'((?:[^']|'')+)'|([A-Za-z_][\w]*))$/.exec(s.trim()); const n = x && (x[1] || x[2]); return n && D.T[key(n)] ? D.T[key(n)].name : null; };
  const colTxt = c => `<code>${esc(c.c)}</code> (${esc(c.t)})`;
  const lc = x => x.charAt(0).toLowerCase() + x.slice(1);
  const contr = (p, x) => { x = lc(x); const m = /^(o|a|os|as) /.exec(x); if (!m) return p + ' ' + x; const map = { de: { o: 'do', a: 'da', os: 'dos', as: 'das' }, por: { o: 'pelo', a: 'pela', os: 'pelos', as: 'pelas' } }; return map[p][m[1]] + x.slice(m[1].length); };
  function desc(s, depth) {
    s = s.trim(); if (depth > 4 || !s) return null;
    while (/^\(([\s\S]*)\)$/.test(s) && callArgs(s, 0).end === s.length - 1) s = s.slice(1, -1).trim();
    const ms = msRef(s); if (ms) return `o valor da medida “${esc(ms.name)}”`;
    const c = colRef(s); if (c) return 'a coluna ' + colTxt(c);
    if (/^-?\d+([.,]\d+)?$/.test(s) || /^"(?:[^"]|"")*"$/.test(s)) return 'um valor fixo';
    const ar = /^\[([^\]]+)\]\s*([-+*/])\s*\[([^\]]+)\]$/.exec(s);
    if (ar && D.MI[key(ar[1])] && D.MI[key(ar[3])]) return `“${esc(ar[1])}” ${{ '-': 'menos', '+': 'mais', '*': 'multiplicado por', '/': 'dividido por' }[ar[2]]} “${esc(ar[3])}”`;
    const f = /^([A-Za-z][A-Za-z0-9.]*)\s*\(/.exec(s); if (!f) return null;
    const open = s.indexOf('('), ca = callArgs(s, open); if (ca.end !== s.length - 1) return null;
    const fn = f[1].toUpperCase(), a = ca.args.map(x => x.text);
    if (AGG[fn] && a.length === 1) { const c = colRef(a[0]); return c ? AGG[fn] + ' ' + colTxt(c) : null; }
    if (fn === 'COUNTROWS' && a.length === 1) { const t = tbl(a[0]); if (t) return `Quantidade de linhas de <b>${esc(t)}</b>`; if (/^FILTER\s*\(/i.test(a[0])) { const fa = callArgs(a[0], a[0].indexOf('(')).args; const t2 = fa[0] && tbl(fa[0].text); return 'Quantidade de linhas' + (t2 ? ` de <b>${esc(t2)}</b>` : '') + ' que atendem a uma condição'; } if (/^(VALUES|DISTINCT)\s*\(/i.test(a[0])) { const inner = callArgs(a[0], a[0].indexOf('(')).args[0]; const c = inner && colRef(inner.text); return c ? 'Quantidade de valores distintos de ' + colTxt(c) : null; } return null; }
    if (AGGX[fn] && a.length === 2) { const t = tbl(a[0]); const inner = desc(a[1], depth + 1); return `${AGGX[fn]}, linha a linha${t ? ` em <b>${esc(t)}</b>` : ''}, ${contr('de', inner || 'uma expressão')}`; }
    if (fn === 'CALCULATE' && a.length >= 1) {
      const base = desc(a[0], depth + 1); if (!base) return null;
      if (a.length === 1) return base;
      const conds = a.slice(1).map(x => { const k = /^(?:'((?:[^']|'')+)'|([A-Za-z_]\w*))\s*\[([^\]]+)\]\s*(=|<>|>=|<=|>|<)\s*("(?:[^"]|"")*"|-?\d+(?:[.,]\d+)?|TRUE\(\)|FALSE\(\)|BLANK\(\))$/i.exec(x.trim()); return k ? `<code>${esc(k[3])}</code> ${esc(k[4])} ${esc(k[5])}` : null; });
      return base + (conds.every(Boolean) ? ', considerando apenas ' + conds.join(' e ') : ', com filtros ou ajustes de contexto (ver fórmula)');
    }
    if (fn === 'DIVIDE' && a.length >= 2) { const x = desc(a[0], depth + 1), y = desc(a[1], depth + 1); return x && y ? `Divisão ${contr('de', x)} ${contr('por', y)}` : null; }
    if (fn === 'FORMAT' && a.length >= 1) { const x = desc(a[0], depth + 1); return x ? `Texto formatado para exibição a partir ${contr('de', x)}` : 'Texto formatado para exibição'; }
    if (fn === 'SELECTEDVALUE' && a.length >= 1) { const c = colRef(a[0]); return c ? 'Valor selecionado no filtro para ' + colTxt(c) : null; }
    if (fn === 'COALESCE' && a.length >= 2) { const x = desc(a[0], depth + 1); return x ? x + ' (ou um valor padrão quando vazio)' : null; }
    if (fn === 'IF' || fn === 'SWITCH') return 'Resultado condicional: escolhe o valor conforme regras definidas na fórmula';
    return null;
  }
  let d = desc(e, 0);
  if (d) { d = d.charAt(0).toUpperCase() + d.slice(1); return d + '.'; }
  const tabs = [...m.refTables.keys()];
  return 'Cálculo composto' + (tabs.length ? ' que lê dados de ' + tabs.map(t => '<b>' + esc(t) + '</b>').join(', ') : '') + (m.deps.length ? (tabs.length ? ' e' : '') + ' usa ' + (m.deps.length === 1 ? 'a medida' : 'as medidas') + ' ' + m.deps.map(x => '“' + esc(x.name) + '”').join(', ') : '') + '. Detalhes na fórmula.';
}
const stripTags = s => String(s).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&');

const sec = (id, n, title, body, open, badge) => `<details class="sec" id="${id}"${open ? ' open' : ''}><summary><h2><span class="num">${n}</span>${title}${badge ? ' ' + badge : ''}</h2><span class="acc-ico" aria-hidden="true"></span></summary><div class="sec-body">\n${body}</div></details>\n`;

function relSituation(r) {
  const b = [];
  if (!r.active) b.push('<span class="badge warn">Inativa</span>');
  if (r.card === 'N:N') b.push('<span class="badge alert">Muitos-para-muitos</span>');
  if (r.both) b.push('<span class="badge alert">Filtro nos dois sentidos</span>');
  return b.length ? b.join(' ') : '<span class="muted">Ativa</span>';
}
function fieldChip(r, D) {
  const lvl = r.level ? ' › ' + esc(r.level) : '';
  if (r.kind === 'measure') return `<span class="chip ms" title="Medida (${esc(r.m.table)})"><a href="#${r.m.id}" class="mref">${esc(r.m.name)}</a></span>`;
  if (r.kind === 'column') return `<span class="chip col" title="${esc(r.t.name + '[' + r.c.name + ']')}"><a href="#${r.t.id}" class="tref"><span class="tn">${wbr(r.t.name)}</span>[${wbr(r.c.name)}]</a>${lvl}</span>`;
  return `<span class="chip miss" title="Campo não encontrado no modelo">${esc(r.label)}${lvl}</span>`;
}

/* Tabela no padrão br-table do Design System gov.br */
function brTable(o) {
  const head = o.head ? '<thead><tr>' + o.head.map(h => { h = Array.isArray(h) ? h : [h]; return `<th scope="col"${h[1] ? ` class="${h[1]}"` : ''}${h[2] ? ` title="${esc(h[2])}"` : ''}>${h[0]}</th>`; }).join('') + '</tr></thead>' : '';
  const top = o.title ? `<div class="table-header"><div class="top-bar"><div class="table-title">${o.title}</div></div></div>` : '';
  return `<div class="br-table${o.density ? ' ' + o.density : ''}${o.cls ? ' ' + o.cls : ''}"${o.id ? ` id="${o.id}"` : ''}>${top}<div class="responsive"><table>${o.title ? `<caption>${esc(stripTags(o.title))}</caption>` : ''}${head}<tbody>\n${o.rows}</tbody></table></div></div>\n`;
}
const td = (v, cls, attrs) => `<td${cls ? ` class="${cls}"` : ''}${attrs ? ' ' + attrs : ''}>${v}</td>`;
const titleText = v => v.title ? (v.title.dyn ? 'definido pela medida “' + v.title.dyn + '”' : v.title.text) : '';

function render(D, runtime) {
  const o = D.opts, R = D.report;
  const isHost = t => t.measures.length > 0 && t.cols.concat(t.calc).every(c => c.hidden);
  const nCols = D.tables.reduce((s, t) => s + (isHost(t) ? 0 : t.cols.length + t.calc.length), 0), nCalc = D.tables.reduce((s, t) => s + t.calc.length, 0);
  const allCols = D.tables.filter(t => !isHost(t)).flatMap(t => t.cols.concat(t.calc));
  const crumb = o.crumb || 'Documentação técnica';
  const hasDax = D.tables.some(t => t.lang === 'dax');
  D.measures.forEach(m => m.plain = m.desc ? esc(m.desc) : describeMeasure(m, D));
  D.tables.forEach(t => t.role = tableRole(t, isHost(t)));
  const NONE = '<span class="muted">—</span>';

  /* ---- 1. visão geral ---- */
  const conns = new Map();
  D.tables.forEach(t => { const og = t.origin; if (!og.conn) return; const k = og.conn + '|' + (og.server || '') + '|' + (og.db || ''); if (!conns.has(k)) conns.set(k, og); });
  const connTxt = [...conns.values()].map(og => esc(og.conn) + (og.db ? ' · banco <code>' + esc(og.db) + '</code>' : '') + (og.server ? ' · servidor <code>' + esc(og.serverShown) + '</code>' : '') + (og.serverParam ? ' <span class="muted">(parâmetro ' + esc(og.serverParam) + ')</span>' : '')).join('<br>') || '<span class="muted">Sem fontes externas identificadas</span>';
  const modes = {}; D.tables.forEach(t => modes[t.mode] = (modes[t.mode] || 0) + 1);
  const modeKeys = Object.keys(modes);
  const modeTxt = modeKeys.length === 1 ? esc(modeKeys[0]) + ' (todas as tabelas)' : modeKeys.map(k => esc(k) + ' · ' + modes[k]).join(' · ');
  const nHidPg = R ? R.pages.filter(p => p.hidden).length : 0;
  const pagesTxt = R ? `${plural(R.pages.length, 'página')}${nHidPg ? ' (' + nHidPg + ' oculta' + (nHidPg > 1 ? 's' : '') + ')' : ''} · ${plural(R.nVis, 'visual', 'visuais')} de dados${R.nDeco ? ' + ' + R.nDeco + ' decorativo(s)/navegação' : ''} — ver <a href="#paginas">seção 6</a>` : '<span class="muted">Relatório não incluído</span>';
  const pct = (a, b) => b ? `${a}/${b}` : '—';

  const connNames = [...new Set([...conns.values()].map(og => og.conn + (og.db ? ' (banco ' + og.db + ')' : '')))];
  const nCalcT = D.tables.filter(t => t.lang === 'dax' && !isHost(t)).length;
  const nDataT = D.tables.filter(t => !isHost(t)).length;
  const p1 = `O modelo <b>${esc(D.name)}</b> reúne <b>${plural(nDataT, 'tabela')} de dados</b>${connNames.length ? ', lidas de ' + connNames.map(esc).join(', ') : ''}${nCalcT ? `, das quais ${nCalcT === 1 ? 'uma é criada' : nCalcT + ' são criadas'} dentro do próprio Power BI` : ''}. ${modeKeys.length === 1 ? (MODE_PLAIN[modeKeys[0]] || '').replace(/^./, c => c.toUpperCase()) + ' (' + term(modeKeys[0] === 'DirectQuery' ? 'dq' : 'import', 'modo ' + esc(modeKeys[0])) + ').' : 'Parte das tabelas é copiada para o Power BI e parte é consultada diretamente na fonte.'}`;
  const lcl = l => /^.[A-Z]/.test(l) ? l : l.charAt(0).toLowerCase() + l.slice(1);
  const catTxt = D.cats.length > 1 ? ': ' + D.cats.map(c => c.items.length + ' de ' + lcl(c.label)).join(', ') : '';
  const p2 = `Sobre esses dados, o modelo calcula <b>${plural(D.measures.length, 'indicador', 'indicadores')}</b> (${term('medida', 'medidas')})${catTxt}. As tabelas se ligam por <b>${plural(D.rels.length, term('rel', 'relacionamento'), term('rel', 'relacionamentos'))}</b>.`;
  const p3 = (R ? `O relatório tem <b>${plural(R.pages.length, 'página')}</b>${nHidPg ? ` (${nHidPg} oculta${nHidPg > 1 ? 's' : ''})` : ''} com <b>${plural(R.nVis, 'visual', 'visuais')}</b> de dados — gráficos, tabelas, cartões e filtros. ` : '') +
    (D.roles.length ? `Há <b>${plural(D.roles.length, 'perfil', 'perfis')} de acesso</b> (${term('rls', 'RLS')}) que limitam quais dados cada grupo de usuários vê.` : `Não há regras de restrição por perfil (${term('rls', 'RLS')}): todas as pessoas com acesso ao relatório veem os mesmos dados.`);
  const th_ = R && R.theme;
  const themeTxt = th_ ? (th_.kind === 'custom'
      ? `${esc(th_.name)} <span class="muted">(tema personalizado${th_.base ? ', aplicado sobre o tema base ' + esc(th_.base) : ''})</span>` + (th_.file && (th_.fromJson || th_.name !== th_.file) ? `<div class="muted note">Arquivo interno do tema: <code>${esc(th_.file)}</code></div>` : '')
      : `Tema padrão do Power BI <span class="muted">(${esc(th_.name)})</span>`) : '';
  const meta = [
    ['Arquivo', esc(D.fileName), 'Nome do arquivo usado para gerar este documento.'],
    ['Modelo', esc(D.name), 'Nome do modelo semântico: o conjunto de tabelas, ligações e cálculos por trás do relatório.'],
    ['Fontes de dados', connTxt, 'Sistemas de onde os dados são lidos: tipo de conexão, banco de dados e servidor.'],
    D.params.length ? [term('param', 'Parâmetros') + ' do Power Query', D.params.map(p => '<code>' + esc(p.name) + '</code> = ' + esc(p.shown)).join('<br>'), 'Valores configuráveis usados pelas consultas (ex.: endereço do servidor), como estavam quando o arquivo foi exportado.'] : null,
    ['Modo de armazenamento', modeTxt, 'Import: os dados são copiados para o Power BI a cada atualização. DirectQuery: o relatório consulta a fonte a cada clique.'],
    ['Páginas e visuais do relatório', pagesTxt, 'Quantidade de telas do relatório e de elementos que exibem dados. Decorativos são textos, imagens, formas e botões.'],
    th_ ? ['Tema do relatório', themeTxt, 'Conjunto de cores, fontes e estilos aplicado a todos os visuais do relatório.'] : null,
    R && R.custom.length ? ['Visuais personalizados', R.custom.map(esc).join(', '), 'Visuais instalados à parte, fora dos nativos do Power BI. Podem ser bloqueados pela administração do Power BI do órgão.'] : null,
    ['Descrições preenchidas', `tabelas ${pct(D.tables.filter(t => t.desc).length, D.tables.length)} · colunas ${pct(allCols.filter(c => c.desc).length, allCols.length)} · medidas ${pct(D.measures.filter(m => m.desc).length, D.measures.length)}`, 'Quantos itens têm a descrição oficial preenchida no Power BI (preenchidos/total). Quanto maior, mais completo fica este documento.'],
    D.compat ? ['Nível de compatibilidade', esc(D.compat) + (D.culture ? ' · cultura ' + esc(D.culture) : ''), 'Versão do formato interno do modelo, usada por ferramentas técnicas de publicação. A cultura é o idioma e a região que definem os formatos de data e número.'] : null,
    D.pbiVersion ? ['Versão do Power BI Desktop', esc(D.pbiVersion), 'Versão do programa que salvou o arquivo pela última vez.'] : null,
    o.hideDate
      ? ['Geração', 'Hipermodelo ' + esc(HM_VERSION) + ', a partir do arquivo ' + esc(D.fileName), 'Ferramenta e arquivo usados para gerar este documento.']
      : ['Geração', fmtDate(D.generated) + ', com o Hipermodelo ' + esc(HM_VERSION) + ', a partir do arquivo ' + esc(D.fileName), 'Quando este documento foi gerado. Não indica a data dos dados nem da última atualização do painel.']
  ].filter(Boolean);
  const kpis = [
    [D.tables.length, 'tabelas'], [D.measures.length, 'medidas (indicadores calculados)'], [nCols, `colunas (${nCalc} calculadas)`],
    [D.rels.length, 'relacionamentos entre tabelas'], [D.auto.length, 'tabelas automáticas de data'], [D.roles.length, 'perfis de acesso (RLS)']
  ];
  if (R) kpis.push([R.pages.length, 'páginas do relatório'], [R.nVis, 'visuais de dados']);
  const guide = [
    ['visao', '1. Visão geral', 'O que é o modelo e seus números gerais', 'Todos'],
    ['fontes', '2. Fontes e linhagem', 'De onde vêm os dados e que tratamentos recebem', 'Gestão e engenharia de dados'],
    ['relac', '3. Modelo e relacionamentos', 'Como as tabelas se ligam e quem pode ver o quê', 'Analistas e desenvolvedores de BI'],
    ['tabelas', '4. Dicionário de dados', 'O que cada tabela e cada coluna guarda', 'Analistas e áreas de negócio'],
    ['medidas', '5. Catálogo de medidas', 'O que cada indicador calcula (em texto) e a fórmula exata', 'Áreas de negócio e desenvolvedores'],
    R ? ['paginas', '6. Páginas e visuais', 'O que aparece em cada tela do relatório e de onde vem', 'Usuários do relatório e homologação'] : null,
    ['glossario', (R ? '7' : '6') + '. Glossário', 'Explicação dos termos técnicos usados', 'Quem não é da área de dados']
  ].filter(Boolean);
  let s1 = '<h3 class="first">Guia de leitura</h3>\n' + brTable({ cls: 'guide', head: ['Seção', 'Responde a', 'Indicada para'], rows: guide.map(g => '<tr>' + td(`<a href="#${g[0]}">${g[1]}</a>`) + td(g[2]) + td(g[3]) + '</tr>\n').join('') });
  s1 += `<h3>Resumo</h3>\n<div class="lead"><p>${p1}</p><p>${p2}</p><p>${p3}</p></div>\n`;
  s1 += '<div class="kpis">\n' + kpis.map((k, i) => `<div class="kpi k${i + 1}"><b>${k[0]}</b><span>${k[1]}</span></div>`).join('\n') + '\n</div>\n';
  s1 += '<h3>Ficha técnica</h3>\n' + brTable({ cls: 'meta', head: ['Item', 'Valor'], rows: meta.map(r => `<tr><th scope="row">${r[0]}<span class="fexp">${r[2]}</span></th>${td(r[1])}</tr>\n`).join('') });

  /* ---- 2. fontes e linhagem ---- */
  const groupOrder = g => g.startsWith('Importadas') ? 0 : g === 'Direct Lake' ? 1 : g === 'Consulta nativa (SQL)' ? 2 : g === 'Referências a outras consultas' ? 3 : g === 'Tabelas calculadas (DAX)' ? 4 : g.startsWith('Inseridas') ? 5 : g.startsWith('Geradas') ? 6 : 7;
  const groups = new Map(); D.tables.forEach(t => { if (!groups.has(t.origin.group)) groups.set(t.origin.group, []); groups.get(t.origin.group).push(t); });
  const gkeys = [...groups.keys()].sort((a, b) => groupOrder(a) - groupOrder(b));
  const showMode = modeKeys.length > 1;
  const withTr = D.tables.filter(t => t.transforms && t.transforms.length);
  let s2 = intro(`Esta seção mostra <b>de onde vem cada tabela</b> (banco de dados, planilha, consulta SQL ou cálculo dentro do Power BI) e <b>que tratamentos</b> ela recebe antes de chegar ao relatório. Esse caminho da fonte até o relatório é chamado de <i>linhagem</i>.`,
    (modeKeys.length === 1 ? `Neste modelo, ${MODE_PLAIN[modeKeys[0]] || 'as tabelas usam o modo ' + esc(modeKeys[0])}.` : 'Neste modelo há tabelas em modos diferentes (coluna <b>Modo</b>).') +
    (withTr.length ? ` Os tratamentos aparecem em formato <b>de → para</b> na <a href="#depara">tabela 2.2</a>: o que era na origem e como ficou no modelo.` : ''));
  s2 += `<h3 id="origens">2.1 Origem das tabelas</h3>\n<p class="muted">A coluna <b>Tratamentos</b> resume as etapas de ${term('pq', 'Power Query')} aplicadas a cada tabela${hasDax ? '; para tabelas calculadas, mostra de quais tabelas elas derivam' : ''}. A coluna <b>Medidas</b> indica quantas medidas leem dados da tabela.</p>\n`;
  const ncol = showMode ? 6 : 5;
  let rows2 = '';
  for (const g of gkeys) {
    const list = groups.get(g);
    rows2 += `<tr class="grp"><td colspan="${ncol}">${esc(g)} · ${list.length}</td></tr>\n`;
    for (const t of list) {
      let tr = NONE;
      if (t.lang === 'dax') tr = t.derivedFrom && t.derivedFrom.length ? 'Derivada de: ' + t.derivedFrom.map(n => trefN(D, n)).join(', ') : (isHost(t) ? '<span class="muted">Tabela de medidas</span>' : NONE);
      else if (t.transforms && t.transforms.length) tr = (t.origin.native ? 'Consulta SQL nativa (ver ficha)<br>' : '') + `<a href="#tr-${t.id}">${transformSummary(t.transforms)}</a>`;
      else if (t.origin.native) tr = 'Consulta SQL nativa (ver ficha)';
      rows2 += '<tr>' + td(tref(t)) + td(wbr(t.origin.label)) + (showMode ? td(esc(t.mode)) : '') + td(tr) + td(isHost(t) ? 0 : t.cols.length + t.calc.length, 'r') + td(t.measureRefs, 'r') + '</tr>\n';
    }
  }
  s2 += brTable({ cls: 'fontes', head: ['Tabela', 'De onde vem', ...(showMode ? ['Modo'] : []), 'Tratamentos', ['Colunas', 'r'], ['Medidas', 'r', 'Quantidade de medidas que leem dados da tabela']], rows: rows2 });
  s2 += `<h3 id="depara">2.2 Tratamentos no Power Query (de → para)</h3>\n`;
  if (withTr.length) {
    s2 += `<p class="muted">Cada linha é uma etapa de preparação, na ordem em que acontece. <b>De</b> mostra a situação na origem; <b>Para</b>, como o dado chega ao modelo.</p>\n`;
    let rowsTr = '';
    for (const t of withTr) t.transforms.forEach((x, i) => rowsTr += `<tr${i ? '' : ` id="tr-${t.id}"`}>` + (i ? '' : td(tref(t), 'tg', `rowspan="${t.transforms.length}"`)) + td(esc(x.k)) + td(x.de) + td('<span class="arr" aria-hidden="true">→</span>', 'c ar') + td(x.para) + '</tr>\n');
    s2 += brTable({ cls: 'depara', density: 'small', head: ['Tabela', 'Tratamento', 'De', ['', 'c ar'], 'Para'], rows: rowsTr });
  } else s2 += '<p class="muted">Nenhum tratamento identificado no Power Query: as tabelas chegam ao modelo como estão na origem.</p>\n';
  if (D.params.length || D.queries.length) {
    s2 += `\n<h3>2.3 ${term('param', 'Parâmetros')} e consultas auxiliares</h3>\n<p class="muted">Valores e consultas usados na preparação dos dados que não viram tabelas no modelo.</p>\n`;
    let rp = '';
    D.params.forEach(p => rp += '<tr>' + td('<code>' + esc(p.name) + '</code>') + td('Parâmetro' + (p.ptype ? ' · ' + esc(p.ptype) : '')) + td(esc(p.shown)) + '</tr>\n');
    D.queries.forEach(q => rp += '<tr>' + td('<code>' + esc(q.name) + '</code>') + td('Consulta (não carregada no modelo)') + td(`<details class="box"><summary>ver código (M)</summary>${code(q.exprShown, 'm')}</details>`) + '</tr>\n');
    s2 += brTable({ head: ['Nome', 'Tipo', 'Valor / expressão'], rows: rp });
  }

  /* ---- 3. modelo e relacionamentos ---- */
  const svg = diagramSVG(D);
  const isolated = D.tables.filter(t => !t.rels.length);
  let s3 = intro(`As tabelas do modelo se conectam por ${term('rel', 'relacionamentos')}: uma coluna em comum (a ${term('chave', 'chave')}) liga, por exemplo, cada obra ao seu município. É isso que permite que um filtro escolhido no relatório afete todas as tabelas relacionadas.`,
    `Em geral, há tabelas de cadastro (${term('dim', 'dimensões')}) e tabelas de registros (${term('fato', 'fatos')}). O filtro “escorre” do cadastro para os registros.`);
  s3 += `<h3 id="diagrama">3.1 Diagrama do modelo</h3>\n`;
  s3 += svg ? `<p class="muted">Cada caixa é uma tabela e cada linha é uma ligação. A seta mostra o sentido do filtro: ao filtrar a tabela de onde a linha sai, a tabela apontada é filtrada junto (lado 1 → lado N). Linha tracejada = ligação desativada; seta dupla = filtro nos dois sentidos; rótulo vermelho = ligação que merece atenção. Clique numa tabela para abrir a ficha.${D.auto.length ? ' As ' + D.auto.length + ' tabelas automáticas de data foram omitidas.' : ''}${isolated.length ? ' Tabelas sem ligação (omitidas): ' + isolated.map(tref).join(', ') + '.' : ''}</p>\n<div class="diagram">${svg}</div>\n` : '<p class="muted">O modelo não possui relacionamentos entre tabelas.</p>\n';
  s3 += `<h3 id="rel-modelo">3.2 Relacionamentos entre tabelas · ${D.rels.length}</h3>\n`;
  if (D.rels.length) {
    s3 += `<p class="muted">A coluna ${term('card', 'Tipo de ligação')} indica quantos registros de cada lado se correspondem; a última coluna traduz cada ligação em uma frase.</p>\n`;
    s3 += brTable({ cls: 'rel', head: ['De (lado “muitos”)', ['Tipo de ligação', 'c'], 'Para (lado “um”)', 'Situação', 'Em linguagem simples'], rows: D.rels.map(r => '<tr>' + td(trefN(D, r.from) + `<div class='sub'>${esc(r.fromCol)}</div>`) + td(`<span class='card'>${r.card}</span><div class='rsent muted'>${CARD_WORDS[r.card] || ''}<br>${r.both ? 'filtro nos dois sentidos' : 'filtro em um sentido'}</div>`, 'c') + td(trefN(D, r.to) + `<div class='sub'>${esc(r.toCol)}</div>`) + td(relSituation(r)) + td(`<span class="rsent">${relSentence(r)}</span>`) + '</tr>\n').join('') });
  } else s3 += '<p class="muted">Nenhum relacionamento.</p>\n';
  s3 += `<h3 id="rel-auto">3.3 ${term('autodate', 'Tabelas automáticas de data')} · ${D.autoRels.length}</h3>\n`;
  if (D.autoRels.length) {
    s3 += '<p>Criadas automaticamente pela opção <i>Data/hora automática</i> do Power BI: uma tabela oculta para cada coluna de data, que permite navegar por ano, trimestre, mês e dia.</p>\n<details class="box"><summary>Ver distribuição por tabela</summary>' +
      brTable({ density: 'small', head: ['Tabela', ['Colunas de data com tabela automática', 'r']], rows: D.tables.filter(t => t.autoRel).sort((a, b) => b.autoRel - a.autoRel).map(t => '<tr>' + td(tref(t)) + td(t.autoRel, 'r') + '</tr>\n').join('') }) + '</details>\n';
  } else s3 += '<p class="muted">Nenhuma tabela automática de data (opção <i>Data/hora automática</i> desativada).</p>\n';
  s3 += `<h3 id="rls">3.4 Segurança em nível de linha (${term('rls', 'RLS')})</h3>\n`;
  if (D.roles.length) {
    s3 += `<p>Cada perfil (função) abaixo limita as linhas que seus usuários conseguem ver. A atribuição de pessoas e grupos aos perfis é feita no Serviço do Power BI e não consta do arquivo.</p>\n`;
    let rr = '';
    for (const r of D.roles) {
      if (!r.filters.length) rr += '<tr>' + td('<b>' + esc(r.name) + '</b>') + td('—') + td('<span class="muted">sem filtro de tabela</span>') + '</tr>\n';
      r.filters.forEach((f, i) => rr += '<tr>' + td(i ? '' : '<b>' + esc(r.name) + '</b>') + td(trefN(D, f.table)) + td(code(f.expr, 'dax')) + '</tr>\n');
    }
    s3 += brTable({ head: ['Perfil', 'Tabela filtrada', 'Regra (DAX)'], rows: rr });
  } else s3 += `<p>Nenhum perfil de acesso definido: todas as pessoas com acesso ao relatório veem os mesmos dados.</p>`;

  /* ---- 4. dicionário de dados ---- */
  let s4 = intro(`Cada ficha abaixo descreve <b>uma tabela</b>: para que ela serve no modelo, de onde vem, com quais outras se liga e o que significa cada uma das suas ${term('coluna', 'colunas')}.`,
    `Quando o modelo não traz uma descrição oficial, o documento mostra um <span class="sug">significado provável</span>, deduzido dos prefixos do nome (ex.: <code>dt_</code> = data, <code>vl_</code> = valor, <code>id_</code> = identificador). Ele serve de pista e deve ser confirmado.`);
  s4 += `<p class="muted">Tipos de dados e formatos conforme definidos no modelo.${R ? ' O marcador “em N visuais” indica em quantos visuais a coluna é usada no relatório.' : ''} O papel de cada tabela (cadastro, registros etc.) é deduzido das ligações entre as tabelas.</p>\n`;
  D.tables.forEach((t, i) => {
    const host = isHost(t), nC = t.cols.length + t.calc.length;
    const badges = [`<span class="badge info" title="${esc(t.role.hint)}">${esc(t.role.label)}</span>`, `<span class="badge ${t.origin.cls}">${wbr(t.origin.label)}</span>`, `<span class="badge ">${plural(host ? 0 : nC, 'coluna')}</span>`];
    if (t.calc.length) badges.push(`<span class="badge ">${plural(t.calc.length, 'calculada')}</span>`);
    if (t.measures.length) badges.push(`<span class="badge calc">${plural(t.measures.length, 'medida')}</span>`);
    if (t.hidden) badges.push('<span class="badge warn">Oculta</span>');
    if (showMode) badges.push(`<span class="badge ">${esc(t.mode)}</span>`);
    let b = '';
    const nLinks = new Set(t.rels.map(r => key(r.from) === key(t.name) ? key(r.to) : key(r.from))).size;
    b += `<p class="tsum">${t.desc ? esc(t.desc) + '<br>' : ''}<b>Papel no modelo:</b> ${t.role.g ? term(t.role.g, esc(t.role.label)) : esc(t.role.label)} — ${esc(t.role.hint)}.${host ? '' : ` ${t.lang === 'dax' ? 'Criada por fórmula DAX dentro do Power BI.' : 'Origem: ' + esc(t.origin.label) + '.'}`}${nLinks ? ` Liga-se a ${plural(nLinks, 'outra tabela', 'outras tabelas')}.` : ''}</p>\n`;
    if (t.rels.length) b += '<div class="rels"><b>Liga-se a:</b> ' + t.rels.map(r => {
      const self = key(r.from) === key(t.name);
      const other = self ? r.to : r.from, col = self ? r.fromCol : r.toCol;
      const card = self ? r.card : r.card.split(':').reverse().join(':');
      return trefN(D, other) + ` <span class='muted'>(por ${esc(col)} · ${CARD_WORDS[card] || card}${r.both ? ', filtro nos dois sentidos' : ''}${r.active ? '' : ', desativada'})</span>`;
    }).join(' · ') + '</div>\n';
    if (t.autoRel) b += `<div class="rels muted">+ ${t.autoRel} ligação(ões) com ${term('autodate', 'tabelas automáticas de data')}.</div>\n`;
    if (t.transforms && t.transforms.length) b += `<div class="rels muted">Tratamentos no Power Query: <a href="#tr-${t.id}">${t.transforms.length} etapa(s) — ver de → para</a>.</div>\n`;
    if (t.code) b += `<details class="box"><summary>Código de origem (${t.lang === 'dax' ? 'DAX' : t.origin.native ? 'SQL nativo / M' : t.lang === 'sql' ? 'SQL' : 'M'})</summary>${code(t.code, t.lang || 'm')}</details>\n`;
    if (host) {
      b += `<p class="muted">Tabela contêiner ${t.measures.length === 1 ? 'de 1 medida' : 'das ' + t.measures.length + ' medidas'} do modelo (sem colunas de dados${nC ? '; coluna auxiliar oculta: ' + t.cols.concat(t.calc).map(c => '<code>' + esc(c.name) + '</code>').join(', ') : ''}). Ver <a href="#medidas">seção 5</a>.</p>\n`;
    } else {
      const flags = c => {
        const f = [];
        if (c.key) f.push(`<span class="flag key" title="${esc(GI.chave[2])}">chave</span>`);
        if (c.hidden) f.push('<span class="flag" title="Não aparece na lista de campos para quem monta visuais">oculta</span>');
        if (c.sortBy) f.push('<span class="flag">ordenada por ' + esc(c.sortBy) + '</span>');
        if (c.cat) f.push('<span class="flag">' + esc(c.cat) + '</span>');
        if (c.folder) f.push('<span class="flag">pasta: ' + esc(c.folder) + '</span>');
        const nv = new Set(c.uses.filter(u => u.v).map(u => u.v)).size;
        if (nv) f.push(`<span class="flag use">em ${plural(nv, 'visual', 'visuais')}</span>`);
        else if (c.uses.length) f.push('<span class="flag use">filtro</span>');
        return f.join('');
      };
      const meaning = c => c.desc ? esc(c.desc) : (humanCol(c.name) ? `<span class="sug">${esc(humanCol(c.name))}</span>` : NONE);
      const fmtCell = c => c.format ? '<code class="sm">' + esc(c.format) + '</code>' : NONE;
      if (t.cols.length) b += brTable({ cls: 'dict', density: 'small', title: `${t.origin.group.startsWith('Importadas') || t.origin.native || t.origin.kind === 'entity' || t.origin.via ? 'Colunas importadas' : 'Colunas da tabela'} · ${t.cols.length}`, head: ['Coluna', 'Significado', 'Tipo', 'Formato', 'Marcadores'], rows: t.cols.map(c => '<tr>' + td('<code>' + esc(c.name) + '</code>') + td(meaning(c)) + td(typeLabel(c), 'ty') + td(fmtCell(c)) + td(flags(c)) + '</tr>\n').join('') });
      if (t.calc.length) b += brTable({ cls: 'dict', density: 'small', title: `${term('coluna-calc', 'Colunas calculadas')} (DAX) · ${t.calc.length}`, head: ['Coluna', 'Significado', 'Tipo', 'Marcadores', 'Fórmula'], rows: t.calc.map(c => '<tr>' + td('<code>' + esc(c.name) + '</code>') + td(meaning(c)) + td(typeLabel(c), 'ty') + td(flags(c)) + td(`<details><summary>ver fórmula</summary>${code(c.expr, 'dax')}</details>`) + '</tr>\n').join('') });
      if (t.measures.length) b += `<p class="muted note">Esta tabela também guarda ${plural(t.measures.length, 'medida')} — ver <a href="#medidas">seção 5</a>.</p>\n`;
    }
    if (t.hier.length) b += '<div class="hier"><b>Hierarquias:</b> ' + t.hier.map(h => esc(h.name) + ' <span class="muted">(' + (h.levels || []).slice().sort((a, b) => (a.ordinal || 0) - (b.ordinal || 0)).map(l => esc(l.name)).join(' › ') + ')</span>').join(' · ') + '</div>\n';
    s4 += `<details class="tcard" id="${t.id}"><summary><header><h3>4.${i + 1} ${wbr(t.name)}</h3><div>${badges.join(' ')}</div></header><span class="acc-ico" aria-hidden="true"></span></summary><div class="tc-body">\n${b}</div></details>\n`;
  });

  /* ---- 5. medidas ---- */
  const hosts = [...new Set(D.measures.map(m => m.table))];
  const anyFolder = D.measures.some(m => m.folder);
  let s5 = intro(`${term('medida', 'Medidas')} são os <b>indicadores calculados</b> do painel: totais, contagens, percentuais e textos formatados. Elas são recalculadas a cada clique, respeitando os filtros escolhidos.`,
    `Em cada ficha, a linha <b>O que calcula</b> explica a medida em texto. Quando o modelo não traz descrição oficial, essa explicação é uma <span class="sug">leitura automática</span> da fórmula. Logo abaixo ficam as tabelas de onde ela lê dados, as medidas das quais depende, onde aparece no relatório e a fórmula exata em ${term('dax', 'DAX')}.`);
  s5 += `<p class="muted">${hosts.length === 1 ? 'Todas as medidas estão na tabela <code>' + esc(hosts[0]) + '</code>.' : 'As medidas estão distribuídas em ' + hosts.length + ' tabelas: ' + hosts.map(h => '<code>' + esc(h) + '</code>').join(', ') + '.'} As categorias seguem regras de nomenclatura e as dependências vêm da análise das fórmulas.</p>\n`;
  if (D.measures.length) {
    s5 += '<div class="cat-sum">' + D.cats.map(c => `<a href="#${c.id}" class="catpill ${c.cls}"><b>${c.items.length}</b> ${esc(c.label)}</a>`).join('') + '</div>\n';
    s5 += '<div class="toolbar"><input id="q" type="search" placeholder="Filtrar medidas por nome, tabela ou descrição…"><label><input type="checkbox" id="qexpr"> buscar também na fórmula</label><span id="qcount" class="muted"></span></div>\n';
    for (const c of D.cats) {
      s5 += `<div class="mcat" id="${c.id}"><h3><span class="dot ${c.cls}"></span>${esc(c.label)} · ${c.items.length}</h3><p class="muted">${esc(c.desc)}</p>\n`;
      for (const m of c.items) {
        const tabs = [...m.refTables.keys()];
        const nv = new Set(m.visualUses.filter(u => u.v).map(u => u.v)).size;
        const metaS = `${plural(tabs.length, 'tabela')} · usa ${m.deps.length} · usada por ${m.usedBy.length}${R ? ' · ' + plural(nv, 'visual', 'visuais') : ''}`;
        const dl = [];
        dl.push(['O que calcula', `<span class="mread">${m.desc ? m.plain : '<span class="sug">' + m.plain + '</span>'}</span>`]);
        if (hosts.length > 1) dl.push(['Tabela', trefN(D, m.table)]);
        if (anyFolder && m.folder) dl.push(['Pasta', esc(m.folder)]);
        if (m.format) dl.push(['Formato', '<code class="sm">' + esc(m.format) + '</code>']);
        if (m.hidden) dl.push(['Visibilidade', '<span class="badge warn">Oculta</span>']);
        dl.push(['Lê dados de', tabs.length ? tabs.map(n => `<span class="chip" title="Colunas: ${esc([...m.refTables.get(n)].join(', ') || '—')}">${trefN(D, n)}</span>`).join(' ') : '<span class=muted>—</span>']);
        dl.push(['Usa as medidas', m.deps.length ? m.deps.map(mref).join(', ') : '<span class=muted>—</span>']);
        dl.push(['É usada pelas medidas', m.usedBy.length ? m.usedBy.map(mref).join(', ') : '<span class=muted>nenhuma outra medida</span>']);
        if (R) {
          const byPg = new Map(); let rf = false;
          m.visualUses.forEach(u => { if (!u.pg) { rf = true; return; } if (!byPg.has(u.pg)) byPg.set(u.pg, new Set()); if (u.v) byPg.get(u.pg).add(u.v.n); else byPg.get(u.pg).add('filtro'); });
          const parts = [...byPg.entries()].map(([pg, set]) => `<a href="#${pg.id}">${esc(pg.name)}</a> <span class="muted">(${[...set].map(x => x === 'filtro' ? 'filtro da página' : 'visual ' + x).join(', ')})</span>`);
          if (rf) parts.push('<span class="muted">filtro do relatório</span>');
          dl.push(['Aparece no relatório em', parts.length ? parts.join(' · ') : '<span class=muted>não aparece em nenhum visual</span>']);
        }
        const ds = fold([m.name, m.table, ...tabs, stripTags(m.plain)].join(' '));
        s5 += `<details class="measure" id="${m.id}" data-s="${esc(ds)}"><summary><span class="mname">${esc(m.name)}</span><span class="mmeta">${metaS}</span><span class="mdesc">${esc(trunc(stripTags(m.plain), 150))}</span></summary>\n<div class="mbody"><dl>${dl.map(d => `<dt>${d[0]}</dt><dd>${d[1]}</dd>`).join('')}</dl><div class="flabel">Fórmula (DAX)</div>${code(m.expr, 'dax')}</div></details>\n`;
      }
      s5 += '</div>\n';
    }
  } else s5 += '<p class="muted">O modelo não possui medidas.</p>';

  /* ---- 6. páginas e visuais ---- */
  let s6 = '';
  if (R) {
    s6 += intro(`Cada <b>página</b> é uma tela do relatório. Para cada uma há um <b>esquema</b> com a posição dos ${term('visual', 'visuais')} (os números) e uma tabela que diz o tipo e o título de cada visual, <b>quais dados ele exibe</b> e quais filtros aplica.`,
      `Campos em <span class="chip ms">verde</span> são medidas (indicadores); em <span class="chip col">azul</span>, colunas, com a tabela de origem; em <span class="chip miss">amarelo</span>, campos que não existem mais no modelo e precisam de correção.`);
    s6 += `<p class="muted">Informações lidas do layout do relatório${R.format === 'PBIR' ? ' (formato PBIR)' : ''}. Páginas ocultas não aparecem na navegação; ${term('tooltip', 'páginas de dica de ferramenta')} surgem como balão ao passar o mouse sobre um visual. Visuais sem título definido aparecem com “—”.</p>\n`;
    s6 += brTable({ head: ['Página', ['Visuais de dados', 'r'], ['Decorativos / navegação', 'r'], 'Situação', 'Tamanho'], rows: R.pages.map(pg => {
      const st = [pg.hidden ? '<span class="badge warn">Oculta</span>' : '', pg.tooltip ? '<span class="badge calc">Dica de ferramenta</span>' : '', pg.drill ? '<span class="badge calc">Detalhamento</span>' : ''].filter(Boolean).join(' ') || '<span class="muted">Visível</span>';
      return '<tr>' + td(`<a href="#${pg.id}" class="tref">${esc(pg.name)}</a>`) + td(pg.visuals.filter(v => !v.deco).length, 'r') + td(pg.visuals.filter(v => v.deco).length, 'r') + td(st) + td(pg.w && pg.h ? pg.w + ' × ' + pg.h : '—') + '</tr>\n';
    }).join('') });
    if (R.reportFilters.length) s6 += `<p><b>${term('filtro-pg', 'Filtros do relatório')} (valem para todas as páginas):</b> ${R.reportFilters.map(r => fieldChip(r, D)).join(' ')}</p>\n`;
    R.pages.forEach((pg, i) => {
      const nd = pg.visuals.filter(v => !v.deco).length;
      const badges = [`<span class="badge ">${plural(nd, 'visual', 'visuais')}</span>`];
      if (pg.hidden) badges.push('<span class="badge warn">Oculta</span>');
      if (pg.tooltip) badges.push('<span class="badge calc">Dica de ferramenta</span>');
      if (pg.drill) badges.push('<span class="badge calc">Detalhamento</span>');
      let b = '';
      if (pg.filters.length) b += `<div class="rels"><b>${term('filtro-pg', 'Filtros da página')}:</b> ${pg.filters.map(r => fieldChip(r, D)).join(' ')}</div>\n`;
      if (pg.visuals.length) {
        b += `<div class="pgmap">${pageMapSVG(pg)}</div>\n`;
        b += brTable({ cls: 'vis', title: 'Visuais da página · ' + pg.visuals.length, head: ['#', 'Tipo de visual', 'Título', 'Dados exibidos', 'Filtros do visual'], rows: pg.visuals.map(v => {
          const tipo = `<span class="vt">${esc(v.label)}</span>${v.text ? '<div class="muted">“' + esc(trunc(v.text, 120)) + '”</div>' : ''}${v.hidden ? '<div><span class="badge warn">Oculto</span></div>' : ''}`;
          const tit = v.title ? (v.title.dyn ? `<span class="muted">Dinâmico — definido pela medida</span> ${D.MI[key(v.title.dyn)] ? mref(D.MI[key(v.title.dyn)]) : esc(v.title.dyn)}` : esc(v.title.text)) + (v.title.hidden ? ' <span class="muted">(título oculto no visual)</span>' : '') : NONE;
          const fields = v.fields.map(r => fieldChip(r, D)).join(' ') + (v.fmt.length ? `<div class="muted note">Formatação: ${v.fmt.map(r => fieldChip(r, D)).join(' ')}</div>` : '');
          return '<tr>' + td(`<span class="vn${v.deco ? ' deco' : ''}">${v.n}</span>`) + td(tipo) + td(tit, 'vtit') + td(fields || NONE) + td(v.filters.length ? v.filters.map(r => fieldChip(r, D)).join(' ') : NONE) + '</tr>\n';
        }).join('') });
      } else b += '<p class="muted">Página sem visuais.</p>\n';
      if (pg.groups) b += `<p class="muted note">${plural(pg.groups, 'agrupamento')} de visuais na página (não contados como visuais).</p>\n`;
      s6 += `<details class="tcard" id="${pg.id}"><summary><header><h3>6.${i + 1} ${esc(pg.name)}</h3><div>${badges.join(' ')}</div></header><span class="acc-ico" aria-hidden="true"></span></summary><div class="tc-body">\n${b}</div></details>\n`;
    });
  }

  /* ---- 7. glossário ---- */
  const s7 = intro('Explicação, em linguagem simples, dos termos técnicos usados neste documento. Ao longo do texto, termos sublinhados levam até aqui.') +
    brTable({ cls: 'gloss', head: ['Termo', 'Significado'], rows: GLOSS.map(g => `<tr id="gl-${g[0]}">${td('<b>' + esc(g[1]) + '</b>')}${td(esc(g[2]))}</tr>\n`).join('') });

  /* ---- menu, cabeçalho, montagem ---- */
  const nG = R ? 7 : 6;
  const sub = (id, n, label, items) => `<div class="menu-item has-sub"><a href="#${id}" class="menu-link"><span class="mn">${n}</span>${label}</a><button type="button" class="menu-toggle" aria-expanded="false" aria-label="Expandir ${esc(label)}">${ICON.right}</button></div><div class="menu-sub" hidden>${items.map(i => `<a href="#${i[0]}">${i[1]}</a>`).join('')}</div>`;
  const item = (id, n, label) => `<div class="menu-item"><a href="#${id}" class="menu-link"><span class="mn">${n}</span>${label}</a></div>`;
  const menu = item('visao', 1, 'Visão geral') +
    sub('fontes', 2, 'Fontes e linhagem', [['origens', 'Origem das tabelas'], ['depara', 'Tratamentos (de → para)']]) +
    sub('relac', 3, 'Modelo e relacionamentos', [['diagrama', 'Diagrama do modelo'], ['rel-modelo', 'Relacionamentos'], ['rel-auto', 'Tabelas automáticas de data'], ['rls', 'Segurança (RLS)']]) +
    sub('tabelas', 4, 'Dicionário de dados', D.tables.map(t => [t.id, wbr(t.name)])) +
    (D.cats.length ? sub('medidas', 5, 'Catálogo de medidas', D.cats.map(c => [c.id, esc(c.label) + ' (' + c.items.length + ')'])) : item('medidas', 5, 'Catálogo de medidas')) +
    (R ? sub('paginas', 6, 'Páginas e visuais', R.pages.map(p => [p.id, esc(p.name)])) : '') +
    item('glossario', nG, 'Glossário');
  const H = (t, s) => `${t}<span class="h2s">${s}</span>`;

  const title = 'Documentação do modelo · ' + D.name;
  return `<!DOCTYPE html>
<html lang="pt-BR" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Hipermodelo ${esc(HM_VERSION)}">
<title>${esc(title)}</title>
<link rel="stylesheet" href="https://cdngovbr-ds.estaleiro.serpro.gov.br/design-system/fonts/rawline/css/rawline.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Raleway:wght@300;400;500;600;700&display=swap">
<style>
${runtime.css}
</style>
</head>
<body>
<header class="br-header" id="hdr"><div class="in">
<button class="br-button circle" id="menuBtn" type="button" aria-label="Abrir/recolher menu" aria-controls="menu" aria-expanded="true">${ICON.menu}</button>
<div class="titles"><div class="ttl">Modelo semântico · ${esc(D.name)}</div><div class="hsub">Power BI · Dicionário de dados, linhagem${R ? ', catálogo de medidas e relatório' : ' e catálogo de medidas'}</div></div>
<span class="sp"></span>
<div class="actions">
<button class="br-button" id="expand" type="button" title="Expandir/recolher todas as seções e fichas">${ICON.down}<span class="lbl">Expandir seções</span></button>
<button class="br-button primary" id="theme" type="button" title="Alternar tema claro/escuro">${ICON.theme}<span class="lbl">Tema escuro</span></button>
</div></div></header>
<div class="layout">
<nav class="br-menu" id="menu" aria-label="Sumário">
<div class="menu-head"><b>Sumário</b><button class="br-button circle" id="menuClose" type="button" aria-label="Recolher menu">${ICON.close}</button></div>
${menu}
</nav>
<div class="scrim" id="scrim"></div>
<main>
<div class="br-breadcrumb">${esc(crumb)} &rsaquo; Power BI &rsaquo; <b>${esc(D.name)}</b></div>
<div class="cover"><h1>Documentação do modelo semântico</h1><p>Como o painel ${esc(D.name)} foi construído: de onde vêm os dados, como as tabelas se ligam, o que significa cada campo e como cada indicador é calculado${R ? ', além do conteúdo de cada página do relatório' : ''}. Cada seção começa com um resumo em linguagem simples, seguido do detalhamento técnico. ${o.hideDate ? '' : 'Gerado em ' + fmtDate(D.generated) + '.'}</p></div>
${sec('visao', 1, H('Visão geral', 'o modelo em poucas palavras'), s1, true)}${sec('fontes', 2, H('Fontes e linhagem', 'de onde vêm os dados'), s2, false)}${sec('relac', 3, H('Modelo e relacionamentos', 'como as tabelas se ligam'), s3)}${sec('tabelas', 4, H('Dicionário de dados', 'o que cada tabela e coluna guarda'), s4)}${sec('medidas', 5, H('Catálogo de medidas · ' + D.measures.length, 'como cada indicador é calculado'), s5)}${R ? sec('paginas', 6, H('Páginas e visuais · ' + R.pages.length, 'o que aparece em cada tela do relatório'), s6, false) : ''}${sec('glossario', nG, H('Glossário', 'termos técnicos explicados'), s7)}</main></div>
<footer class="br-footer"><div class="in"><span><b>Fonte:</b> arquivo ${esc(D.fileName)}${o.hideDate ? '' : ' · documento gerado em ' + fmtDate(D.generated)}</span><span>Gerado com Hipermodelo · padrão visual do Design System gov.br</span></div></footer>
<script>
${runtime.js}
<\/script>
</body>
</html>`;
}

return { load, analyze, render, CATEGORIES, _test: { daxTokens, daxRefs, mTransforms, callArgs } };
})();
