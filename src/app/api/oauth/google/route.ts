import {NextResponse} from "next/server";
import {makeState} from "@/lib/oauth-state";
import {googleAuthUrl} from "@/lib/providers/google";
import {createClient} from "@/lib/supabase/server";

export const dynamic="force-dynamic";

export async function GET(){
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user)return NextResponse.redirect(new URL("/login",process.env.APP_URL));
  if(!process.env.GOOGLE_CLIENT_ID||!process.env.GOOGLE_CLIENT_SECRET||!process.env.TOKEN_ENCRYPTION_KEY){
    return NextResponse.json({error:"Google OAuth is not configured. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel."},{status:503});
  }
  const state=makeState(user.id);
  return NextResponse.redirect(googleAuthUrl(state));
}
