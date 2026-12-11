// Fetching in a short-lived node process (memory rule s11). Looking a name up and opening an HTTPS
// connection load DNS and TLS into a process for good (about 10 MB on Windows), and wake libuv's worker
// thread, whose 8 MB stack Windows commits. So the long-lived shared process never fetches anything
// from the internet itself: the update check, the CI reader and ntfy messages go through here. One
// child runs at a time, so many requests at once never start many processes.
import { execFile } from "node:child_process";

export interface ChildRequest {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /** "error" refuses a redirect, as fetch does. */
  redirect?: "follow" | "error";
  /** How long the request may take; 10 seconds when left out. */
  timeoutMs?: number;
}

export interface ChildResponse {
  status: number;
  ok: boolean;
  body: string;
}

/** The child's script: the request comes on stdin, so tokens in its headers stay off the command line. */
const SCRIPT = `let s="";process.stdin.on("data",d=>s+=d).on("end",async()=>{try{const q=JSON.parse(s);
const r=await fetch(q.url,{method:q.method,headers:q.headers,body:q.body,redirect:q.redirect,signal:AbortSignal.timeout(q.timeoutMs)});
process.stdout.write(JSON.stringify({status:r.status,body:await r.text()}))}catch{process.exit(1)}})`;

const MAX_BODY = 4 * 1024 * 1024;
let queue: Promise<unknown> = Promise.resolve();

function runChild(url: string, request: ChildRequest): Promise<ChildResponse> {
  const timeoutMs = request.timeoutMs ?? 10_000;
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, ["-e", SCRIPT], { timeout: timeoutMs + 5000, windowsHide: true, maxBuffer: MAX_BODY }, (err, stdout) => {
      if (err) return reject(err);
      try {
        const { status, body } = JSON.parse(String(stdout)) as { status: number; body: string };
        resolve({ status, ok: status >= 200 && status < 300, body });
      } catch (e) {
        reject(e);
      }
    });
    child.stdin?.end(JSON.stringify({ url, ...request, timeoutMs }));
  });
}

/** Fetches a URL in a child process; rejects when it can't be reached (or redirects, with redirect: "error"). */
export function fetchInChild(url: string, request: ChildRequest = {}): Promise<ChildResponse> {
  const turn = queue.then(() => runChild(url, request));
  queue = turn.catch(() => undefined);
  return turn;
}
