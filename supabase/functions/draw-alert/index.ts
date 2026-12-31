import postgres from 'npm:postgres@3.4.5';
import { SignJWT, importJWK } from 'npm:jose@5.9.6';

const db=postgres(Deno.env.get('SUPABASE_DB_URL')!,{prepare:false,max:1,idle_timeout:5});
const headers={'Access-Control-Allow-Origin':'*','Content-Type':'application/json'};
async function keys() {
    const [row]=await db`select signing_key from draws_private.settings`;
    if (row.signing_key) return row.signing_key;
    const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
    const jwk=await crypto.subtle.exportKey('jwk',pair.privateKey);
    const [saved]=await db`update draws_private.settings set signing_key=coalesce(signing_key,${db.json(jwk as any)}) returning signing_key`;
    return saved.signing_key;
}
function rawKey(key:any) {
    const decode=(s:string)=>atob(s.replaceAll('-','+').replaceAll('_','/'));
    return btoa('\x04'+decode(key.x)+decode(key.y)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
Deno.serve(async req=>{
    try {
        if(req.method==='GET') return Response.json({key:rawKey(await keys())},{headers});
        const token=req.headers.get('x-draw-token');
        if(req.method!=='POST'|| !token || !/^[0-9a-f-]{36}$/.test(token)) return new Response(null,{status:403});
        const [valid]=await db`select id from draws_private.settings where token::text=${token}`;
        if(!valid) return new Response(null,{status:403});
        const {id}=await req.json();
        const devices=await db`select endpoint from draws_private.devices d join public.notifications n
            on (n.recipient is null or n.recipient=d.account) where d.added is not null and n.id=${id}`;
        const jwk=await keys(), key=await importJWK(jwk,'ES256');
        for(let i=0;i<devices.length;i+=10) {
            await Promise.allSettled(devices.slice(i,i+10).map(async ({endpoint})=>{
                const jwt=await new SignJWT({sub:'https://alihadara091-tech.github.io/draws-app/'})
                    .setProtectedHeader({typ:'JWT',alg:'ES256'}).setAudience(new URL(endpoint).origin)
                    .setExpirationTime('1h').sign(key);
                const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
                    headers:{TTL:'3600',Authorization:'vapid t='+jwt+', k='+rawKey(jwk)},body:new Uint8Array()});
                await response.body?.cancel();
                if([404,410].includes(response.status)) await db`update draws_private.devices set added=null where endpoint=${endpoint}`;
            }));
        }
        return new Response(null,{status:204});
    } catch { return new Response('Unavailable',{status:503,headers}); }
});
