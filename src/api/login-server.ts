import * as http from "http";
import { CALLBACK_PORT } from "../utils/url-scheme.js";

// Only requests addressed to the server itself: a website that rebinds its own hostname to
// 127.0.0.1 sends its hostname, and so can't read the page or its status
const ALLOWED_HOSTS = new Set([`127.0.0.1:${CALLBACK_PORT}`, `localhost:${CALLBACK_PORT}`]);

export interface LoginServerHandlers {
  // GET /: the page
  getPage(): string;
  // GET /status: served as JSON
  getStatus(): unknown;
  // GET /submit?url=<callback URL>: an OAuth callback, with its parameters
  onCallback(params: URLSearchParams): void;
  // POST /use; false answers 403
  onUse(params: URLSearchParams): boolean;
}

export interface LoginServer {
  readonly url: string;
  // Resolves at the next /status request, or after `ms`
  waitForStatusRequest(ms: number): Promise<void>;
  close(): void;
}

/** Start the local server a login page runs on. Rejects if its port is taken. */
export async function startLoginServer(handlers: LoginServerHandlers): Promise<LoginServer> {
  let statusRequested: (() => void) | null = null;

  const server = http.createServer((req, res) => {
    if (!ALLOWED_HOSTS.has(req.headers.host ?? "")) {
      res.writeHead(403);
      res.end();
      return;
    }

    const url = new URL(req.url || "", `http://127.0.0.1:${CALLBACK_PORT}`);
    if (url.pathname === "/" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "frame-ancestors 'none'",
        "Cache-Control": "no-store",
      });
      res.end(handlers.getPage());
    } else if (url.pathname === "/status" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(handlers.getStatus()));
      statusRequested?.();
    } else if (url.pathname === "/submit" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("OK");
      handlers.onCallback(getCallbackParams(url.searchParams.get("url")));
    } else if (url.pathname === "/use" && req.method === "POST") {
      const accepted = handlers.onUse(url.searchParams);
      res.writeHead(accepted ? 204 : 403);
      res.end();
    } else {
      res.writeHead(404);
      res.end("Not found");
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", (err: NodeJS.ErrnoException) =>
      reject(
        err.code === "EADDRINUSE"
          ? new Error(`Port ${CALLBACK_PORT} is in use. Is another \`willhaben login\` still running?`)
          : err
      )
    );
    server.listen(CALLBACK_PORT, "127.0.0.1", resolve);
  });

  return {
    url: `http://127.0.0.1:${CALLBACK_PORT}/`,
    waitForStatusRequest(ms) {
      return new Promise((resolve) => {
        const timeout = setTimeout(resolve, ms);
        statusRequested = () => {
          clearTimeout(timeout);
          statusRequested = null;
          resolve();
        };
      });
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

function getCallbackParams(callbackUrl: string | null): URLSearchParams {
  try {
    return new URL(callbackUrl ?? "").searchParams;
  } catch {
    return new URLSearchParams();
  }
}
