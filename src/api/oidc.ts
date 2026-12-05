import { decodeJwtPayload } from "../utils/jwt.js";
import type { Account, AuthTokens, UserInfo } from "../types/index.js";

const OIDC_URL = "https://sso.willhaben.at/auth/realms/willhaben/protocol/openid-connect";
// willhaben's app client: its redirect URI is the only one willhaben accepts, also after a logout
const CLIENT_ID = "apps";
const REDIRECT_URI = "willhaben-app://willhaben.at/token";
// offline_access: the session doesn't end when the browser logs out of willhaben
const SCOPE = "openid offline_access wh-login-token";
const REQUEST_TIMEOUT_MS = 15_000;

/** A random URL-safe string, for PKCE verifiers, OAuth state and other one-off secrets. */
export function generateRandomToken(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
}

/** The PKCE S256 challenge of a code verifier. */
export async function getCodeChallenge(codeVerifier: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  return Buffer.from(hash).toString("base64url");
}

export interface AuthUrlOptions {
  codeChallenge: string;
  // Returned with the callback, so it can be told apart from callbacks of other requests
  state: string;
  // Pre-fills the login form
  email?: string;
  // "login": show the login form even if the browser is logged in to willhaben
  prompt?: "login";
}

export function getAuthUrl(options: AuthUrlOptions): string {
  const url = new URL(`${OIDC_URL}/auth`);
  url.searchParams.set("wh-theme", "dark");
  url.searchParams.set("code_challenge", options.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", CLIENT_ID);
  url.searchParams.set("scope", SCOPE);
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("state", options.state);
  if (options.email) url.searchParams.set("login_hint", options.email);
  if (options.prompt) url.searchParams.set("prompt", options.prompt);
  return url.toString();
}

/**
 * The browser logout. willhaben asks to confirm it if the browser is logged in. With a `state`,
 * it then redirects to the app's redirect URI with that state; without, it shows its own page.
 */
export function getLogoutUrl(state?: string): string {
  const url = new URL(`${OIDC_URL}/logout`);
  url.searchParams.set("client_id", CLIENT_ID);
  if (state) {
    url.searchParams.set("post_logout_redirect_uri", REDIRECT_URI);
    url.searchParams.set("state", state);
  }
  return url.toString();
}

/** The callback URL willhaben redirects to after a login with this state, without its code. */
export function getCallbackUrl(state: string): string {
  const url = new URL(REDIRECT_URI);
  url.searchParams.set("state", state);
  return url.toString();
}

/** Exchange an authorization code for the logged-in account. Throws if willhaben refuses it. */
export async function exchangeCode(code: string, codeVerifier: string): Promise<Account> {
  const response = await postForm("token", {
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    code,
    grant_type: "authorization_code",
    code_verifier: codeVerifier,
  });
  if (!response.ok) throw new Error(`Token exchange failed: ${await response.text()}`);
  const auth = toAuthTokens(await response.json());
  return { user: getUserFromAccessToken(auth.accessToken), auth };
}

/**
 * Refresh a session. Keycloak rotates refresh tokens, so the returned tokens replace the given
 * ones: an already used refresh token can end the session. Returns null if willhaben rejects the
 * session (expired or ended); throws if willhaben can't be reached or fails.
 */
export async function refreshTokens(tokens: AuthTokens): Promise<AuthTokens | null> {
  const response = await postForm("token", {
    client_id: CLIENT_ID,
    grant_type: "refresh_token",
    refresh_token: tokens.refreshToken,
    scope: "openid",
  });
  if (response.status === 400 || response.status === 401) return null;
  if (!response.ok) throw new Error(`Session refresh failed: HTTP ${response.status}`);
  return toAuthTokens(await response.json(), tokens);
}

/** End a session at willhaben. False if it couldn't be ended (already invalid, or unreachable). */
export async function endSession(refreshToken: string): Promise<boolean> {
  try {
    const response = await postForm("logout", { client_id: CLIENT_ID, refresh_token: refreshToken });
    return response.ok;
  } catch {
    return false;
  }
}

function getUserFromAccessToken(accessToken: string): UserInfo {
  const claims = decodeJwtPayload(accessToken);
  return {
    id: String(claims["wh:userId"]),
    email: String(claims.email),
    name: String(claims.given_name || claims.name || ""),
  };
}

/**
 * The id of a refresh token's session. Refresh tokens are opaque by the OAuth spec; willhaben's
 * are JWTs, but undefined is returned if one can't be read.
 */
export function getSessionId(refreshToken: string): string | undefined {
  try {
    const sid = decodeJwtPayload(refreshToken).sid;
    return typeof sid === "string" ? sid : undefined;
  } catch {
    return undefined;
  }
}

function postForm(endpoint: "token" | "logout", params: Record<string, string>): Promise<Response> {
  return fetch(`${OIDC_URL}/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  refresh_expires_in?: number;
}

// `previous`: the tokens a refresh replaces, for what the response leaves out
function toAuthTokens(data: TokenResponse, previous?: AuthTokens): AuthTokens {
  const refreshToken = data.refresh_token ?? previous?.refreshToken;
  if (!refreshToken) throw new Error("willhaben returned no refresh token");
  return {
    accessToken: data.access_token,
    refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
    // 0 means the refresh token doesn't expire on its own
    refreshExpiresAt: data.refresh_expires_in
      ? Date.now() + data.refresh_expires_in * 1000
      : previous?.refreshExpiresAt,
  };
}
