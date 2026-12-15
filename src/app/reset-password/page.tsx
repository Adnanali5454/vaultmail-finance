"use client";

import {useState} from "react";
import {browserDb} from "@/lib/supabase/browser";

export default function ResetPassword(){
  const [password,setPassword]=useState("");
  const [confirm,setConfirm]=useState("");
  const [error,setError]=useState("");
  const [done,setDone]=useState(false);
  const [busy,setBusy]=useState(false);

  async function submit(e:React.FormEvent){
    e.preventDefault();setError("");
    if(password.length<10){setError("Use at least 10 characters for your password.");return;}
    if(password!==confirm){setError("The passwords do not match.");return;}
    setBusy(true);
    const {error}=await browserDb().auth.updateUser({password});
    setBusy(false);
    if(error)setError(error.message);else setDone(true);
  }

  return <main className="auth">
    <form onSubmit={submit} className="card auth-card">
      <h1>Set a new password</h1>
      {done?<><p className="ok">Your password has been updated.</p><a className="btn" href="/login" style={{marginTop:16}}>Continue to sign in</a></>:<>
        <p className="muted">Choose a strong password with at least 10 characters.</p>
        <label htmlFor="password">New password</label>
        <input id="password" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={e=>setPassword(e.target.value)} />
        <label htmlFor="confirm">Confirm password</label>
        <input id="confirm" type="password" autoComplete="new-password" required minLength={10} value={confirm} onChange={e=>setConfirm(e.target.value)} />
        <button className="btn" disabled={busy}>{busy?"Saving…":"Save password"}</button>
        {error&&<p role="alert" className="err">{error}</p>}
      </>}
    </form>
  </main>;
}
