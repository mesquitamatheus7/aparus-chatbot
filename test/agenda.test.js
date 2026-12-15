import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { emptyWorkspace, createAppointment, updateAppointment, availability, saveCatalog, saveBusiness, instant, publicWorkspace } from '../lib/agenda.js';
import { DemoStore, readConfig } from '../lib/store.js';
const now = new Date('2026-12-04T15:00:00Z');
const request = (extra={}) => ({requestKey:randomUUID(),name:'Cliente Exemplo',phone:'',serviceId:'cut',barberId:'barber-1',date:'2026-12-05',time:'14:00',...extra});

test('Miguel e Eduardo atendem de segunda a sábado; pedido começa pendente',()=>{
  const w=emptyWorkspace(); const a=createAppointment(w,request(),now);
  assert.deepEqual(w.barbers.map(b=>b.name),['Miguel','Eduardo']);
  assert.deepEqual(w.business.days,[1,2,3,4,5,6]);
  assert.equal(a.status,'pending');assert.equal(a.endTime,'14:30');assert.equal(a.priceCents,null);
});
test('reserva pendente bloqueia toda a duração, sem bloquear outro barbeiro ou intervalo adjacente',()=>{
  const w=emptyWorkspace();createAppointment(w,request(),now);
  assert.throws(()=>createAppointment(w,request({time:'14:00'}),now),/intervalo/);
  assert.throws(()=>createAppointment(w,request({time:'14:00',serviceId:'combo'}),now),/intervalo/);
  assert.doesNotThrow(()=>createAppointment(w,request({time:'15:00'}),now));
  assert.doesNotThrow(()=>createAppointment(w,request({barberId:'barber-2'}),now));
});
test('nenhum pedido cabe no domingo nem termina depois do fechamento',()=>{
  const w=emptyWorkspace();
  assert.throws(()=>createAppointment(w,request({date:'2026-12-06'}),now),/funcionamento/);
  assert.throws(()=>createAppointment(w,request({time:'18:00',serviceId:'combo'}),now),/funcionamento/);
  assert.doesNotThrow(()=>createAppointment(w,request({time:'17:00'}),now));
});
test('datas inválidas, passadas e além do horizonte são rejeitadas no servidor',()=>{
  for(const data of [{date:'2027-02-30'},{date:'2026-12-03'},{date:'2026-12-04',time:'11:00'},{date:'2030-01-01'},{time:'25:00'}])assert.throws(()=>createAppointment(emptyWorkspace(),request(data),now));
});
test('reenvio de pedido é idempotente e dados diferentes com a mesma chave não sobrescrevem',()=>{
  const w=emptyWorkspace();const data=request();const first=createAppointment(w,data,now);
  assert.equal(createAppointment(w,data,now).id,first.id);assert.equal(w.appointments.length,1);
  assert.throws(()=>createAppointment(w,{...data,name:'Outro nome'},now),/identificador/);
});
test('confirmação é manual, cancelamento libera horário e pedido encerrado não reabre',()=>{
  const w=emptyWorkspace();const a=createAppointment(w,request(),now);
  updateAppointment(w,a.id,{action:'confirm',version:1},now);assert.equal(a.status,'confirmed');
  updateAppointment(w,a.id,{action:'cancel',version:2},now);assert.equal(a.status,'cancelled');
  assert.doesNotThrow(()=>createAppointment(w,request(),now));
  assert.throws(()=>updateAppointment(w,a.id,{action:'confirm',version:3},now),/encerrado/);
});
test('remarcação preserva duração e exige nova confirmação; edição antiga não sobrescreve',()=>{
  const w=emptyWorkspace();const a=createAppointment(w,request({serviceId:'combo'}),now);
  updateAppointment(w,a.id,{action:'confirm',version:1},now);
  updateAppointment(w,a.id,{action:'reschedule',version:2,date:a.date,time:'15:00',barberId:'barber-2'},now);
  assert.equal(a.status,'pending');assert.equal(a.barberName,'Eduardo');assert.equal(a.endTime,'15:50');
  assert.throws(()=>updateAppointment(w,a.id,{action:'cancel',version:2},now),/mudou/);
});
test('remarcação conflitante não destrói o pedido original',async()=>{
  const store=new DemoStore();const a=await store.transact('one',w=>createAppointment(w,request(),now));
  await store.transact('one',w=>createAppointment(w,request({time:'15:00'}),now));
  await assert.rejects(store.transact('one',w=>updateAppointment(w,a.id,{action:'reschedule',version:1,date:a.date,time:'15:00'},now)),/intervalo/);
  assert.equal((await store.read('one')).appointments.find(x=>x.id===a.id).time,'14:00');
});
test('qualquer disponível distribui pedidos simultâneos sem dupla reserva',async()=>{
  const store=new DemoStore();
  const results=await Promise.allSettled([1,2,3].map(()=>store.transact('one',w=>createAppointment(w,request({barberId:'any'}),now))));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,2);
  assert.equal(new Set((await store.read('one')).appointments.map(a=>a.barberId)).size,2);
});
test('consulta de disponibilidade considera duração e pedidos pendentes',()=>{
  const w=emptyWorkspace();createAppointment(w,request(),now);
  const slots=availability(w,{date:'2026-12-05',serviceId:'combo',barberId:'barber-1'},now).map(s=>s.time);
  assert(!slots.includes('14:00'));assert(!slots.includes('14:30'));assert(slots.includes('15:00'));assert(!slots.includes('18:00'));
  assert.equal(availability(w,{date:'2026-12-06',serviceId:'cut',barberId:'any'},now).length,0);
});
test('mudanças no catálogo não alteram o histórico e desativação impede novos pedidos',()=>{
  const w=emptyWorkspace();const a=createAppointment(w,request(),now);
  saveCatalog(w,'services','cut',{name:'Corte atualizado',duration:60,priceCents:5000,active:false});
  assert.equal(a.duration,30);assert.equal(a.priceCents,null);assert.equal(a.serviceName,'Corte');
  assert.throws(()=>createAppointment(w,request({time:'15:00'}),now),/ativo/);
  assert.throws(()=>saveCatalog(w,'services',null,{name:'Teste',duration:0,priceCents:null}),/duração/);
});
test('funcionamento novo não deixa pedidos ativos fora de horário',()=>{
  const w=emptyWorkspace();createAppointment(w,request(),now);
  assert.throws(()=>saveBusiness(w,{days:[1,2,3,4,5],open:'09:00',close:'18:00',step:15}),/pedidos ativos/);
  assert.doesNotThrow(()=>saveBusiness(w,{days:[1,2,3,4,5,6],open:'08:00',close:'18:00',step:15}));
});
test('atendimento só pode ser concluído após confirmação e término',()=>{
  const w=emptyWorkspace();const a=createAppointment(w,request(),now);
  assert.throws(()=>updateAppointment(w,a.id,{action:'complete',version:1},now),/Confirme/);
  updateAppointment(w,a.id,{action:'confirm',version:1},now);
  assert.throws(()=>updateAppointment(w,a.id,{action:'complete',version:2},now),/término/);
  updateAppointment(w,a.id,{action:'complete',version:2},new Date('2026-12-05T18:00:00Z'));
  assert.equal(a.status,'completed');
});
test('demonstrações são isoladas por navegador e a resposta omite chaves internas',async()=>{
  const store=new DemoStore();await store.transact('one',w=>createAppointment(w,request(),now));
  assert.equal((await store.read('two')).appointments.length,0);
  const a=publicWorkspace(await store.read('one')).appointments[0];
  assert(!('fingerprint' in a));assert(!('requestKey' in a));assert.equal(a.version,1);
});
test('modo de produção falha sem banco e credencial; nunca assume modo aberto',()=>{
  assert.throws(()=>readConfig({APP_MODE:'production'}),/ADMIN/);
  assert.throws(()=>readConfig({APP_MODE:'production',ADMIN_USER:'equipe',ADMIN_PASSWORD:'a-long-password-for-test'}),/DB_HOST/);
  assert.equal(instant('2026-12-05','14:00'),Date.parse('2026-12-05T17:00:00Z'));
});

test('oferece apenas horas cheias, mesmo com configuração antiga',()=>{
  const w=emptyWorkspace();
  w.business={...w.business,open:'07:20',close:'10:00',step:15};
  const slots=availability(w,request({serviceId:'beard'}),now);
  assert.deepEqual(slots.map(s=>s.time),['08:00','09:00']);
  assert.equal(slots[0].endTime,'08:20');
  assert.equal(publicWorkspace(w).business.step,60);
});
test('funcionamento padrão oferece 09:00 até 17:00 de hora em hora',()=>{
  const w=emptyWorkspace();
  const slots=availability(w,request(),now).map(s=>s.time);
  assert.deepEqual(slots,['09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00']);
});
test('pedidos e remarcações fora da hora cheia são recusados',()=>{
  const w=emptyWorkspace();
  for(const time of ['09:15','09:30','10:45','11:01'])assert.throws(()=>createAppointment(w,request({time}),now),/hora cheia/);
  const a=createAppointment(w,request(),now);
  assert.throws(()=>updateAppointment(w,a.id,{action:'reschedule',version:1,date:a.date,time:'15:30'},now),/hora cheia/);
  assert.equal(a.time,'14:00');
});

test('plano mensal limita consultas, pedidos e remarcações sem restringir avulsos',()=>{
  const w=emptyWorkspace();
  const plan=saveCatalog(w,'services',null,{name:'Plano mensal',monthly:true,duration:30,priceCents:9999});
  const data=date=>request({date,serviceId:plan.id});
  for(const day of ['07','08','09'])assert(availability(w,data('2026-12-'+day),now).length);
  for(const day of ['10','11','12','13']){
    const blocked=data('2026-12-'+day);
    assert.deepEqual(availability(w,blocked,now),[]);
    assert.throws(()=>createAppointment(w,blocked,now),/plano mensal/);
  }
  const a=createAppointment(w,data('2026-12-07'),now);
  assert.equal(a.priceCents,9999);assert.equal(a.status,'pending');
  assert.throws(()=>updateAppointment(w,a.id,{action:'reschedule',version:1,date:'2026-12-10',time:'10:00'},now),/plano mensal/);
  assert.equal(a.date,'2026-12-07');
  assert.doesNotThrow(()=>createAppointment(w,request({date:'2026-12-10'}),now));
});
