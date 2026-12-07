// Teste de fumaça: abre o Hipermodelo, carrega o .pbit de exemplo e confere o documento gerado.
// Uso: node tests/smoke.js [--salvar]   (requer: npm install playwright && npx playwright install chromium)
// Com --salvar, grava examples/exemplo-documentacao.html e as capturas em docs/.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'dist', 'index.html');
const PBIT = path.join(ROOT, 'examples', 'exemplo-obras-municipais.pbit');
const SAVE = process.argv.includes('--salvar');

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => errors.push('app: ' + e.message));
  await page.route(/^https?:/, r => r.abort()); // offline: fontes externas são opcionais
  await page.goto('file://' + APP, { waitUntil: 'domcontentloaded' });
  // apresentação: deve abrir primeiro e o botão "Começar agora" leva à tela de geração
  if (!(await page.isVisible('#view-intro')) || (await page.isVisible('#view-app'))) errors.push('a apresentação não abriu primeiro');
  if (SAVE) {
    await page.waitForTimeout(1600);
    await page.screenshot({ path: path.join(ROOT, 'docs', 'tela-inicial.png') });
    await page.evaluate(() => { document.querySelectorAll('.reveal').forEach(e => e.classList.add('in')); document.getElementById('privacidade').scrollIntoView(); });
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(ROOT, 'docs', 'tela-inicial-privacidade.png') });
  }
  await page.click('#cta-hero');
  await page.waitForTimeout(200);
  if (!(await page.isVisible('#view-app')) || (await page.isVisible('#view-intro'))) errors.push('o botão Começar agora não abriu a tela de geração');
  await page.setInputFiles('#file', PBIT);
  await page.waitForFunction(() => window.__lastDoc || document.querySelector('.msg.err'), { timeout: 30000 });
  const err = await page.evaluate(() => { const e = document.querySelector('.msg.err'); return e && e.textContent; });
  if (err) throw new Error('O gerador recusou o arquivo: ' + err);
  const html = await page.evaluate(() => window.__lastDoc);
  if (SAVE) await page.screenshot({ path: path.join(ROOT, 'docs', 'tela-hipermodelo.png') });
  if (!/documento gerado em/.test(html)) errors.push('a data de geração deveria aparecer por padrão');
  // opção "Ocultar a data de geração"
  await page.click('details.opts summary');
  await page.check('#o-nodate');
  await page.waitForTimeout(200);
  const semData = await page.evaluate(() => window.__lastDoc);
  if (/gerado em|Gerado em \d/.test(semData)) errors.push('a opção de ocultar a data não removeu todas as datas');
  await page.uncheck('#o-nodate');
  await page.click('details.opts summary');

  const tmp = path.join(require('os').tmpdir(), 'hipermodelo-smoke.html');
  fs.writeFileSync(tmp, html);
  const doc = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  doc.on('pageerror', e => errors.push('documento: ' + e.message));
  await doc.route(/^https?:/, r => r.abort());
  await doc.goto('file://' + tmp, { waitUntil: 'domcontentloaded' });
  const s = await doc.evaluate(() => ({
    secoes: document.querySelectorAll('details.sec').length,
    tabelas: document.querySelectorAll('#tabelas details.tcard').length,
    medidas: document.querySelectorAll('details.measure').length,
    relacionamentos: document.querySelectorAll('.rel tbody tr').length,
    paginas: document.querySelectorAll('#paginas details.tcard').length,
    depara: document.querySelectorAll('.depara tbody tr').length,
    linksQuebrados: [...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute('href')).filter(h => !document.getElementById(decodeURIComponent(h.slice(1))))
  }));
  console.log(JSON.stringify(s));
  const expect = { secoes: 7, tabelas: 7, medidas: 12, relacionamentos: 6, paginas: 3 };
  for (const k of Object.keys(expect)) if (s[k] !== expect[k]) errors.push(`esperado ${k}=${expect[k]}, obtido ${s[k]}`);
  if (!s.depara) errors.push('tabela de-para vazia');
  if (s.linksQuebrados.length) errors.push('links quebrados: ' + s.linksQuebrados.join(', '));

  if (SAVE) {
    fs.writeFileSync(path.join(ROOT, 'examples', 'exemplo-documentacao.html'), html);
    const shot = async (name, fn) => { await doc.evaluate(fn); await doc.waitForTimeout(250); await doc.screenshot({ path: path.join(ROOT, 'docs', name) }); };
    await shot('documento-visao-geral.png', () => window.scrollTo(0, 0));
    await shot('documento-de-para.png', () => { document.querySelectorAll('details.sec').forEach(d => d.open = false); document.getElementById('fontes').open = true; document.getElementById('depara').scrollIntoView(); });
    await shot('documento-diagrama.png', () => { document.querySelectorAll('details.sec').forEach(d => d.open = false); document.getElementById('relac').open = true; document.getElementById('diagrama').scrollIntoView(); });
    await shot('documento-medidas.png', () => { document.querySelectorAll('details.sec').forEach(d => d.open = false); const s = document.getElementById('medidas'); s.open = true; s.querySelectorAll('details.measure')[3].open = true; s.querySelector('.cat-sum').scrollIntoView(); });
    await shot('documento-paginas.png', () => { document.querySelectorAll('details.sec').forEach(d => d.open = false); const s = document.getElementById('paginas'); s.open = true; const t = s.querySelector('details.tcard'); t.open = true; t.querySelector('.pgmap').scrollIntoView(); });
  }
  await browser.close();
  if (errors.length) { console.error('FALHOU:\n- ' + errors.join('\n- ')); process.exit(1); }
  console.log('OK: documento gerado sem erros.');
})().catch(e => { console.error(e); process.exit(1); });
