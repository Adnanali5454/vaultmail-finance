import {NextResponse,type NextRequest} from "next/server";
import {createClient} from "@/lib/supabase/server";

export async function GET(req:NextRequest){
  const db=await createClient();
  const code=req.nextUrl.searchParams.get("code");
  const tokenHash=req.nextUrl.searchParams.get("token_hash");
  const type=req.nextUrl.searchParams.get("type");
  let error:unknown=null;

  if(code){
    const result=await db.auth.exchangeCodeForSession(code);
    error=result.error;
  }else if(tokenHash && (type==="recovery"||type==="email"||type==="magiclink"||type==="signup"||type==="invite")){
    const result=await db.auth.verifyOtp({token_hash:tokenHash,type:type as "recovery"|"email"|"magiclink"|"signup"|"invite"});
    error=result.error;
  }else{
    error=new Error("The sign-in or reset link is invalid or has expired.");
  }

  if(error){
    const url=new URL("/login",req.url);
    url.searchParams.set("error","link");
    return NextResponse.redirect(url);
  }

  const {data:{user}}=await db.auth.getUser();
  if(user){
    const {data}=await db.from("workspaces").select("id").eq("owner_id",user.id).eq("kind","personal").maybeSingle();
    if(!data)await db.from("workspaces").insert({owner_id:user.id,name:"Personal",kind:"personal",currency:"INR"});
  }

  const requested=req.nextUrl.searchParams.get("next")||"/";
  const safeNext=requested.startsWith("/")&&!requested.startsWith("//")?requested:"/";
  return NextResponse.redirect(new URL(safeNext,req.url));
}
