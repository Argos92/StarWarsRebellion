import test from 'node:test';
import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import {Store} from '../server/store.ts';
import {createApp} from '../server/app.ts';
import {randomUUID} from 'node:crypto';
test('HTTP sessions, Origin, cache controls, identity and safe errors',async()=>{const s=new Store(':memory:'),app=createApp(s,'https://game.example',true),server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;const post=(path:string,data:any,cookie='',origin='https://game.example')=>fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie},body:JSON.stringify(data)});try{
 assert.equal((await fetch(url+'/api/game')).status,401);
 const token=s.invite('rebels');assert.equal((await post('/api/session/redeem',{token},'','https://evil.example')).status,403);
 assert.equal((await post('/api/session/inspect',{token})).status,200);
 const response=await post('/api/session/redeem',{token});const cookie=response.headers.get('set-cookie')!;assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/SameSite=Strict/);assert.equal(response.headers.get('cache-control'),'no-store');
 const empireToken=s.invite('empire'),empireRes=await post('/api/session/redeem',{token:empireToken});const empire=empireRes.headers.get('set-cookie')!;
 const snapshot=await fetch(url+'/api/game',{headers:{Cookie:cookie}});assert.equal(snapshot.headers.get('cache-control'),'no-store');const state=await snapshot.json();assert.equal(state.seat,'rebels');
 const c={commandId:randomUUID(),expectedRevision:state.revision,type:'privateNote',payload:{version:0,text:'NEVER_LEAK_THIS'},seat:'empire'};
 assert.equal((await post('/api/game/commands',c,cookie)).status,200);
 const opponent=await (await fetch(url+'/api/game',{headers:{Cookie:empire}})).text();assert.ok(!opponent.includes('NEVER_LEAK_THIS'));
 for(const path of ['/api/game/events','/api/game/export']){const r=await fetch(url+path,{headers:{Cookie:empire}});assert.equal(r.status,200);assert.ok(!(await r.text()).includes('NEVER_LEAK_THIS'));}
 assert.equal((await fetch(url+`/api/game/commands/${c.commandId}`,{headers:{Cookie:empire}})).status,404);
 assert.equal((await post('/api/session/logout',{},cookie)).status,200);assert.equal((await fetch(url+'/api/game',{headers:{Cookie:cookie}})).status,401);
 }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));s.db.close();}});
