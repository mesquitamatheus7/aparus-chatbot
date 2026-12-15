import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { DemoStore, readConfig } from './lib/store.js';
import { AgendaError, availability, createAppointment, updateAppointment, saveCatalog, saveBusiness, publicWorkspace } from './lib/agenda.js';
import { login, actorFor, logout, saveAccount, listAccounts } from './lib/auth.js';

const assetNames = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/equipe': ['index.html', 'text/html; charset=utf-8'],
  '/configuracoes': ['index.html', 'text/html; charset=utf-8'],
  '/relatorios': ['index.html', 'text/html; charset=utf-8'],
  '/whatsapp': ['whatsapp.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/whatsapp.css': ['whatsapp.css', 'text/css; charset=utf-8'],
  '/whatsapp.js': ['whatsapp.js', 'text/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/timeline.js': ['timeline.js', 'text/javascript; charset=utf-8'],
  '/validation.js': ['validation.js', 'text/javascript; charset=utf-8']
};
const assets = new Map(Object.entries(assetNames).map(([route, [file, contentType]]) =>
  [route, { body: readFileSync(new URL(`./public/${file}`, import.meta.url)), contentType }]
));

function authToken(request) { return request.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('aparus_session='))?.slice(15) || ''; }
function cookieHeader(token, request, age = 28800) {
  const secure = request.socket.encrypted || request.headers['x-forwarded-proto'] === 'https';
  return `aparus_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`;
}
function requireActor(actor, role) {
  if (!actor) throw new AgendaError('Entre com seu usuário e senha para acessar a equipe.', 401);
  if (role && actor.role !== role) throw new AgendaError('Acesso reservado à administração.', 403);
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
      if (route === '/health' && request.method === 'GET') { json(response, 200, { status:'ok', mode:config.mode, whatsappConnected:false, version:'0.3.2' }); return; }
      if (route.startsWith('/api/')) {
        const key = session(request, response, config);
        const state = await store.read(key);
        const actor = config.mode === 'demo' ? { role:'admin', name:'Demonstração' } : actorFor(state, authToken(request), now());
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
        if (route === '/api/login' && request.method === 'POST') {
          if (config.mode === 'demo') throw new AgendaError('A demonstração já está aberta.', 403);
          const data = await readJson(request);
          const result = await store.transact(key, workspace => login(workspace, config, data.username, data.password, now()));
          response.setHeader('Set-Cookie', cookieHeader(result.token, request));
          json(response, 200, { actor:result.actor }); return;
        }
        if (route === '/api/logout' && request.method === 'POST') {
          requireActor(actor); await readJson(request);
          await store.transact(key, workspace => logout(workspace, authToken(request)));
          response.setHeader('Set-Cookie', cookieHeader('', request, 0)); json(response, 200, { ok:true }); return;
        }
        if (route === '/api/workspace' && request.method === 'GET') {
          const visible = publicWorkspace(state);
          const appointments = actor ? visible.appointments.filter(a => actor.role === 'admin' || a.barberId === actor.barberId) : [];
          json(response, 200, { ...visible, appointments, actor, accounts:actor?.role === 'admin' ? listAccounts(state) : undefined, mode:config.mode, serverNow:now().toISOString(), whatsappConnected:false }); return;
        }
        if (route === '/api/requests' && request.method === 'GET') {
          const id = url.searchParams.get('id'); const requestKey = url.searchParams.get('key');
          const a = state.appointments.find(item => item.id === id && item.requestKey === requestKey);
          if (!a) throw new AgendaError('Pedido não encontrado.', 404);
          json(response, 200, { id:a.id, status:a.status, name:a.name, serviceName:a.serviceName, barberName:a.barberName, date:a.date, time:a.time, endTime:a.endTime, priceCents:a.priceCents, monthly:a.monthly }); return;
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
          requireActor(actor);
          if (actor.role === 'barber' && !state.appointments.some(a => a.id === appointmentMatch[1] && a.barberId === actor.barberId)) throw new AgendaError('Pedido fora da sua agenda.', 403);
          const data = await readJson(request);
          if (actor.role === 'barber' && data.action === 'reschedule' && data.barberId && data.barberId !== actor.barberId) throw new AgendaError('Não é possível transferir para outro profissional.', 403);
          const result = await store.transact(key, state => updateAppointment(state, appointmentMatch[1], data, now()));
          const { fingerprint, requestKey, ...appointment } = result;
          json(response, 200, { ...appointment, version:appointment.history.length }); return;
        }
        const catalogMatch = route.match(/^\/api\/catalog\/(barbers|services)(?:\/([a-zA-Z0-9-]{1,64}))?$/);
        if (catalogMatch && ((request.method === 'POST' && !catalogMatch[2]) || (request.method === 'PATCH' && catalogMatch[2]))) {
          requireActor(actor, 'admin');
          const data = await readJson(request);
          const item = await store.transact(key, state => saveCatalog(state, catalogMatch[1], catalogMatch[2], data));
          json(response, 200, item); return;
        }
        if (route === '/api/business' && request.method === 'PUT') {
          requireActor(actor, 'admin');
          const data = await readJson(request); json(response, 200, await store.transact(key, state => saveBusiness(state, data))); return;
        }
        if (route === '/api/accounts' && request.method === 'POST') {
          requireActor(actor, 'admin'); const data = await readJson(request);
          if (typeof data.username === 'string' && data.username.toLowerCase() === config.adminUser?.toLowerCase()) throw new AgendaError('Esse usuário está reservado para a administração.', 409);
          json(response, 201, await store.transact(key, workspace => saveAccount(workspace, data))); return;
        }
        if (route === '/api/reports' && request.method === 'GET') {
          requireActor(actor);
          const from = url.searchParams.get('from'), to = url.searchParams.get('to');
          if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '') || from > to) throw new AgendaError('Informe um período válido.');
          const rows = state.appointments.filter(a => a.date >= from && a.date <= to && (actor.role === 'admin' || a.barberId === actor.barberId));
          const summary = { total:rows.length, pending:0, confirmed:0, completed:0, cancelled:0, revenueCents:0 };
          for (const a of rows) { summary[a.status]++; if (a.status === 'completed' && Number.isInteger(a.priceCents)) summary.revenueCents += a.priceCents; }
          const byBarber = state.barbers.filter(b => actor.role === 'admin' || b.id === actor.barberId).map(b => ({ barberId:b.id, name:b.name, total:rows.filter(a => a.barberId === b.id).length, completed:rows.filter(a => a.barberId === b.id && a.status === 'completed').length, revenueCents:rows.filter(a => a.barberId === b.id && a.status === 'completed').reduce((sum, a) => sum + (Number.isInteger(a.priceCents) ? a.priceCents : 0), 0) }));
          json(response, 200, { from, to, summary, byBarber }); return;
        }
        if (route === '/api/demo/reset' && request.method === 'POST') {
          if (config.mode !== 'demo') throw new AgendaError('Reinício disponível apenas na demonstração.', 403);
          await readJson(request); await store.reset(key); json(response, 200, { ok:true }); return;
        }
        throw new AgendaError('Rota não encontrada.', 404);
      }
      if (!['GET','HEAD'].includes(request.method)) throw new AgendaError('Método não permitido.', 405);
      if (route === '/whatsapp' && config.mode !== 'demo') throw new AgendaError('Simulação disponível apenas no modo de demonstração.', 404);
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

