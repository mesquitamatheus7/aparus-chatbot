import { localDateInSaoPaulo } from './validation.js?v=0.3.2';
import { createDayTimeline } from './timeline.js?v=0.3.2';

const app = document.getElementById('app');
const feedback = document.getElementById('feedback');
const editor = document.getElementById('editor');
const labels = { pending:'Pendente', confirmed:'Confirmado', completed:'Concluído', cancelled:'Cancelado' };
const dayNames = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = cents => cents === null ? 'Valor a confirmar' : (cents / 100).toLocaleString('pt-BR', {style:'currency',currency:'BRL'});
const planDays = 'Somente segunda, terça e quarta';
const priceLabel = item => money(item.priceCents) + (item.monthly ? ' por mês · ' + planDays : '');
const dateText = date => new Intl.DateTimeFormat('pt-BR', { weekday:'long', day:'numeric',month:'long',timeZone:'UTC' }).format(new Date(date + 'T12:00:00Z'));
const shortDate = date => date.split('-').reverse().join('/');
let workspace;
let report;
let busy = false;
let panelDate = localDateInSaoPaulo();
let barberFilter = 'all'; let statusFilter = 'all';
const initialChat = () => ({step:'start',serviceId:'',barberId:'any',name:'',phone:'',notes:'',date:localDateInSaoPaulo(),time:'',requestKey:'',appointmentId:''});
let chat = initialChat();

async function api(path, method = 'GET', data) {
  const response = await fetch(path, { method, credentials:'same-origin', headers:method === 'GET' ? {} : {'Content-Type':'application/json','X-Aparus-Request':'1'}, body:data === undefined ? undefined : JSON.stringify(data) });
  let body; try { body = await response.json(); } catch { throw new Error('A hospedagem não respondeu como esperado. Tente atualizar a página.'); }
  if (!response.ok) { const error = new Error(body.error || 'Não foi possível concluir.'); error.status = response.status; throw error; }
  return body;
}
function notice(message = '', error = false) {
  feedback.textContent = message; feedback.className = message ? (error ? 'feedback error' : 'feedback success') : '';
  feedback.setAttribute('role',error ? 'alert' : 'status');
}
async function refresh() {
  workspace = await api('/api/workspace');
  if(chat.appointmentId && chat.requestKey) {
    try { chat.request = await api('/api/requests?'+new URLSearchParams({id:chat.appointmentId,key:chat.requestKey})); }
    catch { chat.request = null; }
  }
  document.getElementById('mode-note').textContent = workspace.mode === 'demo'
    ? 'DEMONSTRAÇÃO · Durações de exemplo, valores a confirmar. Use dados fictícios. Os testes são separados por navegador e podem ser apagados ao reiniciar o servidor.'
    : workspace.actor ? `EQUIPE · ${workspace.actor.name} · WhatsApp ainda desconectado.` : 'ATENDIMENTO · Envie um pedido de horário. A equipe fará a confirmação.';
}
async function perform(task, success) {
  if (busy) return; busy = true; app.setAttribute('aria-busy','true');
  try { await task(); if(success)notice(success); }
  catch(error) { notice(error.message, true); }
  finally { busy = false; app.removeAttribute('aria-busy'); }
}
function navigate(path) { history.pushState({},'',path); notice(); render(); }
function getService() { return workspace.services.find(s => s.id === chat.serviceId); }
function barberName(id) { return id === 'any' ? 'Qualquer disponível' : workspace.barbers.find(b => b.id === id)?.name || 'Profissional'; }
function option(id, label, selected) { return `<option value="${esc(id)}"${selected === id ? ' selected' : ''}>${esc(label)}</option>`; }
function badge(status) { return `<span class="badge ${esc(status)}">${esc(labels[status])}</span>`; }
function activeBarberOptions(selected, includeAny = true) { return (includeAny ? option('any','Qualquer disponível',selected) : '') + workspace.barbers.filter(b=>b.active).map(b=>option(b.id,b.name,selected)).join(''); }
function bubble(message, who = 'bot') { return `<div class="bubble ${who === 'user' ? 'user' : ''}"><span class="speaker">${who === 'user' ? 'Cliente' : 'Assistente virtual'}</span><p>${esc(message)}</p></div>`; }
function action(label, name, extra = '', primary = false) { return `<button type="button" data-action="${name}" ${extra} class="${primary ? 'primary' : 'secondary'}">${esc(label)}</button>`; }
function summary(a) {
  return `<dl class="booking-summary"><div><dt>Cliente</dt><dd>${esc(a.name)}</dd></div><div><dt>Serviço</dt><dd>${esc(a.serviceName)}</dd></div><div><dt>Profissional</dt><dd>${esc(a.barberName)}</dd></div><div><dt>Dia e horário</dt><dd>${esc(shortDate(a.date))} · ${esc(a.time)}</dd></div><div><dt>Valor</dt><dd>${esc(priceLabel(a))}</dd></div></dl>`;
}
function renderChat() {
  const service = getService(); let content=''; let buttons='';
  const draft = { ...chat, serviceName:service?.name, barberName:barberName(chat.barberId), priceCents:service?.priceCents ?? null, monthly:!!service?.monthly };
  if(chat.step==='start') {
    content=bubble('Olá! Bem-vindo à Aparu’s 💈 Sou o assistente virtual. Como posso ajudar?');
    buttons=action('Solicitar um horário','schedule','',true)+action('Serviços e valores','services')+action('Funcionamento','hours');
  } else if(chat.step==='service') {
    content=bubble('Qual serviço você procura?');
    buttons=workspace.services.filter(s=>s.active).map(s=>`<button type="button" data-action="service" data-id="${esc(s.id)}" class="service-choice"><span>${esc(s.name)}</span><small>${esc(priceLabel(s))}</small></button>`).join('') || '<p>Cadastre os serviços na área Cadastros para começar.</p>';
  } else if(chat.step==='barber') {
    content=bubble(service.name,'user')+bubble('Você tem preferência por um barbeiro?');
    buttons=action('Qualquer disponível','barber','data-id="any"',true)+workspace.barbers.filter(b=>b.active).map(b=>action(b.name,'barber',`data-id="${esc(b.id)}"`)).join('');
    if(!workspace.barbers.some(b=>b.active))buttons='<p>Cadastre um barbeiro ativo para receber pedidos.</p>';
  } else if(chat.step==='name') {
    content=bubble(barberName(chat.barberId),'user')+bubble('Como você se chama?');
    buttons=`<form data-form="identity"><label>Nome${workspace.mode==='demo'?' fictício':''}<input name="name" autocomplete="off" minlength="2" maxlength="80" required value="${esc(chat.name)}" placeholder="Ex.: João Exemplo"></label><label>Telefone (opcional)<input name="phone" type="tel" autocomplete="off" maxlength="30" value="${esc(chat.phone)}" placeholder="DDD e número"></label><label>Observação (opcional)<textarea name="notes" maxlength="300" rows="2">${esc(chat.notes)}</textarea></label><button class="primary" type="submit">Continuar</button></form>`;
  } else if(chat.step==='when') {
    content=bubble(`${chat.name}, qual dia e horário você prefere? O pedido ainda vai depender da confirmação da equipe.`);
    buttons=`<form data-form="when"><label>Dia desejado<input name="date" type="date" min="${localDateInSaoPaulo()}" value="${esc(chat.date)}" required></label><div id="slot-area" aria-live="polite"><p class="muted">Consultando horários…</p></div><button class="primary" type="submit">Revisar pedido</button></form>`;
  } else if(chat.step==='review') {
    content=bubble('Confira os dados antes de solicitar.')+summary(draft)+bubble('O horário ficará pendente até a equipe confirmar.');
    buttons=action('Solicitar esse horário','submit-request','',true)+action('Alterar dia ou horário','change-time')+action('Alterar serviço','schedule');
  } else if(chat.step==='request') {
    const a=chat.request;
    if(a) {
      const message={pending:`Pedido recebido, ${a.name}! Aguarde a confirmação da equipe.`,confirmed:`A equipe confirmou seu pedido, ${a.name}.`,cancelled:'Este pedido foi cancelado pela equipe.',completed:'Este atendimento foi concluído.'}[a.status];
      content=badge(a.status)+bubble(message)+summary(a);
      buttons=action('Atualizar situação','refresh-request')+action('Fazer outro pedido','restart');
    } else content=bubble('Esse teste não está mais disponível. Comece um novo pedido.');
  } else if(chat.step==='services') {
    content=bubble('Estes são os serviços cadastrados. Valores em branco serão informados pela equipe.');
    buttons=`<ul class="plain-list">${workspace.services.filter(s=>s.active).map(s=>`<li><span>${esc(s.name)}</span><span>${esc(priceLabel(s))}</span></li>`).join('')}</ul>`+action('Solicitar um horário','schedule','',true);
  } else if(chat.step==='hours') {
    content=bubble(`Atendimento em Carapicuíba, ${workspace.business.days.map(d=>dayNames[d]).join(', ')}, das ${workspace.business.open} às ${workspace.business.close}. Consulte a equipe sobre feriados e endereço completo.`);
    buttons=action('Solicitar um horário','schedule','',true);
  }
  app.innerHTML=`<div class="page-title"><div><span class="eyebrow">ATENDIMENTO</span><h1>Um horário, sem complicação.</h1><p>Escolha o serviço e solicite seu horário. A equipe cuida da confirmação.</p></div></div><div class="customer-layout"><section class="phone" aria-label="Conversa de atendimento"><header class="chat-header"><span class="scissors" aria-hidden="true">✂</span><div><strong>Aparu’s</strong><small>Assistente virtual</small></div></header><div class="chat-content"><div class="messages" aria-live="polite">${content}</div><div class="chat-actions">${buttons}</div>${chat.step!=='start'?'<button type="button" class="quiet" data-action="restart">Voltar ao início</button>':''}</div></section><aside class="how-it-works"><span class="eyebrow">VOCÊ ESCOLHE. A EQUIPE CONFIRMA.</span><h2>Seu pedido aparece na agenda.</h2><ol><li>Escolha serviço e profissional.</li><li>Veja os horários livres.</li><li>Revise e envie seu pedido.</li><li>A equipe verifica e confirma.</li></ol><p class="note">Pedidos pendentes também bloqueiam o intervalo, para evitar que duas pessoas solicitem o mesmo horário com o mesmo barbeiro.</p><a class="text-link" href="/equipe">Conhecer a agenda da equipe</a></aside></div>`;
  if(chat.step==='when') loadSlots();
}
async function loadSlots() {
  const area=document.getElementById('slot-area'); if(!area)return;
  const requestedDate=chat.date;
  if(getService()?.monthly && ![1,2,3].includes(new Date(requestedDate+'T12:00:00Z').getUTCDay())){
    area.textContent='Plano mensal · '+planDays+'. Escolha outra data.';
    return;
  }
  area.innerHTML='<p class="muted">Consultando horários…</p>';
  try {
    const {slots}=await api('/api/availability?'+new URLSearchParams({date:requestedDate,serviceId:chat.serviceId,barberId:chat.barberId}));
    if(!area.isConnected || chat.date!==requestedDate)return;
    area.innerHTML=slots.length?`<label>Horário desejado<select name="time" required>${option('','Escolha um horário',chat.time)}${slots.map(s=>option(s.time,s.time,chat.time)).join('')}</select></label><p class="field-hint">A confirmação será feita pela equipe.</p>`:'<p class="empty-inline">Nenhum horário livre nesse dia para esta escolha. Tente outra data ou outro profissional.</p>';
  } catch(error){if(area.isConnected)area.textContent=error.message;}
}
function appointmentCard(a) {
  const doneAllowed=a.status==='confirmed' && new Date(`${a.date}T${a.endTime}:00-03:00`) <= new Date(workspace.serverNow);
  const active=['pending','confirmed'].includes(a.status);
  return `<article class="appointment"><div class="appointment-top"><span class="appointment-time">${esc(a.time)}</span>${badge(a.status)}</div><h3>${esc(a.name)}</h3><p>${esc(a.serviceName)} · ${esc(priceLabel(a))}</p><details><summary>Detalhes e ações</summary><div class="appointment-details">${a.phone?`<p><strong>Telefone:</strong> ${esc(a.phone)}</p>`:''}${a.notes?`<p><strong>Observação:</strong> ${esc(a.notes)}</p>`:''}<p class="muted">Criado em ${esc(new Date(a.createdAt).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))}</p><div class="action-row">${a.status==='pending'?action('Confirmar','confirm',`data-id="${a.id}"`,true):''}${active?action('Remarcar','reschedule',`data-id="${a.id}"`):''}${doneAllowed?action('Concluir','complete',`data-id="${a.id}"`):''}${active?action('Cancelar pedido','cancel',`data-id="${a.id}"`):''}</div><p class="field-hint">A alteração fica registrada na agenda. Nenhuma mensagem de WhatsApp será enviada.</p></div></details></article>`;
}
function rescheduleOptions(a) {
  const minutes = time => Number(time.slice(0,2))*60 + Number(time.slice(3));
  const {open,close,step} = workspace.business;
  const choices = [option('', 'Escolha um horário', a.time)];
  for(let n=Math.ceil(minutes(open)/step)*step;n+a.duration<=minutes(close);n+=step){
    const time=String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
    choices.push(option(time,time,a.time));
  }
  return choices.join('');
}
function renderAgenda() {
  const day=workspace.appointments.filter(a=>a.date===panelDate);
  const filtered=day.filter(a=>(barberFilter==='all'||a.barberId===barberFilter)&&(statusFilter==='all'||a.status===statusFilter));
  const barbers=workspace.barbers.filter(b=>(b.active||day.some(a=>a.barberId===b.id))&&(barberFilter==='all'||b.id===barberFilter)&&(workspace.actor?.role!=='barber'||b.id===workspace.actor.barberId));
  const counts=type=>day.filter(a=>a.status===type&&(barberFilter==='all'||a.barberId===barberFilter)).length;
  app.innerHTML=`<div class="page-title"><div><span class="eyebrow">AGENDA DA EQUIPE</span><h1>O dia, organizado.</h1><p>${esc(dateText(panelDate))} · ${day.length} ${day.length===1?'pedido':'pedidos'}</p></div><div class="action-row"><button type="button" class="secondary" data-action="refresh">Atualizar</button><a class="button primary" href="/">Criar pedido</a></div></div><div class="stat-row"><div><span>Pendentes</span><strong>${counts('pending')}</strong></div><div><span>Confirmados</span><strong>${counts('confirmed')}</strong></div><div><span>Concluídos</span><strong>${counts('completed')}</strong></div></div><div class="agenda-controls"><div class="date-control"><button type="button" class="secondary" data-action="previous-day" aria-label="Dia anterior">Anterior</button><label>Dia da agenda<input id="panel-date" type="date" value="${esc(panelDate)}"></label><button type="button" class="secondary" data-action="next-day" aria-label="Próximo dia">Próximo</button><button type="button" class="quiet" data-action="today">Hoje</button></div><label>Profissional<select id="barber-filter">${option('all','Todos os barbeiros',barberFilter)}${workspace.barbers.map(b=>option(b.id,b.name,barberFilter)).join('')}</select></label><label>Status<select id="status-filter">${option('all','Todos os status',statusFilter)}${Object.entries(labels).map(([id,name])=>option(id,name,statusFilter)).join('')}</select></label></div><div class="barber-grid">${barbers.map(b=>{const records=filtered.filter(a=>a.barberId===b.id).sort((a,b)=>a.time.localeCompare(b.time));return `<section class="barber-column"><header><span class="barber-monogram" aria-hidden="true">${esc(b.name.charAt(0))}</span><div><h2>${esc(b.name)}</h2><p>${records.length} ${records.length===1?'atendimento':'atendimentos'}</p></div></header><div class="appointment-list">${records.length?records.map(appointmentCard).join(''):'<div class="empty-state"><h3>Agenda livre por aqui.</h3><p>Nenhum pedido com estes filtros.</p></div>'}</div></section>`;}).join('')||'<div class="empty-state"><h2>Cadastre os profissionais.</h2><p>Os pedidos serão organizados em uma agenda por barbeiro.</p><a href="/configuracoes">Abrir cadastros</a></div>'}</div>`;
  if(barbers.length) {
    const grid=app.querySelector('.barber-grid');
    const hasEvents=filtered.some(a=>a.status!=='cancelled');
    const closed=!workspace.business.days.includes(new Date(panelDate+'T12:00:00Z').getUTCDay());
    if(closed && !hasEvents)grid.innerHTML='<div class="empty-state"><h2>Sem expediente neste dia.</h2><p>Miguel e Eduardo atendem de segunda a sábado. Selecione outro dia na agenda.</p></div>';
    else grid.replaceWith(createDayTimeline(barbers,filtered,workspace.business));
    const cancelled=filtered.filter(a=>a.status==='cancelled');
    if(cancelled.length) {
      const section=document.createElement('section');section.className='cancelled-section';
      const heading=document.createElement('h2');heading.textContent=`Cancelados no dia · ${cancelled.length}`;
      const list=document.createElement('div');list.className='barber-grid';list.innerHTML=cancelled.map(appointmentCard).join('');
      section.append(heading,list);app.append(section);
    }
  }
}
function renderSettings() {
  app.innerHTML=`<div class="page-title"><div><span class="eyebrow">CADASTROS</span><h1>Do jeito da barbearia.</h1><p>Defina profissionais, serviços e funcionamento.</p></div></div>${workspace.mode==='demo'?'<p class="settings-warning">Miguel e Eduardo já estão cadastrados. As durações são exemplos e os valores estão em branco até você informar a tabela real.</p>':''}<div class="settings-grid"><section class="settings-section"><div class="section-title"><h2>Barbeiros</h2>${action('Adicionar','edit-barber','')}</div><div class="catalog-list">${workspace.barbers.map(b=>`<div><span><strong>${esc(b.name)}</strong><small>${b.active?'Ativo':'Inativo'}</small></span>${action('Editar','edit-barber',`data-id="${b.id}"`)}</div>`).join('')}</div></section><section class="settings-section"><div class="section-title"><h2>Serviços</h2>${action('Adicionar','edit-service','')}</div><div class="catalog-list">${workspace.services.map(s=>`<div><span><strong>${esc(s.name)}</strong><small>${esc(priceLabel(s))} · ${s.active?'Ativo':'Inativo'}</small></span>${action('Editar','edit-service',`data-id="${s.id}"`)}</div>`).join('')}</div></section></div><section class="settings-section business-section"><h2>Funcionamento</h2><form data-form="business"><fieldset><legend>Dias de atendimento</legend><div class="weekday-options">${dayNames.map((name,i)=>`<label><input type="checkbox" name="days" value="${i}"${workspace.business.days.includes(i)?' checked':''}>${name}</label>`).join('')}</div></fieldset><div class="form-grid"><label>Abertura<input type="time" name="open" required value="${workspace.business.open}"></label><label>Fechamento<input type="time" name="close" required value="${workspace.business.close}"></label><p class="field-hint">Os atendimentos começam de hora em hora.</p></div><button type="submit" class="primary">Salvar funcionamento</button></form></section>`;
  app.insertAdjacentHTML('beforeend',`<section class="settings-section business-section"><h2>Acesso da equipe</h2><p>Crie um usuário para cada profissional. Cada barbeiro verá apenas seus próprios pedidos.</p><div class="catalog-list">${(workspace.accounts||[]).map(a=>`<div><strong>${esc(a.name)}</strong><small>${esc(a.username)}</small></div>`).join('')}</div><form data-form="account"><label>Profissional<select name="barberId" required>${workspace.barbers.filter(b=>b.active).map(b=>option(b.id,b.name,'')).join('')}</select></label><label>Usuário<input name="username" minlength="3" maxlength="40" autocomplete="off" required></label><label>Senha inicial<input name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></label><button class="primary" type="submit">Criar acesso</button></form></section>`);
}
function renderLogin() {
  app.innerHTML=`<section class="settings-section login-box"><span class="eyebrow">ÁREA DA EQUIPE</span><h1>Entrar na agenda</h1><p>Use seu usuário e senha para ver os atendimentos.</p><form data-form="login"><label>Usuário<input name="username" autocomplete="username" required></label><label>Senha<input name="password" type="password" autocomplete="current-password" required></label><button class="primary" type="submit">Entrar</button></form></section>`;
}
async function loadReport() {
  const from=document.getElementById('report-from')?.value || localDateInSaoPaulo().slice(0,7)+'-01';
  const to=document.getElementById('report-to')?.value || localDateInSaoPaulo();
  report=await api('/api/reports?'+new URLSearchParams({from,to})); render();
}
function renderReports() {
  const from=report?.from || localDateInSaoPaulo().slice(0,7)+'-01', to=report?.to || localDateInSaoPaulo();
  app.innerHTML=`<div class="page-title"><div><span class="eyebrow">RELATÓRIOS</span><h1>Resumo dos atendimentos</h1></div></div><form data-form="report" class="form-grid report-filter"><label>De<input id="report-from" name="from" type="date" value="${from}" required></label><label>Até<input id="report-to" name="to" type="date" value="${to}" required></label><button class="primary" type="submit">Atualizar</button></form>${report?`<div class="stat-row"><div><span>Pedidos</span><strong>${report.summary.total}</strong></div><div><span>Concluídos</span><strong>${report.summary.completed}</strong></div><div><span>Receita estimada*</span><strong>${money(report.summary.revenueCents)}</strong></div></div><p> Pendentes: ${report.summary.pending} · Confirmados: ${report.summary.confirmed} · Cancelados: ${report.summary.cancelled}</p><section class="settings-section"><h2>Por profissional</h2><div class="catalog-list">${report.byBarber.map(b=>`<div><span><strong>${esc(b.name)}</strong><small>${b.total} pedidos · ${b.completed} concluídos</small></span><strong>${money(b.revenueCents)}</strong></div>`).join('')}</div></section><p class="field-hint">* Soma dos valores cadastrados dos atendimentos concluídos. Não representa pagamentos recebidos.</p>`:'<p>Escolha o período para ver o relatório.</p>'}`;
}
function render() {
  if(!workspace)return;
  for(const link of document.querySelectorAll('.main-nav a')) {
    if(new URL(link.href).pathname===location.pathname)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
    if(new URL(link.href).pathname==='/configuracoes')link.hidden=!!workspace.actor && workspace.actor.role!=='admin';
    if(new URL(link.href).pathname==='/whatsapp')link.hidden=workspace.mode!=='demo';
  }
  let logoutButton=document.getElementById('logout-button');
  if(workspace.actor && workspace.mode!=='demo' && !logoutButton){logoutButton=document.createElement('button');logoutButton.id='logout-button';logoutButton.className='quiet';logoutButton.dataset.action='logout';logoutButton.textContent='Sair da equipe';document.querySelector('.main-nav').append(logoutButton);}
  if(logoutButton)logoutButton.hidden=!workspace.actor;
  if(location.pathname!=='/' && !workspace.actor){renderLogin();return;}
  if(location.pathname==='/equipe')renderAgenda();else if(location.pathname==='/configuracoes')workspace.actor.role==='admin'?renderSettings():navigate('/equipe');else if(location.pathname==='/relatorios')renderReports();else renderChat();
}
function showDialog(title, body) {
  if(editor.open)editor.close();
  editor.innerHTML=`<div class="dialog-top"><h2 id="dialog-title">${esc(title)}</h2><button class="quiet" type="button" data-action="close-dialog" aria-label="Fechar janela">Fechar</button></div>${body}<div id="dialog-error" role="alert"></div>`;
  editor.showModal();
}
function editCatalog(kind,id) {
  const service=kind==='services'; const item=workspace[kind].find(i=>i.id===id);
  showDialog(item?'Editar cadastro':service?'Adicionar serviço':'Adicionar barbeiro',`<form data-form="catalog" data-kind="${kind}" data-id="${esc(id||'')}"><label>Nome<input name="name" minlength="2" maxlength="80" required value="${esc(item?.name||'')}"></label>${service?`<div class="form-grid"><label>Duração (minutos)<input type="number" name="duration" min="5" max="240" required value="${item?.duration||30}"></label><label class="checkbox-label"><input type="checkbox" name="monthly"${item?.monthly?" checked":""}>Plano mensal · ${planDays}</label><label>Valor em R$ (opcional)<input type="number" name="price" min="0" max="10000" step="0.01" value="${item?.priceCents===null||!item?'':item.priceCents/100}"></label></div>`:''}<label class="checkbox-label"><input name="active" type="checkbox"${item?.active!==false?' checked':''}>Cadastro ativo</label><p class="field-hint">Alterações no cadastro não mudam os dados dos pedidos já registrados.</p><button type="submit" class="primary">Salvar cadastro</button></form>`);
}
document.addEventListener('click',event=>{
  const link=event.target.closest('a');
  if(link && link.origin===location.origin && ['/', '/equipe', '/configuracoes', '/relatorios'].includes(link.pathname) && !event.ctrlKey && !event.metaKey) {event.preventDefault();navigate(link.pathname);if(link.pathname==='/relatorios'&&workspace?.actor)loadReport().catch(e=>notice(e.message,true));return;}
  const button=event.target.closest('[data-action]'); if(!button||busy)return;
  const name=button.dataset.action; const id=button.dataset.id;
  if(name==='close-dialog'){editor.close();return;}
  if(name==='schedule'){chat.step='service';chat.requestKey='';render();}
  else if(name==='service'){chat.serviceId=id;chat.step='barber';render();}
  else if(name==='barber'){chat.barberId=id;chat.step='name';render();}
  else if(['services','hours'].includes(name)){chat.step=name;render();}
  else if(name==='restart'){chat=initialChat();render();}
  else if(name==='change-time'){chat.step='when';chat.requestKey='';render();}
  else if(name==='submit-request')perform(async()=>{
    if(!chat.requestKey)chat.requestKey=crypto.randomUUID();
    try {const a=await api('/api/appointments','POST',chat);chat.appointmentId=a.id;panelDate=a.date;chat.step='request';await refresh();render();}
    catch(error){if(error.status===409){chat.step='when';chat.time='';chat.requestKey='';await refresh();render();}throw error;}
  });
  else if(name==='open-agenda'){panelDate=button.dataset.date||panelDate;navigate('/equipe');}
  else if(name==='refresh'||name==='refresh-request')perform(async()=>{await refresh();render();},'Agenda atualizada.');
  else if(name==='logout')perform(async()=>{await api('/api/logout','POST',{});await refresh();navigate('/');},'Sessão encerrada.');
  else if(name==='today'){panelDate=localDateInSaoPaulo();render();}
  else if(name==='previous-day'||name==='next-day'){const date=new Date(panelDate+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+(name==='next-day'?1:-1));panelDate=date.toISOString().slice(0,10);render();}
  else if(name==='edit-barber')editCatalog('barbers',id);
  else if(name==='edit-service')editCatalog('services',id);
  else if(name==='view-appointments') {
    const ids=(button.dataset.ids||'').split(',');const records=workspace.appointments.filter(a=>ids.includes(a.id));
    showDialog(records.length===1?'Detalhes do atendimento':'Atendimentos',records.map(a=>appointmentCard(a).replace('<details>','<details open>')).join(''));
  }
  else if(['confirm','cancel','complete','reschedule'].includes(name)) {
    const a=workspace.appointments.find(a=>a.id===id); if(!a)return;
    if(name==='reschedule')showDialog('Remarcar pedido',`<p>${esc(a.name)} · ${esc(a.serviceName)}${a.monthly?" · "+planDays:""}</p><form data-form="reschedule" data-id="${a.id}" data-version="${a.version}"><label>Profissional<select name="barberId">${workspace.actor?.role==='barber'?option(a.barberId,a.barberName,a.barberId):activeBarberOptions(a.barberId)}</select></label><div class="form-grid"><label>Novo dia<input type="date" name="date" min="${localDateInSaoPaulo()}" value="${a.date}" required></label><label>Novo horário<select name="time" required>${rescheduleOptions(a)}</select></label></div><p class="field-hint">A disponibilidade será verificada ao salvar. O pedido voltará a pendente para a equipe confirmar.</p><button class="primary" type="submit">Salvar remarcação</button></form>`);
    else if(name==='cancel')showDialog('Cancelar pedido',`<p>Cancelar o pedido de ${esc(a.name)} para ${esc(shortDate(a.date))}, às ${a.time}?</p><form data-form="cancel" data-id="${a.id}" data-version="${a.version}"><button class="danger" type="submit">Confirmar cancelamento</button></form>`);
    else perform(async()=>{await api('/api/appointments/'+id,'PATCH',{action:name,version:a.version});if(editor.open)editor.close();await refresh();render();},name==='confirm'?'Pedido confirmado na agenda. Nenhuma mensagem foi enviada.':'Atendimento concluído.');
  }
});
document.addEventListener('change',event=>{
  const el=event.target;
  if(el.id==='panel-date'&&el.value){panelDate=el.value;render();}
  else if(el.id==='barber-filter'){barberFilter=el.value;render();}
  else if(el.id==='status-filter'){statusFilter=el.value;render();}
  else if(el.name==='date'&&el.closest('[data-form="when"]')){chat.date=el.value;chat.time='';chat.requestKey='';loadSlots();}
});
document.addEventListener('submit',event=>{
  const form=event.target.closest('form[data-form]');if(!form)return;event.preventDefault();if(busy)return;
  const values=Object.fromEntries(new FormData(form)); const type=form.dataset.form;
  if(type==='identity'){chat.name=values.name.trim();chat.phone=values.phone.trim();chat.notes=values.notes.trim();chat.step='when';chat.requestKey='';render();return;}
  if(type==='when'){if(!values.time){notice('Escolha um horário livre para continuar.',true);return;}chat.date=values.date;chat.time=values.time;chat.step='review';chat.requestKey='';notice();render();return;}
  if(type==='login'){perform(async()=>{await api('/api/login','POST',values);await refresh();render();notice('Acesso liberado.');});return;}
  if(type==='report'){perform(async()=>{report=await api('/api/reports?'+new URLSearchParams({from:values.from,to:values.to}));render();});return;}
  perform(async()=>{
    try {
      if(type==='catalog') {
        const kind=form.dataset.kind;const id=form.dataset.id;
        const data={name:values.name,active:form.elements.active.checked};
        if(kind==='services'){data.duration=Number(values.duration);data.monthly=form.elements.monthly.checked;data.priceCents=values.price===''?null:Math.round(Number(values.price)*100);}
        await api('/api/catalog/'+kind+(id?'/'+id:''),id?'PATCH':'POST',data);
      } else if(type==='account') {
        await api('/api/accounts','POST',values);
      } else if(type==='business')await api('/api/business','PUT',{days:new FormData(form).getAll('days').map(Number),open:values.open,close:values.close});
      else if(type==='reschedule')await api('/api/appointments/'+form.dataset.id,'PATCH',{action:'reschedule',version:Number(form.dataset.version),...values});
      else if(type==='cancel')await api('/api/appointments/'+form.dataset.id,'PATCH',{action:'cancel',version:Number(form.dataset.version)});
      if(editor.open)editor.close();await refresh();render();notice(type==='reschedule'?'Pedido remarcado e aguardando confirmação.':'Alteração salva na agenda.');
    } catch(error){if(editor.open){document.getElementById('dialog-error').textContent=error.message;return;}throw error;}
  });
});
window.addEventListener('popstate',()=>{notice();render();});
refresh().then(()=>{render();if(location.pathname==='/relatorios'&&workspace.actor)loadReport().catch(error=>notice(error.message,true));}).catch(error=>{app.innerHTML='<div class="empty-state"><h1>Não foi possível abrir a agenda.</h1><p>Atualize a página para tentar novamente.</p></div>';notice(error.message,true);});
