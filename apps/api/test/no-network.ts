// Blocks outbound network for a test file: any TCP connection, DNS lookup or fetch to a host
// other than loopback throws, and the attempt is recorded so the test can assert none happened.
// Patches node:net (which http, https and undici's fetch all connect through), node:dns and
// globalThis.fetch.
import dns from "node:dns";
import net from "node:net";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type NetworkGuard = { attempts: string[]; restore: () => void };

export function blockNetwork(): NetworkGuard {
  const attempts: string[] = [];
  const deny = (what: string) => {
    attempts.push(what);
    return new Error(`network disabled in this test: ${what}`);
  };

  const origConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const first = args[0] as { host?: string; path?: string } | number | string;
    const host =
      typeof first === "object" && first !== null
        ? (first.path ? "unix" : (first.host ?? "localhost"))
        : typeof first === "number"
          ? typeof args[1] === "string" ? args[1] : "localhost"
          : "unix"; // a string first argument is a socket path
    if (host !== "unix" && !LOOPBACK.has(host)) throw deny(`connect ${host}`);
    return (origConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  } as typeof net.Socket.prototype.connect;

  const origLookup = dns.lookup;
  (dns as { lookup: unknown }).lookup = ((hostname: string, ...rest: unknown[]) => {
    if (!LOOPBACK.has(hostname)) {
      const cb = rest.at(-1) as (err: Error) => void;
      const err = deny(`dns ${hostname}`);
      if (typeof cb === "function") return void process.nextTick(() => cb(err));
      throw err;
    }
    return (origLookup as (...a: unknown[]) => unknown)(hostname, ...rest);
  }) as typeof dns.lookup;

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    if (!LOOPBACK.has(url.hostname)) throw deny(`fetch ${url.host}`);
    return origFetch(input, init);
  }) as typeof fetch;

  return {
    attempts,
    restore() {
      net.Socket.prototype.connect = origConnect;
      (dns as { lookup: unknown }).lookup = origLookup;
      globalThis.fetch = origFetch;
    },
  };
}
