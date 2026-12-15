"use client";

import {useState} from "react";
import {Wallet} from "lucide-react";
import {browserDb} from "@/lib/supabase/browser";

export default function Login(){
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [mode,setMode]=useState<"signin"|"reset">("signin");

  async function submit(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError("");setNotice("");
    const db=browserDb();
    if(mode==="reset"){
      const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:`${location.origin}/auth/callback?next=/reset-password`});
      setBusy(false);
      if(error)setError(error.message);
      else setNotice("If an account exists for this email, a password reset link has been sent. Check your inbox.");
      return;
    }
    const {error}=await db.auth.signInWithPassword({email,password});
    setBusy(false);
    if(error)setError(error.message);
    else location.assign("/");
  }

  return <main className="auth">
    <form onSubmit={submit} className="card auth-card">
      <div className="brand" style={{ padding: 0 }}><div className="brand-mark"><Wallet size={19} aria-hidden /></div><span>vaultmail</span></div>
      <h1>{mode === "signin" ? "Welcome back" : "Reset password"}</h1>
      <p className="muted">{mode === "signin" ? "Sign in to see where your money went." : "We'll email you a secure link to set a new password."}</p>
      <label htmlFor="email">Email address</label>
      <input id="email" type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} />
      {mode==="signin"&&<><label htmlFor="password">Password</label><input id="password" type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} />
        <div style={{textAlign:"right",marginTop:8}}><button type="button" className="link" onClick={()=>{setMode("reset");setError("");setNotice("");}}>Forgot password?</button></div></>}
      <button className="btn" disabled={busy}>{busy?(mode==="reset"?"Sending…":"Signing in…"):(mode==="reset"?"Send reset link":"Sign in")}</button>
      {mode==="reset"&&<button type="button" className="btn ghost" onClick={()=>{setMode("signin");setError("");setNotice("");}}>Back to sign in</button>}
      {error&&<p role="alert" className="err">{error}</p>}
      {notice&&<p role="status" className="ok">{notice}</p>}
      <p className="hint" style={{marginTop:22}}>Read-only email access · VaultMail never moves money.</p>
    </form>
  </main>;
}
