import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { DemoStore, readConfig } from './lib/store.js';
import { AgendaError, availability, createAppointment, updateAppointment, saveCatalog, saveBusiness, publicWorkspace } from './lib/agenda.js';

const assetNames = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/equipe': ['index.html', 'text/html; charset=utf-8'],
  '/configuracoes': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/timeline.js': ['timeline.js', 'text/javascript; charset=utf-8'],
  '/validation.js': ['validation.js', 'text/javascript; charset=utf-8']
};
const assets = new Map(Object.entries(assetNames).map(([route, [file, contentType]]) =>
  [route, { body: readFileSync(new URL(`./public/${file}`, import.meta.url)), contentType }]
));

function digest(value) { return createHash('sha256').update(value).digest(); }
function authorized(request, config) {
  const header = request.headers.authorization || '';
  if (!header.startsWith('Basic ') || header.length > 2048) return false;
  const supplied = Buffer.from(header.slice(6), 'base64').toString('utf8');
  return timingSafeEqual(digest(supplied), digest(`${config.adminUser}:${config.adminPassword}`));
}
async function readJson(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) throw new AgendaError('Envie conteúdo JSON.', 415);
  const chunks = []; let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 16384) throw new AgendaError('Pedido muito grande.', 413);
    chunks.push(chunk);
  }
  try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error(); return value; }
  catch { throw new AgendaError('JSON inválido.'); }
}
function session(request, response, config) {
  if (config.mode === 'production') return 'main';
  const cookie = request.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('aparus_demo='))?.slice(12);
  if (cookie && /^[a-f0-9]{64}$/.test(cookie)) return cookie;
  const key = randomBytes(32).toString('hex');
  const secure = request.socket.encrypted || request.headers['x-forwarded-proto'] === 'https';
  response.setHeader('Set-Cookie', `aparus_demo=${key}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400${secure ? '; Secure' : ''}`);
  return key;
}
function json(response, code, body) {
  response.writeHead(code, { 'Content-Type':'application/json; charset=utf-8' }); response.end(JSON.stringify(body));
}
export function createApp({ store = new DemoStore(), config = readConfig(), now = () => new Date() } = {}) {
  const rates = new Map();
  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url = new URL(request.url, 'http://localhost'); const route = url.pathname;
      if (route === '/health' && request.method === 'GET') { json(response, 200, { status:'ok', mode:config.mode, whatsappConnected:false, version:'0.2.5' }); return; }
      if (config.mode === 'production' && !authorized(request, config)) {
        response.setHeader('WWW-Authenticate', 'Basic realm="Equipe Aparus", charset="UTF-8"');
        json(response, 401, { error:'Entre com o acesso da equipe.' }); return;
      }
      if (route.startsWith('/api/')) {
        const key = session(request, response, config);
        const current = Date.now();
        for (const [id,value] of rates) if (value.until < current) rates.delete(id);
        const rate = rates.get(key) || { count:0, until:current + 60000 };
        if (++rate.count > 240) throw new AgendaError('Muitas solicitações. Aguarde um minuto.', 429);
        rates.set(key, rate);
        if (request.method !== 'GET') {
          if (request.headers['x-aparus-request'] !== '1' || request.headers['sec-fetch-site'] === 'cross-site') throw new AgendaError('Solicitação não autorizada.', 403);
          const origin = request.headers.origin;
          if (origin && new URL(origin).host !== request.headers.host) throw new AgendaError('Origem não autorizada.', 403);
        }
        if (route === '/api/workspace' && request.method === 'GET') {
          json(response, 200, { ...publicWorkspace(await store.read(key)), mode:config.mode, serverNow:now().toISOString(), whatsappConnected:false }); return;
        }
        if (route === '/api/availability' && request.method === 'GET') {
          json(response, 200, { slots:availability(await store.read(key), Object.fromEntries(url.searchParams), now()) }); return;
        }
        if (route === '/api/appointments' && request.method === 'POST') {
          const data = await readJson(request);
          const result = await store.transact(key, state => createAppointment(state, data, now()));
          const { fingerprint, requestKey, ...appointment } = result;
          json(response, 201, { ...appointment, version:appointment.history.length }); return;
        }
        const appointmentMatch = route.match(/^\/api\/appointments\/([a-zA-Z0-9-]{1,64})$/);
        if (appointmentMatch && request.method === 'PATCH') {
          const data = await readJson(request);
          const result = await store.transact(key, state => updateAppointment(state, appointmentMatch[1], data, now()));
          const { fingerprint, requestKey, ...appointment } = result;
          json(response, 200, { ...appointment, version:appointment.history.length }); return;
        }
        const catalogMatch = route.match(/^\/api\/catalog\/(barbers|services)(?:\/([a-zA-Z0-9-]{1,64}))?$/);
        if (catalogMatch && ((request.method === 'POST' && !catalogMatch[2]) || (request.method === 'PATCH' && catalogMatch[2]))) {
          const data = await readJson(request);
          const item = await store.transact(key, state => saveCatalog(state, catalogMatch[1], catalogMatch[2], data));
          json(response, 200, item); return;
        }
        if (route === '/api/business' && request.method === 'PUT') {
          const data = await readJson(request); json(response, 200, await store.transact(key, state => saveBusiness(state, data))); return;
        }
        if (route === '/api/demo/reset' && request.method === 'POST') {
          if (config.mode !== 'demo') throw new AgendaError('Reinício disponível apenas na demonstração.', 403);
          await readJson(request); await store.reset(key); json(response, 200, { ok:true }); return;
        }
        throw new AgendaError('Rota não encontrada.', 404);
      }
      if (!['GET','HEAD'].includes(request.method)) throw new AgendaError('Método não permitido.', 405);
      const asset = assets.get(route);
      if (!asset) throw new AgendaError('Página não encontrada.', 404);
      response.writeHead(200, { 'Content-Type':asset.contentType, 'Content-Length':asset.body.length });
      response.end(request.method === 'HEAD' ? undefined : asset.body);
    } catch (error) {
      if (!(error instanceof AgendaError)) console.error('Erro na agenda:', error.code || error.name);
      if (!response.headersSent) json(response, error.status || 500, { error:error instanceof AgendaError ? error.message : 'Não foi possível acessar a agenda. Tente novamente.' });
      else response.end();
    }
  });
  server.requestTimeout = 15000; server.headersTimeout = 10000;
  return server;
}

