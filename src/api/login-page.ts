import type { LoginAction } from "../types/index.js";

// unknown: willhaben couldn't be reached to check it
export type SessionState = "valid" | "expired" | "unknown";

export interface LoginPageAccount {
  id: string;
  email: string;
  name?: string;
  active: boolean;
  session: SessionState;
}

/**
 * The URLs a willhaben window goes through: it opens the first, and moves on to the next after each
 * browser logout the status reports. A flow that starts with a browser logout lists that first.
 */
export type WindowFlow = string[];

export interface LoginPageModel {
  // Empty: the page offers `signIn` instead of a list
  accounts: LoginPageAccount[];
  signIn: WindowFlow;
  addAccount: WindowFlow;
  // By account id, for each account whose session isn't valid
  reauthenticate: Record<string, WindowFlow>;
  // Authorizes the page's /use requests
  useToken: string;
}

/** What the login page polls from /status. */
export type LoginStatus = { logouts: number } & (
  | { phase: "waiting" }
  | { phase: "done"; email: string; action: LoginAction }
  | { phase: "failed"; message: string }
);

export interface ManualLoginPageModel {
  // Set if the browser has to log out of willhaben first
  logoutUrl?: string;
  loginUrl: string;
  // Completes a pasted bare code to a callback URL the CLI accepts
  callbackUrl: string;
}

const STYLE = `
    body { font-family: system-ui; max-width: 520px; margin: 50px auto; padding: 20px; text-align: center; }
    h1 { color: #e5322e; }
    button { display: block; width: 100%; padding: 12px; margin-top: 24px; font-size: 16px; border: none; border-radius: 6px; background: #e5322e; color: white; cursor: pointer; }
    button.small { display: inline-block; width: auto; margin: 0; padding: 6px 10px; font-size: 14px; }
    button.secondary { background: #555; }
    .accounts { list-style: none; padding: 0; margin: 24px 0 0; text-align: left; }
    .accounts li { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid #eee; }
    .who { flex: 1; }
    .name, small { color: #666; }
    .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
    .dot.valid { background: #28a745; }
    .dot.expired { background: #f0a500; }
    .dot.unknown { background: #aaa; }
    .badge { font-size: 12px; padding: 1px 6px; border-radius: 4px; background: #e5322e; color: white; }
    .hint { color: #666; font-size: 14px; margin: 8px 0 0; }
    .note { color: #666; font-size: 13px; margin-top: 32px; padding: 12px; background: #f4f4f4; border-radius: 6px; text-align: left; }
    .spinner { border: 4px solid #f3f3f3; border-top: 4px solid #e5322e; border-radius: 50%; width: 40px; height: 40px; animation: spin 1s linear infinite; margin: 30px auto; }
    @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    .success { color: #28a745; }
    .steps { text-align: left; }
    .steps li { margin: 8px 0; }
    .code-input { width: 100%; padding: 10px; font-size: 16px; margin: 10px 0; box-sizing: border-box; }
    [hidden] { display: none; }`;

const SESSION_LABELS: Record<SessionState, string> = {
  valid: "Session valid",
  expired: "Session expired",
  unknown: "Couldn't check the session",
};

const LOGOUT_HINT = "A willhaben window opens. It logs this browser out of willhaben, then you log in there.";

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// JSON for a script element: keep "</script>" in values from ending it
function toScriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function getPage(body: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>willhaben CLI Login</title>
  <style>${STYLE}
  </style>
</head>
<body>
  <h1>willhaben CLI Login</h1>
  ${body}
</body>
</html>`;
}

function getAccountRow(account: LoginPageAccount): string {
  const name = account.name ? ` <span class="name">(${escapeHtml(account.name)})</span>` : "";
  const badge = account.active ? `<span class="badge">active</span>` : "";
  const button = account.session === "expired"
    ? `<button class="small" data-reauthenticate="${escapeHtml(account.id)}">Re-authenticate</button>`
    : account.active
      ? ""
      : `<button class="small secondary" data-use="${escapeHtml(account.id)}">Switch to this account</button>`;
  return `<li>
      <span class="dot ${account.session}"></span>
      <span class="who"><strong>${escapeHtml(account.email)}</strong>${name} ${badge}<br><small>${SESSION_LABELS[account.session]}</small></span>
      ${button}
    </li>`;
}

/**
 * The page a login starts from: it lists the stored accounts to switch to, re-authenticate or add
 * one, or offers signing in if there are none. Logins run in a willhaben window the page opens, so
 * it can move that window on after a browser logout and close it once the CLI has the login.
 */
export function getLoginPage(model: LoginPageModel): string {
  const config = toScriptJson({
    signIn: model.signIn,
    addAccount: model.addAccount,
    reauthenticate: model.reauthenticate,
    useToken: model.useToken,
  });

  const signInHint = model.signIn.length > 1
    ? LOGOUT_HINT
    : "A willhaben window opens. If this browser is already logged in to willhaben, it closes again right away and that account is used. Otherwise, log in there.";
  const start = model.accounts.length === 0
    ? `<button id="sign-in">Sign in with willhaben</button>
    <p class="hint">${signInHint}</p>`
    : `<ul class="accounts">
    ${model.accounts.map(getAccountRow).join("\n    ")}
    </ul>
    ${model.accounts.some((account) => account.session === "expired") ? `<p class="hint">Re-authenticating: ${LOGOUT_HINT}</p>` : ""}
    <button id="add-account">Add account</button>
    <p class="hint">${LOGOUT_HINT}</p>`;
  const wrongAccountHint = model.accounts.length === 0 && model.signIn.length === 1
    ? `<p class="hint">Wrong account? Run <code>willhaben login</code> again and add another one.</p>`
    : "";

  return getPage(`<div id="start">
    ${start}
    <p class="note">For a login, your browser asks whether sso.willhaben.at may open the CLI's URL handler: that is how the login gets back to the CLI. Allow it, and tick "always allow" to skip the question next time.</p>
  </div>
  <div id="progress" hidden>
    <div class="spinner"></div>
    <p>Continue in the willhaben window. It closes by itself once the CLI has the login.</p>
  </div>
  <div id="done" hidden>
    <h2 class="success"><span id="done-action"></span> <span id="email"></span></h2>
    <p>It is now the active account. You can close this tab.</p>
    ${wrongAccountHint}
  </div>
  <div id="failed" hidden>
    <h2>Login failed</h2>
    <p id="error"></p>
  </div>
  <script>
    const config = ${config};
    let popup = null;
    let nextSteps = [];
    // Browser logouts reported so far; only later ones move the window on
    let logouts = 0;

    function show(id) {
      for (const section of ["start", "progress", "done", "failed"]) {
        document.getElementById(section).hidden = section !== id;
      }
    }

    function showFailed(message) {
      popup?.close();
      document.getElementById("error").textContent = message;
      show("failed");
    }

    function openWindow(flow) {
      popup = window.open(flow[0], "willhaben-login", "popup,width=520,height=760");
      if (!popup) {
        alert("The browser blocked the login window. Please allow pop-ups for this page.");
        return;
      }
      nextSteps = flow.slice(1);
      show("progress");
    }

    async function useAccount(id) {
      show("progress");
      const response = await fetch("/use?id=" + encodeURIComponent(id) + "&token=" + encodeURIComponent(config.useToken), { method: "POST" });
      if (!response.ok) showFailed("The CLI refused the switch. Run willhaben login again.");
    }

    async function poll() {
      for (;;) {
        let status;
        try {
          status = await (await fetch("/status")).json();
        } catch {
          return; // The CLI has finished
        }
        if (status.logouts > logouts && popup && !popup.closed && nextSteps.length > 0) {
          popup.location.href = nextSteps.shift();
        }
        logouts = status.logouts;
        if (status.phase === "done") {
          popup?.close();
          document.getElementById("done-action").textContent = status.action === "switch" ? "Switched to" : "Logged in as";
          document.getElementById("email").textContent = status.email;
          show("done");
          return;
        }
        if (status.phase === "failed") {
          showFailed(status.message);
          return;
        }
        if (popup?.closed) {
          // Closed without logging in: offer the choices again
          popup = null;
          show("start");
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }

    document.getElementById("sign-in")?.addEventListener("click", () => openWindow(config.signIn));
    document.getElementById("add-account")?.addEventListener("click", () => openWindow(config.addAccount));
    for (const button of document.querySelectorAll("[data-reauthenticate]")) {
      button.addEventListener("click", () => openWindow(config.reauthenticate[button.dataset.reauthenticate]));
    }
    for (const button of document.querySelectorAll("[data-use]")) {
      button.addEventListener("click", () => useAccount(button.dataset.use));
    }
    poll();
  </script>`);
}

/** The login page for when no URL handler can bring the login back: the code is pasted in. */
export function getManualLoginPage(model: ManualLoginPageModel): string {
  const logoutStep = model.logoutUrl
    ? `<li><a href="${escapeHtml(model.logoutUrl)}" target="_blank">Log this browser out of willhaben</a> (confirm with "Abmelden"), so you can log in with another account</li>`
    : "";

  return getPage(`<div id="form">
    <ol class="steps">
      ${logoutStep}
      <li><a href="${escapeHtml(model.loginUrl)}" target="_blank">Log in to willhaben</a></li>
      <li>The browser then tries to open <code>willhaben-app://...</code>: copy that URL, or the <strong>code</strong> in it (after <code>code=</code>)</li>
      <li>Paste it here</li>
    </ol>
    <input type="text" id="code" class="code-input" placeholder="Paste the code or full callback URL here..." autofocus>
    <button id="submit">Complete Login</button>
    <p class="note">Tip: Run <code>willhaben setup</code> to enable automatic login handling.</p>
  </div>
  <div id="success" hidden>
    <h2 class="success">Code received</h2>
    <p>The CLI completes the login. You can close this tab.</p>
  </div>
  <script>
    const callbackUrl = ${toScriptJson(model.callbackUrl)};

    function submitCode() {
      const input = document.getElementById("code").value.trim();
      if (!input) {
        alert("Please enter the code");
        return;
      }
      const url = input.includes("://") ? input : callbackUrl + "&code=" + encodeURIComponent(input);
      fetch("/submit?url=" + encodeURIComponent(url)).then(() => {
        document.getElementById("form").hidden = true;
        document.getElementById("success").hidden = false;
      });
    }

    document.getElementById("submit").addEventListener("click", submitCode);
    document.getElementById("code").addEventListener("keypress", (e) => {
      if (e.key === "Enter") submitCode();
    });
  </script>`);
}
