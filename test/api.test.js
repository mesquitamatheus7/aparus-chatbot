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
test('cliente agenda sem login; administrador e barbeiro têm acessos separados',async()=>{
  const config={mode:'production',adminUser:'equipe',adminPassword:'only-a-test-password-123'};
  await withServer({config,store:new DemoStore()},async base=>{
    const post=(path,data,cookie='')=>fetch(base+path,{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json','X-Aparus-Request':'1'},body:JSON.stringify(data)});
    assert.equal((await fetch(base+'/')).status,200);
    assert.equal((await fetch(base+'/equipe')).status,200);
    let publicData=await (await fetch(base+'/api/workspace')).json();
    assert.equal(publicData.actor,null);
    assert.deepEqual(publicData.appointments,[]);
    assert.equal(await post('/api/accounts',{username:'miguel',barberId:'barber-1',password:'barber-password-123'}).then(r=>r.status),401);
    const login=await post('/api/login',{username:'equipe',password:config.adminPassword});
    assert.equal(login.status,200);
    const adminCookie=login.headers.get('set-cookie').split(';')[0];
    assert.equal((await post('/api/accounts',{username:'miguel',barberId:'barber-1',password:'barber-password-123'},adminCookie)).status,201);
    const requestKey=randomUUID();
    const customer=await post('/api/appointments',{requestKey,name:'Cliente',serviceId:'cut',barberId:'barber-1',date:'2026-12-05',time:'14:00'});
    assert.equal(customer.status,201);
    const appointment=await customer.json();
    publicData=await (await fetch(base+'/api/workspace')).json();
    assert.equal(publicData.appointments.length,0);
    assert.equal(publicData.accounts,undefined);
    assert.equal(publicData.sessions,undefined);
    assert.equal((await fetch(base+'/api/requests?'+new URLSearchParams({id:appointment.id,key:requestKey}))).status,200);
    assert.equal((await fetch(base+'/api/requests?'+new URLSearchParams({id:appointment.id,key:randomUUID()}))).status,404);
    assert.equal((await (await fetch(base+'/api/workspace',{headers:{Cookie:adminCookie}})).json()).appointments.length,1);
    const barberLogin=await post('/api/login',{username:'miguel',password:'barber-password-123'});
    assert.equal(barberLogin.status,200);
    const barberCookie=barberLogin.headers.get('set-cookie').split(';')[0];
    assert.equal((await (await fetch(base+'/api/workspace',{headers:{Cookie:barberCookie}})).json()).appointments.length,1);
    assert.equal((await post('/api/accounts',{username:'eduardo',barberId:'barber-2',password:'barber-password-123'},barberCookie)).status,403);
    const report=await fetch(base+'/api/reports?from=2026-12-01&to=2026-12-31',{headers:{Cookie:barberCookie}});
    assert.equal((await report.json()).summary.total,1);
    assert.equal((await post('/api/demo/reset',{},adminCookie)).status,403);
    assert.equal((await fetch(base+'/health')).status,200);
  });
});
