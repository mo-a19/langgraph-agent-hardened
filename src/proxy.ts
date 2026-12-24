import { NextResponse, type NextRequest } from "next/server";
import { isConfigured, isValidSession, SESSION_COOKIE } from "@/lib/auth/session";

/** Another website must not be able to use the owner's cookie to change something here. */
function isForeignRequest(request: NextRequest): boolean {
  if (request.method === "GET" || request.method === "HEAD") return false;
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).host !== request.headers.get("host");
    } catch {
      return true;
    }
  }
  const site = request.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin" && site !== "none";
}

/** Every page and every API route goes through here, new ones included. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");

  if (isForeignRequest(request)) {
    return NextResponse.json({ error: "Request from another website refused" }, { status: 403 });
  }
  if (!isConfigured()) {
    return new NextResponse(
      "Set APP_PASSWORD (12 characters or more) in .env and restart the app.",
      { status: 503 },
    );
  }
  if (pathname === "/login" || isValidSession(request.cookies.get(SESSION_COOKIE)?.value)) {
    return NextResponse.next();
  }
  if (isApi) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
