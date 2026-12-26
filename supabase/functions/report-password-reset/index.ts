import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const origin = "https://reports.urbancare.au";
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "apikey, content-type, authorization, x-client-info",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
  "Vary": "Origin",
};
const response = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers });
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
async function digest(key: string, value: string) {
  const encoder = new TextEncoder();
  const hmac = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", hmac, encoder.encode(value))), b => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.headers.get("origin") !== origin) return response(403, {ok:false});
  if (req.method === "OPTIONS") return new Response(null, {status:204, headers});
  if (req.method !== "POST") return response(405, {ok:false});
  const start = Date.now();
  const accepted = async () => {
    // Keep the public answer identical for known, unknown, and throttled addresses.
    await new Promise(resolve => setTimeout(resolve, Math.max(0, 950 + Math.random()*350 - (Date.now()-start))));
    return response(202, {ok:true});
  };
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const url = Deno.env.get("SUPABASE_URL") || "";
  const resendKey = (Deno.env.get("RESEND_API_KEY") || "").trim();
  if (!serviceKey || !url || !resendKey) return response(503, {ok:false});
  try {
    if (Number(req.headers.get("content-length") || 0) > 2048) return response(400, {ok:false});
    const body = await req.text();
    if (body.length > 2048) return response(400, {ok:false});
    const raw = JSON.parse(body);
    const email = typeof raw?.email === "string" ? raw.email.trim().toLowerCase() : "";
    if (!emailPattern.test(email) || email.length > 254) return response(400, {ok:false});
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",").at(-1) || "unknown").trim().slice(0,128);
    const admin = createClient(url, serviceKey, {auth:{persistSession:false, autoRefreshToken:false}});
    const {data: allowed,error: limitError} = await admin.rpc("reserve_report_password_reset", {
      p_email_key: await digest(serviceKey, "email:"+email),
      p_ip_key: await digest(serviceKey, "ip:"+ip),
    });
    if (limitError) { console.error("password reset: rate limiter unavailable"); return response(503,{ok:false}); }
    if (!allowed) return await accepted();
    // Recovery does not register new users. Only a confirmed, matching account can receive a link.
    const {data,error} = await admin.auth.admin.generateLink({type:"recovery",email});
    if (error || data?.user?.email?.toLowerCase() !== email || !data.user.email_confirmed_at || !data.properties?.hashed_token) return await accepted();
    const link = origin + "/reset-password.html#token=" + encodeURIComponent(data.properties.hashed_token);
    const mail = await fetch("https://api.resend.com/emails", {
      method:"POST", headers:{
        "Authorization":"Bearer "+resendKey, "Content-Type":"application/json",
        "Idempotency-Key":"uc-reset-"+crypto.randomUUID(),
      },
      body:JSON.stringify({
        from:"URBANCARE <service@urbancare.au>",
        to:[data.user.email],
        subject:"Reset your URBANCARE password",
        text:"A password reset was requested for your URBANCARE account. Choose a new password using this private, single-use link:\n"+link+"\n\nIf you did not request this, ignore this email. Your password will not change unless you complete the reset.\nURBANCARE | Exterior Property Care",
        html:'<div style="font-family:Arial,sans-serif;max-width:540px;margin:auto;border:1px solid #deded9;border-radius:12px;overflow:hidden"><div style="background:#151515;color:white;border-top:6px solid #d9ff00;padding:24px"><strong style="font-size:28px">URBANCARE</strong><div style="font-size:11px;color:#d9ff00;letter-spacing:1px">EXTERIOR PROPERTY CARE</div></div><div style="padding:26px;color:#151515"><h2 style="margin-top:0">Reset your password</h2><p>We received a password reset request for your URBANCARE account. Use the private, single-use link below to choose a new password.</p><p style="margin:28px 0"><a href="'+link+'" style="display:inline-block;padding:14px 22px;border-radius:30px;background:#d9ff00;color:#151515;text-decoration:none;font-weight:bold">Reset password</a></p><p style="font-size:14px;color:#62625d">If you did not request this, you can safely ignore this email. Your password will stay the same unless you complete the reset.</p></div></div>',
      }),
      signal:AbortSignal.timeout(10000),
    });
    if (!mail.ok) console.error("password reset: email provider rejected request", mail.status);
    else console.info("password reset: email provider accepted request");
    return await accepted();
  } catch {
    console.error("password reset: request could not complete");
    return await accepted();
  }
});
