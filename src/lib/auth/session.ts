import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { SessionUser } from "@/types/database";

if (typeof window !== "undefined") {
  throw new Error("src/lib/auth/session.ts can only be imported on the server.");
}

export const SESSION_COOKIE_NAME = "hb_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const HANDLE_REGEX = /^[a-zA-Z0-9_]{2,24}$/;

interface SessionTokenPayload {
  id: string;
  handle: string;
  createdAt: string;
  iat: number;
  exp: number;
}

function getSessionSecret(): string {
  const secret = process.env.HONEYBEE_SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("HONEYBEE_SESSION_SECRET must be set and at least 16 characters long.");
  }
  return secret;
}

function signPayload(encodedPayload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(encodedPayload).digest("base64url");
}

/**
 * Signs a SessionUser into an HMAC-SHA256 `payload.signature` token.
 */
export function signSessionToken(user: SessionUser): string {
  const secret = getSessionSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionTokenPayload = {
    id: user.id,
    handle: user.handle,
    createdAt: user.createdAt,
    iat: nowSec,
    exp: nowSec + SESSION_MAX_AGE_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 session token using `crypto.timingSafeEqual`.
 */
export function verifySessionToken(token: string | null | undefined): SessionUser | null {
  if (!token || typeof token !== "string") {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    return null;
  }

  let secret: string;
  try {
    secret = getSessionSecret();
  } catch {
    return null;
  }

  const expectedSig = signPayload(encodedPayload, secret);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (providedBuf.length !== expectedBuf.length) {
    return null;
  }
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }

  try {
    const rawJson = Buffer.from(encodedPayload, "base64url").toString("utf8");
    const parsed = JSON.parse(rawJson) as Partial<SessionTokenPayload>;
    if (
      typeof parsed.id !== "string" ||
      typeof parsed.handle !== "string" ||
      !HANDLE_REGEX.test(parsed.handle) ||
      typeof parsed.createdAt !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (parsed.exp <= nowSec) {
      return null;
    }

    return {
      id: parsed.id,
      handle: parsed.handle,
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}

function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const eqIndex = pair.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = pair.slice(0, eqIndex).trim();
    if (key === name) {
      const value = pair.slice(eqIndex + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

/**
 * Extracts and verifies the current SessionUser from either an incoming Request or Next.js cookies().
 */
export async function getSessionUser(req?: Request): Promise<SessionUser | null> {
  let token: string | null = null;

  if (req) {
    token = parseCookieHeader(req.headers.get("cookie"), SESSION_COOKIE_NAME);
  } else {
    const cookieStore = await cookies();
    token = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
  }

  return verifySessionToken(token);
}

/**
 * Attaches the signed HttpOnly `hb_session` cookie to a NextResponse.
 */
export function setSessionCookie(response: NextResponse, user: SessionUser): void {
  const token = signSessionToken(user);
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

/**
 * Clears the `hb_session` cookie on a NextResponse.
 */
export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

/**
 * Enforces an authenticated `hb_session` user, returning a 401 JSON response when absent.
 */
export async function requireSessionUser(
  req?: Request
): Promise<{ user: SessionUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }> {
  const user = await getSessionUser(req);
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required. Join with a handle to continue." },
        { status: 401 }
      ),
    };
  }
  return { user };
}
