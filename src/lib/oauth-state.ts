import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";

type OAuthStatePayload={uid:string;iat:number;nonce:string};

function secret(){
  const value=process.env.TOKEN_ENCRYPTION_KEY;
  if(!value)throw new Error("TOKEN_ENCRYPTION_KEY is missing");
  return value;
}

/**
 * Signed, short-lived state bound to the currently authenticated VaultMail user.
 * This avoids relying on a third-party-cookie round trip while retaining CSRF
 * protection: a state generated in another user's session cannot be replayed.
 */
export function makeState(userId:string){
  const payload:OAuthStatePayload={uid:userId,iat:Date.now(),nonce:randomBytes(24).toString("hex")};
  const body=Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature=createHmac("sha256",secret()).update(body).digest("base64url");
  return body+"."+signature;
}

export function verifyState(value:string,userId:string){
  try{
    const parts=value.split(".");
    if(parts.length!==2)return false;
    const [body,signature]=parts;
    const expected=createHmac("sha256",secret()).update(body).digest();
    const actual=Buffer.from(signature,"base64url");
    if(actual.length!==expected.length||!timingSafeEqual(expected,actual))return false;
    const payload=JSON.parse(Buffer.from(body,"base64url").toString("utf8")) as OAuthStatePayload;
    const age=Date.now()-payload.iat;
    return payload.uid===userId&&Number.isFinite(age)&&age>=0&&age<=10*60*1000&&typeof payload.nonce==="string"&&payload.nonce.length>=32;
  }catch{return false;}
}
