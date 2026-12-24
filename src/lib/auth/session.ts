import { createHash, createHmac, timingSafeEqual } from "crypto";

/**
 * One owner, one password (APP_PASSWORD). The cookie holds an end date and a signature made with
 * the password, so changing the password signs everybody out.
 */
export const SESSION_COOKIE = "agent_session";
export const SESSION_SECONDS = 7 * 24 * 60 * 60;
export const MIN_PASSWORD_LENGTH = 12;

const password = () => process.env.APP_PASSWORD ?? "";
const hash = (text: string) => createHash("sha256").update(text).digest();
const sign = (text: string) =>
  createHmac("sha256", hash(`session:${password()}`))
    .update(text)
    .digest("hex");

export const isConfigured = () => password().length >= MIN_PASSWORD_LENGTH;

export const isRightPassword = (candidate: string) =>
  isConfigured() && timingSafeEqual(hash(candidate), hash(password()));

export function createSession(now = Date.now()): string {
  const expires = String(now + SESSION_SECONDS * 1000);
  return `${expires}.${sign(expires)}`;
}

export function isValidSession(value: string | undefined, now = Date.now()): boolean {
  if (!isConfigured() || !value) return false;
  const [expires, signature] = value.split(".");
  if (!expires || !signature || !(Number(expires) > now)) return false;
  return timingSafeEqual(hash(signature), hash(sign(expires)));
}
