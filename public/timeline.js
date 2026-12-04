const toMinutes = time => Number(time.slice(0,2))*60 + Number(time.slice(3));
const toTime = minutes => `${String(Math.floor(minutes/60)).padStart(2,'0')}:${String(minutes%60).padStart(2,'0')}`;
const statusNames = {pending:'Pendente',confirmed:'Confirmado',completed:'Concluído',cancelled:'Cancelado'};
export const SCALE = 2.4;

export function timelineLayout(appointments, open, close) {
  const active=appointments.filter(a=>a.status!=='cancelled');
  const start=Math.floor(Math.min(toMinutes(open),...active.map(a=>toMinutes(a.time)))/30)*30;
  const end=Math.ceil(Math.max(toMinutes(close),...active.map(a=>toMinutes(a.endTime)))/30)*30;
  const lanes=new Map();let height=(end-start)*SCALE;
  for(const id of new Set(active.map(a=>a.barberId))) {
    const records=active.filter(a=>a.barberId===id).sort((a,b)=>a.time.localeCompare(b.time));
    const groups=[];
    for(const record of records) {
      const top=(toMinutes(record.time)-start)*SCALE;
      const previous=groups.at(-1);
      if(previous && top<previous.top+previous.height+4) {
        previous.appointments.push(record);
        previous.end=Math.max(previous.end,toMinutes(record.endTime));
        previous.height=Math.max(44,(previous.end-previous.start)*SCALE-4);
      } else groups.push({start:toMinutes(record.time),end:toMinutes(record.endTime),top,height:Math.max(44,(toMinutes(record.endTime)-toMinutes(record.time))*SCALE-4),appointments:[record]});
    }
    for(const group of groups)height=Math.max(height,group.top+group.height+12);
    lanes.set(id,groups);
  }
  return {start,end,height,lanes};
}
function element(tag,className,text) {
  const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;
}
export function createDayTimeline(barbers,appointments,business) {
  const layout=timelineLayout(appointments,business.open,business.close);
  const root=element('section','calendar-root');root.setAttribute('aria-label','Agenda diária em grade de horários');
  const legend=element('div','calendar-legend');
  for(const status of ['pending','confirmed','completed'])legend.append(element('span',`badge ${status}`,statusNames[status]));
  legend.append(element('span','calendar-tip','Toque no atendimento para ver os detalhes e ações.'));root.append(legend);
  const viewport=element('div','calendar-viewport');viewport.setAttribute('role','region');viewport.setAttribute('aria-label','Grade de horários dos profissionais');
  const inner=element('div','calendar-inner');inner.style.setProperty('--calendar-columns',String(barbers.length));inner.style.setProperty('--calendar-height',`${layout.height}px`);inner.style.setProperty('--slot-height',`${30*SCALE}px`);inner.style.minWidth=`${64+barbers.length*180}px`;
  const heads=element('div','calendar-heads');heads.append(element('div','calendar-hour-title','Horário'));
  for(const barber of barbers) {
    const head=element('div','calendar-barber');head.append(element('span','barber-monogram',barber.name.charAt(0)));
    const count=appointments.filter(a=>a.barberId===barber.id&&a.status!=='cancelled').length;
    const title=element('div');title.append(element('h2','',barber.name),element('p','',`${count} ${count===1?'atendimento':'atendimentos'}`));head.append(title);heads.append(head);
  }
  const body=element('div','calendar-body');const ruler=element('div','calendar-ruler');
  const times=[layout.start];for(let n=Math.ceil((layout.start+1)/30)*30;n<layout.end;n+=30)times.push(n);times.push(layout.end);
  for(const n of times) {const tick=element('span','calendar-tick',toTime(n));tick.style.top=`${Math.min(layout.height-18,Math.max(4,(n-layout.start)*SCALE-8))}px`;ruler.append(tick);}
  body.append(ruler);
  for(const barber of barbers) {
    const lane=element('div','calendar-lane');lane.setAttribute('aria-label',`Agenda de ${barber.name}`);
    const groups=layout.lanes.get(barber.id)||[];
    if(!groups.length)lane.append(element('span','calendar-free','Sem pedidos'));
    for(const group of groups) {
      const multiple=group.appointments.length>1;const appointment=group.appointments[0];
      const button=element('button',`calendar-event ${multiple?'grouped':appointment.status}`);button.type='button';button.dataset.action='view-appointments';button.dataset.ids=group.appointments.map(a=>a.id).join(',');button.style.top=`${group.top}px`;button.style.height=`${group.height}px`;
      button.append(element('span','calendar-event-time',`${toTime(group.start)}–${toTime(group.end)}`),element('strong','',multiple?`${group.appointments.length} atendimentos curtos`:appointment.name));
      if(group.height>=60)button.append(element('span','calendar-event-service',multiple?'Abrir detalhes':`${appointment.serviceName} · ${statusNames[appointment.status]}`));
      button.setAttribute('aria-label',multiple?`${barber.name}, ${group.appointments.length} atendimentos entre ${toTime(group.start)} e ${toTime(group.end)}`:`${appointment.name}, ${appointment.serviceName}, ${barber.name}, ${appointment.time} até ${appointment.endTime}, ${statusNames[appointment.status]}`);
      lane.append(button);
    }
    body.append(lane);
  }
  inner.append(heads,body);viewport.append(inner);root.append(viewport);
  if(barbers.length>1)root.append(element('p','field-hint calendar-mobile-hint','No celular, deslize a grade para os lados ou selecione um profissional no filtro.'));
  return root;
}
