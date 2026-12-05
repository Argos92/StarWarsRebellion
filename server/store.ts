import { DatabaseSync, backup } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { initial, apply, event, view, Problem, need, text } from './game.ts';
import { type Game, type Seat, type Command } from './types.ts';
const hash=(x:string)=>createHash('sha256').update(x).digest('hex');
export class Store {
 db:DatabaseSync;
 constructor(public path:string){if(path!==':memory:')mkdirSync(dirname(path),{recursive:true,mode:0o700});this.db=new DatabaseSync(path);this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS game (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS invitations (hash TEXT PRIMARY KEY, seat TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, seat TEXT NOT NULL, expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, seat TEXT NOT NULL, body TEXT NOT NULL, response TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS notes (seat TEXT PRIMARY KEY, version INTEGER NOT NULL, text TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS archives (id TEXT PRIMARY KEY, state TEXT NOT NULL, at TEXT NOT NULL);
 PRAGMA user_version=1;`);if(!this.db.prepare('SELECT id FROM game').get())this.save(initial());}
 transaction<T>(fn:()=>T):T {this.db.exec('BEGIN IMMEDIATE');try{const v=fn();this.db.exec('COMMIT');return v;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 game():Game{return JSON.parse((this.db.prepare('SELECT state FROM game WHERE id=1').get() as any).state);}
 save(g:Game){this.db.prepare('INSERT INTO game(id,state) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state').run(JSON.stringify(g));}
 invite(s:Seat){return this.transaction(()=>{this.db.prepare('DELETE FROM invitations WHERE seat=?').run(s);this.db.prepare('DELETE FROM sessions WHERE seat=?').run(s);const token=randomBytes(32).toString('base64url');this.db.prepare('INSERT INTO invitations(hash,seat) VALUES(?,?)').run(hash(token),s);return token;});}
 invitation(token:string){const r=this.db.prepare('SELECT seat FROM invitations WHERE hash=? AND used=0').get(hash(token)) as any;need(r,'INVITE_INVALID');return r.seat as Seat;}
 redeem(token:string){return this.transaction(()=>{const s=this.invitation(token);const g=this.game();this.db.prepare('UPDATE invitations SET used=1 WHERE hash=?').run(hash(token));const session=randomBytes(32).toString('base64url');this.db.prepare('INSERT INTO sessions(hash,seat,expires) VALUES(?,?,?)').run(hash(session),s,Date.now()+30*86400000);if(!g.joined.includes(s)){g.joined.push(s);if(g.joined.length===2)g.status='setup';event(g,s,'joined','Участник занял место');g.revision++;this.save(g);}return {session,seat:s};});}
 auth(token:string){const r=this.db.prepare('SELECT seat FROM sessions WHERE hash=? AND expires>?').get(hash(token),Date.now()) as any;if(!r)throw new Problem('UNAUTHORIZED',401);return r.seat as Seat;}
 logout(token:string){this.db.prepare('DELETE FROM sessions WHERE hash=?').run(hash(token));}
 snapshot(s:Seat){const n=this.db.prepare('SELECT version,text FROM notes WHERE seat=?').get(s)??{version:0,text:''};return {...view(this.game(),s),privateNote:n};}
 receipt(s:Seat,id:string){const r=this.db.prepare('SELECT response FROM receipts WHERE id=? AND seat=?').get(id,s) as any;if(!r)throw new Problem('NOT_FOUND',404);return JSON.parse(r.response);}
 command(s:Seat,c:Command){need(c&&typeof c.commandId==='string'&&/^[a-zA-Z0-9_-]{8,100}$/.test(c.commandId),'INVALID_COMMAND_ID');need(Number.isInteger(c.expectedRevision)&&c.payload&&typeof c.type==='string','INVALID_COMMAND');const body=JSON.stringify(c);return this.transaction(()=>{const prior=this.db.prepare('SELECT * FROM receipts WHERE id=?').get(c.commandId) as any;if(prior){if(prior.seat!==s||prior.body!==body)throw new Problem('COMMAND_ID_REUSED',409);return JSON.parse(prior.response);}
 const g=this.game();if(c.type==='privateNote'){need(g.status!=='finished','GAME_FINISHED');const n=this.db.prepare('SELECT version FROM notes WHERE seat=?').get(s) as any;const version=n?.version??0;if(c.payload.version!==version)throw new Problem('NOTE_VERSION_CONFLICT',409);need(typeof c.payload.text==='string'&&c.payload.text.length<=20000,'INVALID_TEXT');this.db.prepare('INSERT INTO notes VALUES(?,?,?) ON CONFLICT(seat) DO UPDATE SET version=excluded.version,text=excluded.text').run(s,version+1,c.payload.text);}else {if(g.revision!==c.expectedRevision)throw new Problem('REVISION_CONFLICT',409);apply(g,s,c);this.save(g);}
 const response={commandId:c.commandId,revision:g.revision,accepted:true};this.db.prepare('INSERT INTO receipts VALUES(?,?,?,?)').run(c.commandId,s,body,JSON.stringify(response));return response;});}
 export(){const g=this.game();return {id:g.id,revision:g.revision,status:g.status,settings:g.settings,events:g.events,markers:g.markers,rulings:g.rulings,effects:g.effects,movements:g.movements.map(m=>({...m,sources:m.sources.filter(x=>!x.secret)}))};}
 async backup(path:string){await backup(this.db,path);}
 archive(){return this.transaction(()=>{const g=this.game();need(g.status==='finished','FINISH_GAME_FIRST');this.db.prepare('INSERT INTO archives VALUES(?,?,?)').run(g.id,JSON.stringify(g),new Date().toISOString());this.db.exec('DELETE FROM invitations;DELETE FROM sessions;DELETE FROM receipts;DELETE FROM notes;');this.save(initial());return g.id;});}
}
