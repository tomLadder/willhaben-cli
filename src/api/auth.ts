import { exec } from "child_process";
import { promisify } from "util";
import { refreshSession } from "./client.js";
import {
  endSession,
  exchangeCode,
  generateRandomToken,
  getAuthUrl,
  getCallbackUrl,
  getCodeChallenge,
  getLogoutUrl,
  getSessionId,
} from "./oidc.js";
import { startLoginServer, type LoginServer } from "./login-server.js";
import {
  getLoginPage,
  getManualLoginPage,
  type LoginPageAccount,
  type LoginStatus,
} from "./login-page.js";
import {
  addAccount,
  findAccount,
  getAccount,
  getAccounts,
  getActiveAccount,
  removeAccount,
  setActiveAccount,
} from "../store/config.js";
import { registerUrlScheme, isUrlSchemeRegistered } from "../utils/url-scheme.js";
import type { Account, ApiResponse, AuthTokens, LoginAction, UserInfo } from "../types/index.js";

const execAsync = promisify(exec);

const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

export interface LoginResult {
  user: UserInfo;
  action: LoginAction;
}

type LoginOutcome = { kind: "callback"; params: URLSearchParams } | { kind: "use"; email: string };

/**
 * Log in through the browser. With the URL handler, the browser opens a local page that lists the
 * stored accounts: it can switch the active one, re-authenticate one or add one (or, with none
 * stored, sign in with the browser's willhaben account). Without it, the local page links the login
 * and takes the code pasted from the callback URL.
 * A logged-in account is stored next to the others and becomes the active one. Its session is an
 * offline one, so it doesn't end when the browser logs out of willhaben.
 * `email` pre-fills the login form; the browser is logged out first, so that account can log in.
 */
export async function login(email?: string): Promise<ApiResponse<LoginResult>> {
  let isAutoMode = await isUrlSchemeRegistered();
  if (!isAutoMode) {
    try {
      console.log("Setting up automatic login handling...");
      await registerUrlScheme();
      console.log("URL handler registered successfully.\n");
      isAutoMode = true;
    } catch {
      console.log("Note: Could not register URL handler. Using manual mode.\n");
    }
  }

  const codeVerifier = generateRandomToken();
  const codeChallenge = await getCodeChallenge(codeVerifier);
  // Callbacks without the login's state don't count, so other websites can't submit any
  const loginState = generateRandomToken();
  const logoutState = generateRandomToken();
  const useToken = generateRandomToken();

  const received = Promise.withResolvers<LoginOutcome | null>();
  let page = "";
  let status: LoginStatus = { phase: "waiting", logouts: 0 };
  let accounts: LoginPageAccount[] = [];

  let server: LoginServer;
  try {
    server = await startLoginServer({
      getPage: () => page,
      getStatus: () => status,
      onCallback(params) {
        const state = params.get("state");
        if (state === logoutState) {
          status = { ...status, logouts: status.logouts + 1 };
        } else if (state === loginState) {
          received.resolve({ kind: "callback", params });
        }
      },
      onUse(params) {
        const account = accounts.find((a) => a.id === params.get("id"));
        if (params.get("token") !== useToken || !account || account.session === "expired") return false;
        received.resolve({ kind: "use", email: account.email });
        return true;
      },
    });
  } catch (err) {
    return fail("SERVER_ERROR", err instanceof Error ? err.message : String(err));
  }

  const storedAccounts = await getAccounts();
  const loginForm = (loginHint?: string) =>
    getAuthUrl({ codeChallenge, state: loginState, email: loginHint, prompt: "login" });
  // Logs in whichever account the browser is logged in to, or shows the form if none
  const browserAccountLogin = getAuthUrl({ codeChallenge, state: loginState });
  if (isAutoMode) {
    accounts = await checkSessions(storedAccounts);
    const browserLogoutUrl = getLogoutUrl(logoutState);
    const addAccount = [browserLogoutUrl, loginForm(email)];
    page = getLoginPage({
      accounts,
      // With an email, that account is meant, not whichever the browser is logged in to
      signIn: email ? addAccount : [browserAccountLogin],
      addAccount,
      reauthenticate: Object.fromEntries(
        accounts
          .filter((account) => account.session === "expired")
          .map((account) => [account.id, [browserLogoutUrl, loginForm(account.email)]])
      ),
      useToken,
    });
    console.log("Opening the login page in your browser...\n");
  } else {
    // With a stored account or an email, another account than the browser's is meant
    const isOtherAccount = storedAccounts.length > 0 || email !== undefined;
    page = getManualLoginPage({
      logoutUrl: isOtherAccount ? getLogoutUrl() : undefined,
      loginUrl: isOtherAccount ? loginForm(email) : browserAccountLogin,
      callbackUrl: getCallbackUrl(loginState),
    });
    console.log("Opening the login page in your browser. After logging in, paste the code there.\n");
  }
  await openInBrowser(server.url);

  const timeout = setTimeout(() => received.resolve(null), LOGIN_TIMEOUT_MS);
  const outcome = await received.promise;
  clearTimeout(timeout);

  const result: ApiResponse<LoginResult> = !outcome
    ? fail("TIMEOUT", "Login timed out or cancelled")
    : outcome.kind === "use"
      ? toLoginResult(await switchAccount(outcome.email))
      : await completeLogin(outcome.params, codeVerifier);

  if (isAutoMode) {
    status = result.success && result.data
      ? { phase: "done", logouts: status.logouts, email: result.data.user.email, action: result.data.action }
      : { phase: "failed", logouts: status.logouts, message: result.error?.message || "Login failed" };
    // Let the page show the outcome and close the willhaben window before the server goes away
    await server.waitForStatusRequest(5000);
  }
  server.close();
  return result;
}

// One after another: each refresh rewrites the config file
async function checkSessions(stored: Account[]): Promise<LoginPageAccount[]> {
  const activeId = (await getActiveAccount())?.user.id;
  const accounts: LoginPageAccount[] = [];
  for (const account of stored) {
    const { user } = account;
    const { state } = await checkSession(account);
    accounts.push({ id: user.id, email: user.email, name: user.name, active: user.id === activeId, session: state });
  }
  return accounts;
}

function toLoginResult(switched: ApiResponse<SwitchResult>): ApiResponse<LoginResult> {
  return switched.success && switched.data
    ? { success: true, data: { user: switched.data.user, action: "switch" } }
    : { success: false, error: switched.error };
}

export type SessionCheck =
  | { state: "valid"; tokens: AuthTokens }
  | { state: "expired" }
  // willhaben couldn't be reached or failed
  | { state: "unknown"; error: string };

/** Check a stored account's session by refreshing it: willhaben confirms it, and it is extended. */
export async function checkSession(account: Account): Promise<SessionCheck> {
  let tokens: AuthTokens | null;
  try {
    tokens = await refreshSession(account);
  } catch (err) {
    return { state: "unknown", error: err instanceof Error ? err.message : String(err) };
  }
  return tokens ? { state: "valid", tokens } : { state: "expired" };
}

/** Exchange the callback's code for tokens and store the account. */
async function completeLogin(
  callback: URLSearchParams,
  codeVerifier: string
): Promise<ApiResponse<LoginResult>> {
  const code = callback.get("code");
  if (!code) {
    const message = callback.get("error_description") || callback.get("error") || "Login failed";
    return fail("LOGIN_ERROR", stripControlCharacters(message));
  }

  let account: Account;
  try {
    account = await exchangeCode(code, codeVerifier);
  } catch (err) {
    return fail("TOKEN_ERROR", err instanceof Error ? err.message : String(err));
  }

  const replaced = await getAccount(account.user.id);
  await addAccount(account);
  // A new login of a stored account replaces its session; end the old one at willhaben, unless
  // willhaben continued that session (same id) instead of starting a new one
  if (replaced && getSessionId(replaced.auth.refreshToken) !== getSessionId(account.auth.refreshToken)) {
    await endSession(replaced.auth.refreshToken);
  }
  return { success: true, data: { user: account.user, action: "login" } };
}

export interface SwitchResult {
  user: UserInfo;
  wasActive: boolean;
}

/** Make a stored account the active one, if willhaben confirms its session (which extends it). */
export async function switchAccount(email: string): Promise<ApiResponse<SwitchResult>> {
  const account = await findAccount(email);
  if (!account) return fail("UNKNOWN_ACCOUNT", `No account "${email}" is logged in`);

  const session = await checkSession(account);
  if (session.state === "unknown") return fail("NETWORK_ERROR", session.error);
  if (session.state === "expired") return fail("SESSION_EXPIRED", `The session of ${account.user.email} has expired`);

  const wasActive = (await getActiveAccount())?.user.id === account.user.id;
  await setActiveAccount(account.user.id);
  return { success: true, data: { user: account.user, wasActive } };
}

/**
 * Log out a stored account (the active one by default): its session at willhaben is ended
 * and it is removed locally, also when willhaben can't be reached.
 */
export async function logout(
  email?: string
): Promise<ApiResponse<{ user: UserInfo; sessionEnded: boolean }>> {
  const account = email ? await findAccount(email) : await getActiveAccount();
  if (!account) {
    return email
      ? fail("UNKNOWN_ACCOUNT", `No account "${email}" is logged in`)
      : fail("NOT_LOGGED_IN", "Not logged in");
  }

  const sessionEnded = await endSession(account.auth.refreshToken);
  await removeAccount(account.user.id);
  return { success: true, data: { user: account.user, sessionEnded } };
}

function fail<T>(code: string, message: string): ApiResponse<T> {
  return { success: false, error: { code, message } };
}

// Text from a callback URL comes from outside: keep it from controlling the terminal
function stripControlCharacters(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
}

async function openInBrowser(url: string): Promise<void> {
  const openCmd =
    process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
  try {
    await execAsync(`${openCmd} "${url}"`);
  } catch {
    console.log(`Could not open the browser. Please open: ${url}\n`);
  }
}
