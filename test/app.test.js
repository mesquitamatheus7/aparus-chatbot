import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../application.js';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { validateRequestedTime, localDateInSaoPaulo } from '../public/validation.js';

const now = new Date('2026-12-04T15:00:00Z');
test('a agenda solicita o CSS e todos os módulos da versão publicada', async t => {
  const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
  const server=createApp();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const html=await (await fetch(base+'/equipe')).text();
  const seen=new Set();
  async function check(path,parent) {
    const url=new URL(path,parent);
    if(seen.has(url.href))return;
    seen.add(url.href);
    assert.equal(url.origin,base);
    assert.equal(url.searchParams.get('v'),version,url.pathname);
    const response=await fetch(url);
    assert.equal(response.status,200);
    const css=url.pathname.endsWith('.css');
    assert.match(response.headers.get('content-type'),css?/text\/css/:/javascript/);
    const source=await response.text();
    if(!css)for(const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g))await check(match[1],url);
  }
  for(const match of html.matchAll(/(?:src|href)="([^"]+\.(?:css|js)[^"]*)"/g))await check(match[1],base);
  for(const file of ['styles.css','app.js','validation.js','timeline.js'])assert(seen.has(base+'/'+file+'?v='+version));
});
test('arquivo de entrada inicia mesmo quando carregado por um gerenciador', () => {
  const entry = new URL('../server.js', import.meta.url).href;
  const program = `
    import http from 'node:http';
    let started = false;
    http.Server.prototype.listen = function () { started = true; return this; };
    const module = await import(${JSON.stringify(entry)});
    await module.startup;
    if (!started) throw new Error('O gerenciador importou a aplicação, mas o servidor não iniciou.');
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', program], { encoding:'utf8', env:{...process.env, PORT:'3000'} });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
});
test('pedidos futuros são aceitos e datas inválidas/passadas não passam', () => {
  assert.equal(validateRequestedTime('2026-12-05', '14:00', now), '');
  assert.match(validateRequestedTime('2026-12-05', '14:30', now), /hora cheia/);
  assert.match(validateRequestedTime('2026-12-03', '14:00', now), /hoje/);
  assert.match(validateRequestedTime('2026-12-04', '11:00', now), /já passou/);
  assert.match(validateRequestedTime('2027-02-30', '14:00', now), /data válida/);
  assert.match(validateRequestedTime('2026-12-05', '25:00', now), /válidos/);
});
test('domingo e horário fora do funcionamento exigem contato com equipe', () => {
  for (const [date, time] of [['2026-12-06','14:00'], ['2026-12-05','08:59'], ['2026-12-05','18:00']]) {
    assert.match(validateRequestedTime(date, time, now), /fale com a equipe/);
  }
});
test('data atual usa São Paulo na virada do dia em UTC', () => {
  assert.equal(localDateInSaoPaulo(new Date('2026-12-05T01:00:00Z')), '2026-12-04');
});
test('servidor entrega demonstração sem expor arquivos internos', async () => {
  const server = createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /WhatsApp não conectado/);
    const simulation = await fetch(base + '/whatsapp');
    assert.equal(simulation.status, 200);
    assert.match(await simulation.text(), /Nenhuma mensagem é enviada ou recebida pelo WhatsApp/);
    for (const path of ['/whatsapp.css', '/whatsapp.js']) assert.equal((await fetch(base + path)).status, 200);
    assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
    for (const path of ['/styles.css','/app.js','/validation.js']) assert.equal((await fetch(base + path)).status, 200);
    assert.equal((await fetch(base, { method: 'HEAD' })).status, 200);
    const health = await (await fetch(base + '/health')).json();
    assert.deepEqual(health, { status:'ok', mode:'demo', whatsappConnected:false,version:'0.3.2' });
    for (const path of ['/package.json','/server.js','/application.js','/.env','/webhook','/../package.json','/public/../../server.js']) assert.equal((await fetch(base + path)).status, 404);
    assert.equal((await fetch(base + '/api/requests', { method:'POST', body:'{"name":"exemplo"}' })).status, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
