import {createServerClient} from "@supabase/ssr";
import {NextResponse,type NextRequest} from "next/server";

const SITE=process.env.SUPABASE_INTERNAL_URL||process.env.NEXT_PUBLIC_SUPABASE_URL!;

/** Optional extra gate (GATE_USER + GATE_PASS): HTTP Basic auth in front of the whole app. The cron endpoint keeps its own bearer secret. */
function gate(req:NextRequest):NextResponse|null{
  const user=process.env.GATE_USER,pass=process.env.GATE_PASS;
  if(!user||!pass)return null;
  const path=req.nextUrl.pathname;
  if(path==="/api/health"||(path==="/api/cron/sync"&&req.headers.get("authorization")?.startsWith("Bearer ")))return null;
  const h=req.headers.get("authorization")||"";
  if(h.startsWith("Basic ")){
    try{const [u,...p]=atob(h.slice(6)).split(":");if(u===user&&p.join(":")===pass)return null;}catch{/* fall through */}
  }
  return new NextResponse("Authentication required",{status:401,headers:{"WWW-Authenticate":'Basic realm="VaultMail", charset="UTF-8"'}});
}

export async function middleware(req:NextRequest){
  const blocked=gate(req);if(blocked)return blocked;
  let res=NextResponse.next({request:req});
  const db=createServerClient(
    SITE,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {cookieOptions:{name:"sb-vaultmail-auth"},cookies:{
      getAll:()=>req.cookies.getAll(),
      setAll:(items:Array<{name:string;value:string;options?:Parameters<typeof res.cookies.set>[2]}>)=>{
        items.forEach(({name,value})=>req.cookies.set(name,value));
        res=NextResponse.next({request:req});
        items.forEach(({name,value,options})=>res.cookies.set(name,value,options));
      }
    }}
  );
  const {data:{user}}=await db.auth.getUser();
  const path=req.nextUrl.pathname;
  const publicPath=path==="/login"||path.startsWith("/auth/")||path.startsWith("/api/oauth/")||path==="/api/health"||path==="/api/cron/sync";
  if(!user&&!publicPath){
    const url=req.nextUrl.clone();url.pathname="/login";url.searchParams.set("next",path);
    return NextResponse.redirect(url);
  }
  if(user&&path==="/login"){
    const url=req.nextUrl.clone();url.pathname="/";
    return NextResponse.redirect(url);
  }
  return res;
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico).*)"]};
