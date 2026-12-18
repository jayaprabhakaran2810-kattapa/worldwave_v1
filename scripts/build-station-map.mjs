// Run from the repository root: node scripts/build-station-map.mjs
// Creates real, recently directory-checked station data; no audio is downloaded.
import { mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
const hosts=['https://de1.api.radio-browser.info','https://nl1.api.radio-browser.info','https://at1.api.radio-browser.info'];
const PAGE=1500, MAX=100000, CHUNK=250;
let preferred=0;
async function getPage(offset){
  const params=new URLSearchParams({hidebroken:'true',has_geo_info:'true',order:'name',limit:String(PAGE),offset:String(offset)});
  let last;
  for(let i=0;i<hosts.length;i++){
    const n=(preferred+i)%hosts.length;
    try{
      const response=await fetch(`${hosts[n]}/json/stations/search?${params}`,{signal:AbortSignal.timeout(25000),headers:{'User-Agent':'Worldwave/2.0 (station map snapshot)','Accept':'application/json'}});
      if(!response.ok) throw new Error(`HTTP ${response.status}`);
      const data=await response.json(); if(!Array.isArray(data))throw new Error('Invalid directory response');
      preferred=n;return data;
    }catch(error){last=error;}
  }
  throw last;
}
function compact(s){
  if(!s?.stationuuid||Number(s.lastcheckok)!==1||s.geo_lat==null||s.geo_long==null||!/^https?:\/\//i.test(s.url_resolved||s.url||''))return null;
  const lat=Number(s.geo_lat),lon=Number(s.geo_long);
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;
  return {stationuuid:s.stationuuid,name:s.name||'Radio station',country:s.country||'',language:s.language||'',codec:s.codec||'',bitrate:s.bitrate||0,lastcheckok:1,url_resolved:s.url_resolved||s.url,hls:s.hls||0,clickcount:s.clickcount||0,votes:s.votes||0,geo_lat:Math.round(lat*100000)/100000,geo_long:Math.round(lon*100000)/100000};
}
const rank=(a,b)=>b.clickcount-a.clickcount||b.votes-a.votes||a.stationuuid.localeCompare(b.stationuuid);
const tileId=(s)=>`${Math.max(0,Math.min(17,Math.floor((s.geo_lat+90)/10)))}-${Math.max(0,Math.min(35,Math.floor((s.geo_long+180)/10)))}`;
const all=new Map();
let offset=0;
while(offset<MAX){
  const page=await getPage(offset);
  for(const item of page){const s=compact(item);if(s)all.set(s.stationuuid,s);}
  offset+=page.length;
  console.log(`Read ${offset} directory rows; ${all.size} mapped stations`);
  if(page.length<PAGE)break;
}
if(all.size<100)throw new Error('Snapshot unexpectedly small; keeping previous files unchanged.');
const tiles=new Map();
for(const s of all.values()){const id=tileId(s);if(!tiles.has(id))tiles.set(id,[]);tiles.get(id).push(s);}
for(const list of tiles.values())list.sort(rank);
// Round-robin across geographic cells prevents a popular country monopolizing the overview.
const groups=[...tiles.values()].sort((a,b)=>rank(a[0],b[0]));
const seed=[];
for(let round=0;round<8&&seed.length<850;round++)for(const list of groups){if(list[round]&&seed.length<850)seed.push(list[round]);}
const generatedAt=new Date().toISOString(),version='v'+Date.now(),root='station-map',target=join(root,version);
await mkdir(target,{recursive:true});
try{
  const manifest=[];
  for(const [id,list] of tiles){
    const chunks=Math.ceil(list.length/CHUNK);
    for(let part=0;part<chunks;part++)await writeFile(join(target,`${id}-${part}.json`),JSON.stringify(list.slice(part*CHUNK,(part+1)*CHUNK)));
    manifest.push({id,count:list.length,chunks});
  }
  await writeFile(join(root,'overview.tmp'),JSON.stringify({version,generatedAt,total:all.size,tiles:manifest,stations:seed}));
  await rename(join(root,'overview.tmp'),join(root,'overview.json'));
  console.log(`Ready: ${seed.length} overview stations, ${all.size} total, ${manifest.length} geographic cells.`);
  console.log('Commit station-map/ with the updated source files. Keep older version folders until old deployments no longer need them.');
}catch(error){await rm(target,{recursive:true,force:true});throw error;}
