import test from 'node:test';
import assert from 'node:assert/strict';
import { timelineLayout,SCALE } from '../public/timeline.js';
const record=(id,time,endTime,extra={})=>({id,time,endTime,barberId:'barber-1',status:'pending',...extra});
test('grade posiciona profissionais simultâneos no mesmo horário e escala a duração',()=>{
  const layout=timelineLayout([record('a','14:00','14:30'),record('b','14:00','15:00',{barberId:'barber-2'})],'09:00','18:00');
  const a=layout.lanes.get('barber-1')[0];const b=layout.lanes.get('barber-2')[0];
  assert.equal(a.top,300*SCALE);assert.equal(a.top,b.top);assert.equal(b.height-a.height,30*SCALE);
});
test('atendimentos curtos próximos são agrupados sem sobrepor os controles',()=>{
  const layout=timelineLayout([record('a','14:00','14:05'),record('b','14:05','14:10'),record('c','14:30','15:00')],'09:00','18:00');
  const groups=layout.lanes.get('barber-1');assert.equal(groups.length,2);assert.equal(groups[0].appointments.length,2);
  assert(groups[1].top>=groups[0].top+groups[0].height+4);assert(groups.every(g=>g.height>=44));
});
test('cancelados não ocupam a grade, e histórico fora do expediente continua visível',()=>{
  const layout=timelineLayout([record('a','08:00','08:30',{status:'completed'}),record('b','14:00','14:30',{status:'cancelled'})],'09:00','18:00');
  assert.equal(layout.start,480);assert.equal(layout.lanes.get('barber-1').length,1);assert.equal(layout.lanes.get('barber-1')[0].appointments[0].id,'a');
});
