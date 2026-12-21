'use strict';
const http=require('node:http');
const {URL}=require('node:url');
const crypto=require('node:crypto');
const PORT=Number(process.env.PORT||3000);
const SCHOOL={lat:31.17354797499728,lng:75.62791114702216};
const BUSES=Array.from({length:8},(_,i)=>`Bus ${i+1}`);
const locations=new Map(),lastUpload=new Map(),placeCache=new Map();
const ORIGIN=process.env.ALLOWED_ORIGIN||'*';
function reply(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization','Vary':'Origin'});res.end(JSON.stringify(data));}
function token(req){const h=req.headers.authorization||'';return h.startsWith('Bearer ')?h.slice(7):'';}
function equal(a,b){if(!a||!b)return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y);}
function driverSecret(bus){const n=bus.match(/^Bus ([1-8])$/)?.[1];return n?process.env[`DRIVER_BUS_${n}_KEY`]:null;}
function valid(p){return p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180&&Number.isFinite(p.speed)&&p.speed>=0&&p.speed<=250;}
function read(req){return new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(Buffer.byteLength(s)>4096){reject(Object.assign(Error('Payload too large'),{status:413}));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(s||'{}'));}catch{reject(Object.assign(Error('Invalid JSON'),{status:400}));}});req.on('error',reject);});}
function distance(a,b){const r=Math.PI/180,d1=(b.lat-a.lat)*r,d2=(b.lng-a.lng)*r,x=Math.sin(d1/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(d2/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,x)));}
async function reverseGeocode(p){const key=process.env.GEOAPIFY_API_KEY;if(!key||distance(p,SCHOOL)<100)return {label:'Near Amardeep School, Samrai',source:'campus proximity'};const old=placeCache.get(p.bus);if(old&&Date.now()-old.at<300000&&distance(old,p)<150)return old.place;try{const u=new URL('https://api.geoapify.com/v1/geocode/reverse');u.search=new URLSearchParams({lat:p.lat,lon:p.lng,apiKey:key,lang:'en',limit:'1'});const r=await fetch(u,{signal:AbortSignal.timeout(7000)});if(!r.ok)return null;const a=(await r.json()).features?.[0]?.properties;if(!a)return null;const locality=a.village||a.hamlet||a.suburb||a.town||a.city||a.county||'';const road=a.street||'';const label=locality?`Near ${locality}`:road?`Near ${road}`:'';if(!label)return null;const place={label,road,source:'Geoapify / OpenStreetMap'};placeCache.set(p.bus,{...p,at:Date.now(),place});return place;}catch{return null;}}
const server=http.createServer(async(req,res)=>{const u=new URL(req.url,'http://localhost');if(req.method==='OPTIONS')return reply(res,204,{});if(req.method==='GET'&&u.pathname==='/api/health')return reply(res,200,{ok:true,campus:'Samrai',fleetSize:8,school:SCHOOL});
if(req.method==='POST'&&u.pathname==='/api/location'){try{const p=await read(req);if(!BUSES.includes(p.bus)||!valid(p))return reply(res,400,{error:'Invalid GPS payload'});if(!equal(token(req),driverSecret(p.bus)))return reply(res,401,{error:'Driver authentication failed'});const now=Date.now();if(now-(lastUpload.get(p.bus)||0)<1500)return reply(res,429,{error:'GPS updates too frequent'});lastUpload.set(p.bus,now);const rec={bus:p.bus,lat:p.lat,lng:p.lng,speed:p.speed,timestamp:new Date(now).toISOString(),place:null};locations.set(p.bus,rec);void reverseGeocode(rec).then(place=>{if(place&&locations.get(p.bus)===rec)rec.place=place;});return reply(res,200,{ok:true});}catch(e){return reply(res,e.status||400,{error:e.message||'Request failed'});}}
if(req.method==='GET'&&u.pathname==='/api/locations'){const bus=u.searchParams.get('bus');let rows;if(bus){if(!BUSES.includes(bus))return reply(res,400,{error:'Unknown bus'});rows=locations.has(bus)?[locations.get(bus)]:[];}else{if(!equal(token(req),process.env.MANAGEMENT_API_KEY))return reply(res,401,{error:'Management authentication required'});rows=[...locations.values()];}return reply(res,200,rows.map(p=>({...p})));}
return reply(res,404,{error:'Not found'});});
server.listen(PORT,()=>console.log(`Samrai GPS API listening on ${PORT}`));
