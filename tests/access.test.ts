import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/login/route";
import { createSession, isValidSession, SESSION_COOKIE } from "@/lib/auth/session";
import { proxy } from "@/proxy";

const visit = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  proxy(
    new NextRequest(`http://localhost:3000${path}`, {
      method: init.method,
      headers: { host: "localhost:3000", ...init.headers },
    }),
  );
const cookie = () => ({ cookie: `${SESSION_COOKIE}=${createSession()}` });
const passed = (response: Response) => response.headers.get("x-middleware-next") === "1";
const tryPassword = (password: string, headers: Record<string, string> = {}) =>
  login(
    new Request("http://localhost:3000/login", {
      method: "POST",
      headers,
      body: new URLSearchParams({ password }),
    }),
  );

afterEach(() => vi.unstubAllEnvs());

describe("sign-in", () => {
  it.each([
    "/api/mcp-servers",
    "/api/mcp-tools",
    "/api/agent/threads",
    "/api/agent/stream",
    "/api/files/x",
    "/api/openapi",
  ])("%s is closed without it", (path) => {
    expect(visit(path).status).toBe(401);
    expect(passed(visit(path, { headers: cookie() }))).toBe(true);
  });

  it("sends a visitor to the sign-in page", () => {
    expect(visit("/").headers.get("location")).toBe("http://localhost:3000/login");
    expect(passed(visit("/login"))).toBe(true);
  });

  it("refuses invented, changed and old cookies", () => {
    const good = createSession();
    const [expires, signature] = good.split(".");
    expect(isValidSession(good)).toBe(true);
    expect(isValidSession("x.y")).toBe(false);
    expect(isValidSession(`${Number(expires) + 1}.${signature}`)).toBe(false);
    expect(isValidSession(good, Number(expires) + 1)).toBe(false);
  });

  it("signs everybody out when the password changes", () => {
    const good = createSession();
    vi.stubEnv("APP_PASSWORD", "another-password-1");
    expect(isValidSession(good)).toBe(false);
  });

  it.each(["", "short"])("keeps the app closed with the password %j", (password) => {
    vi.stubEnv("APP_PASSWORD", password);
    expect(visit("/api/mcp-servers", { headers: cookie() }).status).toBe(503);
  });

  it("gives a protected cookie for the right password only", async () => {
    expect((await tryPassword("wrong")).status).toBe(401);
    const answer = await tryPassword("only-for-the-tests");
    expect(answer.status).toBe(303);
    expect(answer.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Lax/);
  });

  it("stops guessing, also with invented addresses", async () => {
    const from = (i: number) => ({ "x-forwarded-for": `1.1.1.${i}, 10.0.0.9` });
    for (let i = 0; i < 10; i++) await tryPassword("wrong", from(i));
    expect((await tryPassword("only-for-the-tests", from(99))).status).toBe(429);
    const other = await tryPassword("only-for-the-tests", { "x-forwarded-for": "10.0.0.8" });
    expect(other.status).toBe(303);
  });
});

describe("other websites", () => {
  const send = (headers: Record<string, string>) =>
    visit("/api/mcp-servers", { method: "POST", headers: { ...cookie(), ...headers } });

  it("cannot change anything with the owner's cookie", () => {
    expect(send({ origin: "https://evil.example" }).status).toBe(403);
    expect(send({ origin: "null" }).status).toBe(403);
    expect(send({ "sec-fetch-site": "cross-site" }).status).toBe(403);
    expect(passed(send({ origin: "http://localhost:3000" }))).toBe(true);
  });
});
