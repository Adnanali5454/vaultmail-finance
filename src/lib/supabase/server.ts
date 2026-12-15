import {createServerClient} from "@supabase/ssr";
import {cookies} from "next/headers";
import {AUTH_COOKIE,serverUrl} from "./config";
export async function createClient(){
  const store=await cookies();
  return createServerClient(
    serverUrl(),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {cookieOptions:{name:AUTH_COOKIE},cookies:{
      getAll(){return store.getAll();},
      setAll(items:Array<{name:string;value:string;options?:Parameters<typeof store.set>[2]}>){
        try{items.forEach(({name,value,options})=>store.set(name,value,options));}catch{}
      }
    }}
  );
}