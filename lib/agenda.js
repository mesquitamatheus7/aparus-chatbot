import { randomUUID, createHash } from 'node:crypto';
import { localDateInSaoPaulo } from '../public/validation.js';

export class AgendaError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const fail = (message, status) => { throw new AgendaError(message, status); };
export const statuses = ['pending', 'confirmed', 'completed', 'cancelled'];
const SLOT_MINUTES = 60;
const occupying = new Set(['pending', 'confirmed', 'completed']);
export const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
export const hhmm = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;

export function text(value, label, min = 1, max = 80) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max || /[\u0000-\u001f]/.test(value)) fail(`${label} inválido.`);
  return value.trim();
}
export function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('Informe uma data válida.');
  const parsed = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) fail('Informe uma data válida.');
  return parsed;
}
function validTime(time) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('Informe um horário válido.');
}
// Converte o horário de São Paulo sem depender do fuso do servidor.
export function instant(date, time) {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let result = target;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en', { timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).formatToParts(new Date(result)).map(part => [part.type, part.value]));
    const observed = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    result += target - observed;
  }
  return result;
}
export function emptyWorkspace(demo = true) {
  return {
    schema:1, revision:0,
    business:{ days:[1,2,3,4,5,6], open:'09:00', close:'18:00', step:SLOT_MINUTES },
    barbers:[{ id:'barber-1', name:'Miguel', active:true }, { id:'barber-2', name:'Eduardo', active:true }],
    services:demo ? [
      { id:'cut', name:'Corte', duration:30, priceCents:null, active:true },
      { id:'beard', name:'Barba', duration:20, priceCents:null, active:true },
      { id:'combo', name:'Corte e barba', duration:50, priceCents:null, active:true },
      { id:'visagism', name:'Visagismo', duration:60, priceCents:null, active:true }
    ] : [], appointments:[]
  };
}
function period(workspace, date, time, duration, now) {
  const parsed = validDate(date); validTime(time);
  const today = localDateInSaoPaulo(now);
  if (date < today || (parsed.getTime() - validDate(today).getTime()) / 86400000 > 365) fail('Escolha uma data de hoje até os próximos 12 meses.');
  if (instant(date, time) <= now.getTime()) fail('Esse horário já passou. Escolha um horário futuro.');
  const begin = minutes(time); const end = begin + duration;
  if (!workspace.business.days.includes(parsed.getUTCDay()) || begin < minutes(workspace.business.open) || end > minutes(workspace.business.close)) fail('O atendimento inteiro precisa caber no horário de funcionamento.');
  if (begin % SLOT_MINUTES !== 0) fail('Escolha uma hora cheia, como 09:00 ou 10:00.');
  return { begin, end, endTime:hhmm(end) };
}
function free(workspace, barberId, date, begin, end, excludeId) {
  return !workspace.appointments.some(a => a.id !== excludeId && a.barberId === barberId && a.date === date && occupying.has(a.status) && begin < minutes(a.endTime) && end > minutes(a.time));
}
function chooseBarber(workspace, barberId, date, begin, end, excludeId) {
  const candidates = workspace.barbers.filter(b => b.active && (barberId === 'any' || b.id === barberId));
  if (!candidates.length) fail('Selecione um barbeiro ativo.');
  const barber = candidates.find(b => free(workspace, b.id, date, begin, end, excludeId));
  if (!barber) fail('Esse intervalo já tem um pedido ou atendimento. Escolha outro horário ou barbeiro.', 409);
  return barber;
}
function allowsDay(item,date) {
  return !item.monthly || [1,2,3].includes(validDate(date).getUTCDay());
}
function checkDay(item,date) {
  if(!allowsDay(item,date))fail('O plano mensal permite atendimento somente às segundas, terças e quartas.');
}
export function availability(workspace, query, now = new Date()) {
  validDate(query.date);
  const service = workspace.services.find(s => s.active && s.id === query.serviceId);
  if (!service) fail('Selecione um serviço ativo.');
  if(!allowsDay(service,query.date))return [];
  const slots = [];
  const first = Math.ceil(minutes(workspace.business.open) / SLOT_MINUTES) * SLOT_MINUTES;
  for (let n = first; n + service.duration <= minutes(workspace.business.close); n += SLOT_MINUTES) {
    const time = hhmm(n);
    try {
      period(workspace, query.date, time, service.duration, now);
      const barber = chooseBarber(workspace, query.barberId || 'any', query.date, n, n + service.duration, query.excludeId);
      slots.push({ time, endTime:hhmm(n + service.duration), barberId:barber.id });
    } catch (error) { if (!(error instanceof AgendaError)) throw error; }
  }
  return slots;
}
export function createAppointment(workspace, data, now = new Date()) {
  if (workspace.appointments.length >= 5000) fail('Limite de registros atingido. Exporte e revise a agenda.', 409);
  const requestKey = text(data.requestKey, 'Identificador do pedido', 10, 80);
  const name = text(data.name, 'Nome', 2, 80);
  const phone = data.phone ? text(data.phone, 'Telefone', 8, 30) : '';
  if (phone && !/^[+\d()\s-]+$/.test(phone)) fail('Telefone inválido.');
  const notes = data.notes ? text(data.notes, 'Observação', 1, 300) : '';
  const fingerprint = createHash('sha256').update(JSON.stringify([name, phone, notes, data.serviceId, data.barberId, data.date, data.time])).digest('hex');
  const previous = workspace.appointments.find(a => a.requestKey === requestKey);
  if (previous) { if (previous.fingerprint !== fingerprint) fail('O identificador já foi usado em outro pedido.', 409); return previous; }
  const service = workspace.services.find(s => s.active && s.id === data.serviceId);
  if (!service) fail('Selecione um serviço ativo.');
  checkDay(service,data.date);
  const slot = period(workspace, data.date, data.time, service.duration, now);
  const barber = chooseBarber(workspace, data.barberId || 'any', data.date, slot.begin, slot.end);
  const appointment = {
    id:randomUUID(), requestKey, fingerprint, name, phone, notes,
    serviceId:service.id, serviceName:service.name, monthly:!!service.monthly, duration:service.duration, priceCents:service.priceCents,
    barberId:barber.id, barberName:barber.name, date:data.date, time:data.time, endTime:slot.endTime,
    status:'pending', createdAt:now.toISOString(), updatedAt:now.toISOString(),
    history:[{ action:'created', at:now.toISOString() }]
  };
  workspace.appointments.push(appointment); return appointment;
}
export function updateAppointment(workspace, id, data, now = new Date()) {
  const a = workspace.appointments.find(item => item.id === id);
  if (!a) fail('Pedido não encontrado.', 404);
  if (!Number.isInteger(data.version) || data.version !== a.history.length) fail('Este pedido mudou. Atualize a agenda antes de continuar.', 409);
  if (['completed','cancelled'].includes(a.status)) fail('Este atendimento já foi encerrado.', 409);
  if (data.action === 'confirm') {
    if (a.status !== 'pending') fail('Este pedido já está confirmado.', 409);
    const slot = period(workspace, a.date, a.time, a.duration, now);
    if (!free(workspace, a.barberId, a.date, slot.begin, slot.end, id)) fail('Há conflito de horário.', 409);
    a.status = 'confirmed';
  } else if (data.action === 'cancel') a.status = 'cancelled';
  else if (data.action === 'complete') {
    if (a.status !== 'confirmed') fail('Confirme o pedido antes de concluir.', 409);
    if (instant(a.date, a.endTime) > now.getTime()) fail('O horário de término ainda não chegou.', 409);
    a.status = 'completed';
  } else if (data.action === 'reschedule') {
    checkDay(a,data.date);
    const slot = period(workspace, data.date, data.time, a.duration, now);
    const barber = chooseBarber(workspace, data.barberId || a.barberId, data.date, slot.begin, slot.end, id);
    a.date = data.date; a.time = data.time; a.endTime = slot.endTime; a.barberId = barber.id; a.barberName = barber.name; a.status = 'pending';
  } else fail('Ação inválida.');
  a.updatedAt = now.toISOString(); a.history.push({ action:data.action, at:a.updatedAt }); return a;
}
export function saveCatalog(workspace, kind, id, data) {
  const list = workspace[kind];
  if (!list || !['barbers','services'].includes(kind)) fail('Cadastro inválido.');
  const existing = id ? list.find(item => item.id === id) : null;
  if (id && !existing) fail('Cadastro não encontrado.', 404);
  if (!existing && list.length >= 100) fail('Limite de cadastros atingido.', 409);
  const item = { id:existing?.id || randomUUID(), name:text(data.name, 'Nome', 2, 80), active:data.active !== false };
  if (kind === 'services') {
    if (!Number.isInteger(data.duration) || data.duration < 5 || data.duration > 240) fail('A duração deve estar entre 5 e 240 minutos.');
    if (data.priceCents !== null && (!Number.isInteger(data.priceCents) || data.priceCents < 0 || data.priceCents > 1000000)) fail('Valor inválido.');
    item.monthly = data.monthly === undefined ? !!existing?.monthly : data.monthly === true;
    item.duration = data.duration; item.priceCents = data.priceCents;
  }
  if (existing) Object.assign(existing, item); else list.push(item);
  return item;
}
export function saveBusiness(workspace, data) {
  validTime(data.open); validTime(data.close);
  if (minutes(data.close) <= minutes(data.open)) fail('O fechamento deve ser depois da abertura.');
  if (!Array.isArray(data.days) || !data.days.length || data.days.some(d => !Number.isInteger(d) || d < 0 || d > 6)) fail('Selecione os dias de atendimento.');
  const business = { days:[...new Set(data.days)].sort(), open:data.open, close:data.close, step:SLOT_MINUTES };
  const incompatible = workspace.appointments.some(a => ['pending','confirmed'].includes(a.status) && (!business.days.includes(validDate(a.date).getUTCDay()) || a.time < business.open || a.endTime > business.close));
  if (incompatible) fail('Há pedidos ativos fora desse funcionamento. Reorganize-os antes de alterar.', 409);
  workspace.business = business; return business;
}
export function publicWorkspace(workspace) {
  return { business:{ ...workspace.business, step:SLOT_MINUTES }, barbers:workspace.barbers, services:workspace.services, appointments:workspace.appointments.map(({ fingerprint, requestKey, ...a }) => ({ ...a, version:a.history.length })) };
}
