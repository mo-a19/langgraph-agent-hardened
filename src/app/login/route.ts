import { addFailure, clearFailures, clientKey, isBlocked } from "@/lib/auth/attempts";
import {
  createSession,
  isRightPassword,
  SESSION_COOKIE,
  SESSION_SECONDS,
} from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// A plain page: it works before any app code is loaded, and shows nothing about the app's data.
function page(status: number, message = "") {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign in</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{font:16px system-ui;background:#f9fafb;color:#1f2937;display:grid;place-items:center;min-height:100vh;margin:0}
form{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:28px;width:min(320px,85vw);display:grid;gap:12px}
h1{font-size:20px;margin:0}input,button{font:inherit;padding:10px;border-radius:8px;border:1px solid #9ca3af}
button{background:#1f2937;color:#fff;cursor:pointer}p{margin:0;color:#b91c1c}</style></head><body>
<form method="post" action="/login"><h1>Sign in</h1><label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
${message && `<p role="alert">${message}</p>`}<button>Sign in</button></form></body></html>`,
    {
      status,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    },
  );
}

export const GET = () => page(200);

export async function POST(request: Request) {
  const key = clientKey(request.headers);
  if (isBlocked(key)) return page(429, "Too many attempts. Try again in 15 minutes.");

  const form = await request.formData().catch(() => null);
  if (!isRightPassword(String(form?.get("password") ?? ""))) {
    addFailure(key);
    return page(401, "Wrong password.");
  }
  clearFailures(key);
  const secure = process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://") ? "; Secure" : "";
  return new Response(null, {
    status: 303,
    headers: {
      Location: "/",
      "Set-Cookie": `${SESSION_COOKIE}=${createSession()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${secure}`,
    },
  });
}
