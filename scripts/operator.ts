import { Store } from '../server/store.ts';
import { seat } from '../server/game.ts';
import { mkdirSync, readdirSync, unlinkSync, existsSync, copyFileSync, chmodSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
const path=process.env.DB_PATH??'data/rebellion.sqlite';const op=process.argv[2];
if(op==='restore'){
 const source=process.argv[3];if(!source||!existsSync(source))throw new Error('Usage: npm run restore -- /path/backup.sqlite (stop server first)');
 if(existsSync(path))throw new Error('Move existing database, -wal and -shm files aside first. Restore never overwrites a database.');
 mkdirSync(dirname(path),{recursive:true,mode:0o700});copyFileSync(source,path);chmodSync(path,0o600);console.log('Restored. Start server and verify game revision.');
}else {
 const store=new Store(path);
 if(op==='invite'){const s=seat(process.argv[3]);const token=store.invite(s);const origin=process.env.APP_ORIGIN??'http://localhost:3000';console.log(`${origin}/#invite=${token}`);console.log('This link is secret. Old sessions and invitations for this seat have been revoked.');}
 else if(op==='backup'){const dir=process.env.BACKUP_DIR??'data/backups';mkdirSync(dir,{recursive:true,mode:0o700});const dest=resolve(dir,`rebellion-${new Date().toISOString().replaceAll(':','-')}.sqlite`);await store.backup(dest);chmodSync(dest,0o600);const files=readdirSync(dir).filter(x=>/^rebellion-.*\.sqlite$/.test(x)).sort().reverse();for(const f of files.slice(7))unlinkSync(resolve(dir,f));console.log(dest);}
 else if(op==='archive')console.log(`Archived ${store.archive()}. Generate new invitations.`);
 else throw new Error('Use invite empire|rebels, backup, restore <file>, archive');
 store.db.close();
}
