import { localDateInSaoPaulo } from './validation.js?v=0.3.2';

const messages = document.getElementById('messages');
const choices = document.getElementById('choices');
const composer = document.getElementById('composer');
const answer = document.getElementById('answer');
const errorBox = document.getElementById('error');
let workspace;
let step = 'start';
let busy = false;
let requestKey = '';
let appointmentId = '';
const booking = { serviceId:'', barberId:'any', name:'', phone:'', notes:'', date:'', time:'' };

async function api(path, method = 'GET', data) {
  const response = await fetch(path, { method, credentials:'same-origin', headers:method === 'GET' ? {} : { 'Content-Type':'application/json', 'X-Aparus-Request':'1' }, body:data === undefined ? undefined : JSON.stringify(data) });
  let body;
  try { body = await response.json(); } catch { throw new Error('A agenda não respondeu. Atualize a página e tente novamente.'); }
  if (!response.ok) { const error = new Error(body.error || 'Não foi possível concluir.'); error.status = response.status; throw error; }
  return body;
}
function showError(message = '') { errorBox.textContent = message; errorBox.hidden = !message; }
function say(text, mine = false) {
  const row = document.createElement('div'); row.className = 'message' + (mine ? ' mine' : '');
  const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.textContent = text;
  const time = document.createElement('small'); time.textContent = new Intl.DateTimeFormat('pt-BR', {timeZone:'America/Sao_Paulo', hour:'2-digit', minute:'2-digit'}).format(new Date());
  bubble.append(time); row.append(bubble); messages.append(row); messages.scrollTop = messages.scrollHeight;
}
function clearInput() { choices.replaceChildren(); composer.hidden = true; answer.value = ''; showError(); }
function button(label, onClick, detail = '') {
  const element = document.createElement('button'); element.type = 'button'; element.textContent = label;
  if (detail) { element.className = 'wide'; const small = document.createElement('small'); small.textContent = detail; element.append(small); }
  element.addEventListener('click', () => { if (!busy) onClick(); }); choices.append(element); return element;
}
function askText(prompt, placeholder, next, max = 80) {
  step = next; say(prompt); clearInput(); composer.hidden = false; answer.placeholder = placeholder; answer.maxLength = max; answer.focus();
}
function dateLabel(date) { return date.split('-').reverse().join('/'); }
function service() { return workspace.services.find(item => item.id === booking.serviceId); }
function barberLabel() { return booking.barberId === 'any' ? 'Qualquer profissional disponível' : workspace.barbers.find(item => item.id === booking.barberId)?.name || 'Profissional'; }
function start() {
  clearInput(); messages.replaceChildren(); step = 'start'; requestKey = ''; appointmentId = '';
  Object.assign(booking, {serviceId:'', barberId:'any', name:'', phone:'', notes:'', date:'', time:''});
  say('Olá! 👋 Bem-vindo à Aparu’s. Quer agendar um horário?');
  button('Quero agendar', () => { say('Quero agendar', true); askService(); });
}
function askService() {
  step = 'service'; clearInput(); say('Ótimo! Qual serviço você quer fazer?');
  const available = workspace.services.filter(item => item.active);
  if (!available.length) { say('Ainda não há serviços cadastrados nesta demonstração.'); return; }
  for (const item of available) button(item.name, () => { booking.serviceId = item.id; say(item.name, true); askBarber(); }, item.priceCents == null ? 'Valor a confirmar' : (item.priceCents / 100).toLocaleString('pt-BR', {style:'currency', currency:'BRL'}));
}
function askBarber() {
  step = 'barber'; clearInput(); say('Tem preferência por um profissional?');
  button('Qualquer disponível', () => selectBarber('any'));
  for (const item of workspace.barbers.filter(barber => barber.active)) button(item.name, () => selectBarber(item.id));
}
function selectBarber(id) {
  booking.barberId = id; say(barberLabel(), true);
  askText('Qual é o seu nome? Nesta demonstração, use um nome fictício.', 'Ex.: João Exemplo', 'name');
}
function askPhone() {
  askText('Quer informar um telefone? É opcional nesta demonstração.', 'DDD e número (opcional)', 'phone', 30);
  button('Pular', () => { clearInput(); say('Prefiro não informar', true); askDate(); });
}
function askDate() {
  step = 'date'; clearInput(); say('Qual dia você prefere? Atendemos de segunda a sábado, das 09h às 18h.');
  const row = document.createElement('div'); row.className = 'date-row';
  const input = document.createElement('input'); input.type = 'date'; input.min = localDateInSaoPaulo(); input.value = booking.date || input.min; input.setAttribute('aria-label', 'Dia desejado');
  const select = document.createElement('button'); select.type = 'button'; select.textContent = 'Ver horários';
  select.addEventListener('click', () => { if (busy) return; if (!input.value || input.value < input.min) { showError('Escolha uma data de hoje em diante.'); return; } booking.date = input.value; say(dateLabel(booking.date), true); showSlots(); });
  row.append(input, select); choices.append(row);
}
async function showSlots() {
  step = 'slots'; clearInput(); say('Vou conferir os horários livres para esse dia…'); busy = true;
  try {
    const params = new URLSearchParams({date:booking.date, serviceId:booking.serviceId, barberId:booking.barberId});
    const { slots } = await api('/api/availability?' + params);
    if (!slots.length) { say('Não encontrei horários livres nessa data. Escolha outro dia.'); button('Escolher outro dia', askDate); return; }
    say('Estes horários estão disponíveis. Qual você prefere?');
    for (const slot of slots) button(slot.time, () => { booking.time = slot.time; say(slot.time, true); review(); });
    button('Escolher outro dia', askDate);
  } catch (error) { showError(error.message); button('Tentar novamente', showSlots); button('Escolher outro dia', askDate); }
  finally { busy = false; }
}
function review() {
  step = 'review'; clearInput();
  say(`Confira seu pedido:\n${booking.name} · ${service().name}\n${barberLabel()}\n${dateLabel(booking.date)} às ${booking.time}\nA equipe ainda vai confirmar o horário.`);
  button('Enviar pedido de teste', submitBooking);
  button('Trocar horário', showSlots);
  button('Recomeçar', start);
}
async function submitBooking() {
  if (busy) return; busy = true; showError();
  for (const element of choices.querySelectorAll('button')) element.disabled = true;
  if (!requestKey) requestKey = crypto.randomUUID();
  try {
    const result = await api('/api/appointments', 'POST', {...booking, requestKey});
    appointmentId = result.id; clearInput(); step = 'done';
    say('Pedido enviado para a agenda de demonstração ✅');
    say(`Status: pendente de confirmação.\n${dateLabel(result.date)} às ${result.time} com ${result.barberName}.`);
    button('Consultar status', checkStatus);
    button('Novo agendamento', start);
  } catch (error) {
    if (error.status === 409) { requestKey = ''; say('Esse horário acabou de ficar indisponível. Vamos escolher outro.'); await showSlots(); }
    else { showError(error.message); for (const element of choices.querySelectorAll('button')) element.disabled = false; }
  } finally { busy = false; }
}
async function checkStatus() {
  if (busy || !appointmentId) return; busy = true; showError();
  try {
    const status = await api('/api/requests?' + new URLSearchParams({id:appointmentId, key:requestKey}));
    const labels = {pending:'pendente de confirmação', confirmed:'confirmado', completed:'concluído', cancelled:'cancelado'};
    say(`Seu pedido está ${labels[status.status] || status.status}.`);
  } catch (error) { showError(error.message); }
  finally { busy = false; }
}
composer.addEventListener('submit', event => {
  event.preventDefault(); if (busy) return;
  const value = answer.value.trim();
  if (step === 'name') {
    if (value.length < 2) { showError('Digite um nome com pelo menos 2 letras.'); return; }
    booking.name = value; say(value, true); askPhone();
  } else if (step === 'phone') {
    if (value && (value.length < 8 || !/^[+\d()\s-]+$/.test(value))) { showError('Digite um telefone válido ou escolha Pular.'); return; }
    booking.phone = value; say(value || 'Prefiro não informar', true); askDate();
  }
});
try {
  workspace = await api('/api/workspace');
  if (workspace.mode !== 'demo') throw new Error('Esta conversa está disponível apenas na demonstração.');
  start();
} catch (error) { say('Não consegui abrir a agenda de demonstração.'); showError(error.message); }
