import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../application.js';
import { DemoStore } from '../lib/store.js';
const now=()=>new Date('2026-12-04T15:00:00Z');
async function withServer(options,run) {
  const server=createApp({now,...options});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {await run(`http://127.0.0.1:${server.address().port}`);}finally{await new Promise(resolve=>server.close(resolve));}
}
test('API conecta pedido, confirmação, remarcação, filtros e cancelamento na mesma agenda',async()=>{
  await withServer({},async base=>{
    const first=await fetch(base+'/api/workspace');const cookie=first.headers.get('set-cookie').split(';')[0];
    assert.deepEqual((await first.json()).barbers.map(b=>b.name),['Miguel','Eduardo']);
    const call=(path,method='GET',data)=>fetch(base+path,{method,headers:{Cookie:cookie,'Content-Type':'application/json','X-Aparus-Request':'1'},body:data?JSON.stringify(data):undefined});
    const payload={requestKey:randomUUID(),name:'João Exemplo',serviceId:'cut',barberId:'barber-1',date:'2026-12-05',time:'14:00'};
    const create=await call('/api/appointments','POST',payload);assert.equal(create.status,201);const a=await create.json();assert.equal(a.status,'pending');
    const duplicate=await call('/api/appointments','POST',payload);assert.equal((await duplicate.json()).id,a.id);
    const conflict=await call('/api/appointments','POST',{...payload,requestKey:randomUUID()});assert.equal(conflict.status,409);
    let result=await call('/api/appointments/'+a.id,'PATCH',{action:'confirm',version:1});assert.equal((await result.json()).status,'confirmed');
    result=await call('/api/appointments/'+a.id,'PATCH',{action:'reschedule',version:2,date:a.date,time:'15:00',barberId:'barber-2'});const moved=await result.json();assert.equal(moved.barberName,'Eduardo');assert.equal(moved.status,'pending');
    result=await call('/api/appointments/'+a.id,'PATCH',{action:'cancel',version:3});assert.equal((await result.json()).status,'cancelled');
    const other=await fetch(base+'/api/workspace');assert.equal((await other.json()).appointments.length,0);
    for(const path of ['/equipe','/configuracoes'])assert.equal((await fetch(base+path)).status,200);
    const blocked=await fetch(base+'/api/appointments',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json','X-Aparus-Request':'1',Origin:'https://outside.invalid'},body:JSON.stringify(payload)});assert.equal(blocked.status,403);
    const malformed=await fetch(base+'/api/appointments',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json','X-Aparus-Request':'1'},body:'['});assert.equal(malformed.status,400);
  });
});
test('painel de produção exige acesso em todas as rotas de dados e recusa reset',async()=>{
  const config={mode:'production',adminUser:'equipe',adminPassword:'only-a-test-password-123'};
  await withServer({config,store:new DemoStore()},async base=>{
    for(const path of ['/','/equipe','/api/workspace'])assert.equal((await fetch(base+path)).status,401);
    const auth='Basic '+Buffer.from(`${config.adminUser}:${config.adminPassword}`).toString('base64');
    assert.equal((await fetch(base+'/api/workspace',{headers:{Authorization:auth}})).status,200);
    assert.equal((await fetch(base+'/api/demo/reset',{method:'POST',headers:{Authorization:auth,'Content-Type':'application/json','X-Aparus-Request':'1'},body:'{}'})).status,403);
    assert.equal((await fetch(base+'/health')).status,200);
  });
});
