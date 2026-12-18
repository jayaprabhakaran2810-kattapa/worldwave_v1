// Same-origin, read-only Radio Browser directory proxy for Vercel.
const mirrors = ['https://de1.api.radio-browser.info','https://nl1.api.radio-browser.info','https://at1.api.radio-browser.info'];
const allowed = new Set(['limit','offset','order','reverse','hidebroken','has_geo_info','country','countryExact','countrycode','language','tag','name','is_https']);
const validRoutes = new Set(['stations/search','countries','languages']);
export default async function handler(req, res) {
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  if(req.method !== 'GET') return res.status(405).json({error:'GET only'});
  const input = new URL(req.url,'https://worldwave.invalid').searchParams.get('path') || '';
  const i = input.indexOf('?'), route = i < 0 ? input : input.slice(0,i);
  if (!validRoutes.has(route)) return res.status(400).json({error:'Unsupported directory route'});
  const original = new URLSearchParams(i < 0 ? '' : input.slice(i+1));
  const params = new URLSearchParams();
  for (const [key,value] of original) {
    if (!allowed.has(key) || value.length > 200) return res.status(400).json({error:'Invalid directory parameter'});
    params.set(key,value);
  }
  if (route === 'stations/search') {
    const limit = Number(params.get('limit') || 300), offset = Number(params.get('offset') || 0);
    if (!Number.isInteger(limit) || limit < 1 || limit > 600 || !Number.isInteger(offset) || offset < 0 || offset > 100000) return res.status(400).json({error:'Invalid page'});
    params.set('limit',String(limit));
    params.set('offset',String(offset));
  }
  params.sort();
  // A short staggered race avoids 18-second serial waits on an unavailable mirror.
  const controllers = mirrors.map(()=>new AbortController());
  const timers = [];
  try {
    const data = await Promise.any(mirrors.map((host,index)=>new Promise((resolve,reject)=>{
      const c = controllers[index];
      const onAbort = ()=>reject(new Error('Cancelled'));
      c.signal.addEventListener('abort',onAbort,{once:true});
      timers.push(setTimeout(async()=>{
        if(c.signal.aborted) return;
        const timeout = setTimeout(()=>c.abort(),4500);
        try {
          const response = await fetch(`${host}/json/${route}?${params}`,{signal:c.signal,headers:{'User-Agent':'Worldwave/2.0 (radio directory)','Accept':'application/json'}});
          if(!response.ok) throw new Error(`Upstream ${response.status}`);
          const result = await response.json();
          if(!Array.isArray(result)) throw new Error('Invalid upstream response');
          resolve(result);
        } catch(error) {reject(error);} finally {clearTimeout(timeout);}
      },index*650));
    })));
    res.setHeader('Cache-Control','public, max-age=60, s-maxage=600, stale-while-revalidate=3600');
    return res.status(200).json(data);
  } catch(error) {
    return res.status(503).json({error:'Radio directory temporarily unavailable'});
  } finally {
    timers.forEach(clearTimeout); controllers.forEach(c=>c.abort());
  }
}
