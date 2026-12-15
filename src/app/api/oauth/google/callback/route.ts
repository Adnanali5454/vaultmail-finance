import {NextRequest,NextResponse} from "next/server";
import {verifyState} from "@/lib/oauth-state";
import {googleToken} from "@/lib/providers/google";
import {encryptSecret} from "@/lib/crypto";
import {createClient} from "@/lib/supabase/server";

export const dynamic="force-dynamic";

export async function GET(req:NextRequest){
  const state=req.nextUrl.searchParams.get("state")||"";
  const code=req.nextUrl.searchParams.get("code");
  const googleError=req.nextUrl.searchParams.get("error");
  const base=process.env.APP_URL||req.nextUrl.origin;

  if(googleError){
    return NextResponse.redirect(new URL("/?google_error=consent_denied",base));
  }
  if(!code)return NextResponse.json({error:"Google authorization code is missing."},{status:400});

  try{
    const db=await createClient();
    const {data:{user}}=await db.auth.getUser();
    if(!user)return NextResponse.redirect(new URL("/login?error=session_expired",base));

    // The signed state is bound to the same authenticated user who initiated OAuth.
    // It is short-lived and does not depend on a browser cookie surviving Google's redirect.
    if(!verifyState(state,user.id)){
      return NextResponse.json({error:"OAuth session expired or did not match this signed-in account. Please start Connect Gmail again from VaultMail."},{status:400});
    }

    const token=await googleToken(code);
    const who=await fetch("https://www.googleapis.com/oauth2/v2/userinfo",{
      headers:{Authorization:"Bearer "+token.access_token},
      cache:"no-store"
    });
    if(!who.ok)throw new Error("Google profile request failed");
    const profile=await who.json() as {email?:string;verified_email?:boolean};
    if(!profile.email||profile.verified_email===false)throw new Error("Google did not return a verified email address");

    let {data:ws}=await db.from("workspaces").select("id").eq("owner_id",user.id).eq("kind","personal").maybeSingle();
    if(!ws){
      const {data,error}=await db.from("workspaces").insert({owner_id:user.id,name:"Personal",kind:"personal",currency:"INR"}).select("id").single();
      if(error)throw error;
      ws=data;
    }
    const row:{
      workspace_id:string;provider:string;email_address:string;access_token_enc:string;
      token_expires_at:string;status:string;refresh_token_enc?:string;
    }={
      workspace_id:ws.id,provider:"google",email_address:profile.email,
      access_token_enc:encryptSecret(token.access_token),
      token_expires_at:new Date(Date.now()+Number(token.expires_in||3600)*1000).toISOString(),
      status:"connected"
    };
    if(token.refresh_token)row.refresh_token_enc=encryptSecret(token.refresh_token);
    const {error}=await db.from("email_accounts").upsert(row,{onConflict:"workspace_id,email_address"});
    if(error)throw error;
    return NextResponse.redirect(new URL("/?connected=google",base));
  }catch(error){
    console.error("Google OAuth callback failed",error);
    return NextResponse.json({error:"Google connection failed. Please retry. If this persists, check the server logs and OAuth client configuration."},{status:500});
  }
}
