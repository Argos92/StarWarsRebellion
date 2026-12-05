import express from 'express';
import type { Store } from './store.ts';
import { Problem, text, need } from './game.ts';
export function createApp(store:Store,origin:string,secure:boolean){
 const app=express();app.disable('x-powered-by');app.use(express.json({limit:'100kb'}));
 app.use('/api',(req,res,next)=>{res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});if(req.method==='POST'&&req.headers.origin!==origin)return res.status(403).json({code:'ORIGIN_REJECTED'});next();});
 app.get('/api/health',(_req,res)=>res.json({ok:true}));
 const attempts=new Map<string,{count:number;until:number}>();
 app.use('/api/session',(req,res,next)=>{if(req.method!=='POST')return next();const ip=req.ip??'unknown',now=Date.now();if(attempts.size>10000)for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);let a=attempts.get(ip);if(!a||a.until<now){a={count:0,until:now+60000};attempts.set(ip,a);}if(++a.count>30)return res.status(429).json({code:'RATE_LIMITED'});next();});
 app.post('/api/session/inspect',(req,res)=>res.json({seat:store.invitation(text(req.body.token,100))}));
 app.post('/api/session/redeem',(req,res)=>{const result=store.redeem(text(req.body.token,100));res.cookie('rebellion_session',result.session,{httpOnly:true,secure,sameSite:'strict',maxAge:30*86400000,path:'/'});res.json({seat:result.seat});});
 const token=(req:express.Request)=>{const raw=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('rebellion_session='));return raw?.slice('rebellion_session='.length)??'';};
 app.post('/api/session/logout',(req,res)=>{store.logout(token(req));res.clearCookie('rebellion_session',{path:'/',secure,httpOnly:true,sameSite:'strict'});res.json({ok:true});});
 app.use('/api/game',(req,res,next)=>{try{res.locals.seat=store.auth(token(req));next();}catch(e){next(e);}});
 app.get('/api/game',(_req,res)=>res.json(store.snapshot(res.locals.seat)));
 app.get('/api/game/events',(req,res)=>{const after=Number(req.query.after??0);need(Number.isSafeInteger(after)&&after>=0,'INVALID_CURSOR');const events=store.game().events.filter(x=>x.id>after).slice(0,50);res.json({events,nextCursor:events.at(-1)?.id??after});});
 app.get('/api/game/export',(_req,res)=>{res.attachment('rebellion-public.json');res.json(store.export());});
 app.post('/api/game/commands',(req,res)=>res.json(store.command(res.locals.seat,req.body)));
 app.get('/api/game/commands/:id',(req,res)=>res.json(store.receipt(res.locals.seat,req.params.id)));
 app.use((err:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{if(err instanceof Problem)return res.status(err.status).json({code:err.code});if(err.type==='entity.parse.failed')return res.status(400).json({code:'INVALID_JSON'});if(err.type==='entity.too.large')return res.status(413).json({code:'PAYLOAD_TOO_LARGE'});console.error('Request failed:',err.name);res.status(500).json({code:'INTERNAL_ERROR'});});
 return app;
}
