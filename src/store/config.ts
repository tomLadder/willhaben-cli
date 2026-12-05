import { homedir } from "os";
import { join } from "path";
import { mkdir, readFile, writeFile, chmod } from "fs/promises";
import { decodeJwtPayload } from "../utils/jwt.js";
import type { Account, AccountSummary, AuthTokens, Config } from "../types/index.js";

const CONFIG_DIR = join(homedir(), ".willhaben");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");

const DEFAULT_CONFIG: Config = {
  settings: {
    outputFormat: "pretty",
  },
};

async function ensureConfigDir(): Promise<void> {
  try {
    await mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
      throw err;
    }
  }
}

export async function loadConfig(): Promise<Config> {
  try {
    await ensureConfigDir();
    const data = await readFile(CONFIG_FILE, "utf-8");
    return { ...DEFAULT_CONFIG, ...JSON.parse(data) };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return DEFAULT_CONFIG;
    }
    throw err;
  }
}

export async function saveConfig(config: Config): Promise<void> {
  await ensureConfigDir();
  await writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), {
    mode: 0o600,
  });
  await chmod(CONFIG_FILE, 0o600);
}

export async function getActiveAccount(): Promise<Account | undefined> {
  const config = await loadConfig();
  return config.activeAccountId ? config.accounts?.[config.activeAccountId] : undefined;
}

export async function getAccounts(): Promise<Account[]> {
  return Object.values((await loadConfig()).accounts ?? {});
}

export async function getAccount(id: string): Promise<Account | undefined> {
  return (await loadConfig()).accounts?.[id];
}

/** The stored account with this email (case-insensitive). */
export async function findAccount(email: string): Promise<Account | undefined> {
  const config = await loadConfig();
  return Object.values(config.accounts ?? {}).find(
    (account) => account.user.email.toLowerCase() === email.toLowerCase()
  );
}

export async function getAuthTokens(): Promise<AuthTokens | undefined> {
  return (await getActiveAccount())?.auth;
}

/** Replace a stored account's tokens, e.g. after a refresh. */
export async function setAccountTokens(id: string, tokens: AuthTokens): Promise<void> {
  const config = await loadConfig();
  const account = config.accounts?.[id];
  if (!account) throw new Error(`No stored account with id ${id}`);
  account.auth = tokens;
  await saveConfig(config);
}

/** Store a logged-in account (replacing an earlier session of it) and make it active. */
export async function addAccount(account: Account): Promise<void> {
  const config = await loadConfig();
  config.accounts = { ...config.accounts, [account.user.id]: account };
  config.activeAccountId = account.user.id;
  await saveConfig(config);
}

/** Forget a stored account. If it was the active one, no other account becomes active. */
export async function removeAccount(id: string): Promise<void> {
  const config = await loadConfig();
  delete config.accounts?.[id];
  if (config.activeAccountId === id) delete config.activeAccountId;
  await saveConfig(config);
}

export async function listAccounts(): Promise<AccountSummary[]> {
  const config = await loadConfig();
  return Object.values(config.accounts ?? {}).map((account) => ({
    user: account.user,
    active: account.user.id === config.activeAccountId,
  }));
}

/** Make a stored account the active one. */
export async function setActiveAccount(id: string): Promise<void> {
  const config = await loadConfig();
  if (!config.accounts?.[id]) throw new Error(`No stored account with id ${id}`);
  config.activeAccountId = id;
  await saveConfig(config);
}

export async function getConfigValue<K extends keyof Config["settings"]>(
  key: K
): Promise<Config["settings"][K]> {
  const config = await loadConfig();
  return config.settings[key];
}

export async function setConfigValue<K extends keyof Config["settings"]>(
  key: K,
  value: Config["settings"][K]
): Promise<void> {
  const config = await loadConfig();
  config.settings[key] = value;
  await saveConfig(config);
}

export async function isAuthenticated(): Promise<boolean> {
  const tokens = await getAuthTokens();
  return tokens !== undefined;
}

// Extract user details from JWT token for API requests
export interface JwtUserInfo {
  userId: number;
  email: string;
  firstName: string;
}

export async function getJwtUserInfo(): Promise<JwtUserInfo | null> {
  const tokens = await getAuthTokens();
  if (!tokens) return null;

  try {
    const payload = decodeJwtPayload(tokens.accessToken) as Record<string, any>;
    return {
      userId: payload["wh:userId"] || payload["iad:loginId"],
      email: payload.email,
      firstName: payload.given_name || payload.name?.split(" ")[0] || "User",
    };
  } catch {
    return null;
  }
}

export { CONFIG_DIR, CONFIG_FILE };
