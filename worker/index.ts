/**
 * Serves api.nba2kapi.com by forwarding every request to the Convex
 * deployment's HTTP actions.
 *
 * Cloudflare replaces CF-Connecting-IP on requests a Worker sends to another
 * zone, so Convex cannot see the caller's address. It is sent as
 * X-Proxy-Client-IP instead, which convex/http.ts trusts only alongside the
 * matching X-Proxy-Secret.
 */
interface Env {
  CONVEX_SITE_URL: string;
  API_PROXY_SECRET?: string;
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname, search } = new URL(request.url);
    const clientIp = request.headers.get("CF-Connecting-IP");

    const headers = new Headers(request.headers);
    headers.delete("Host");
    // Convex's edge rejects requests that supply their own CF-Connecting-IP.
    headers.delete("CF-Connecting-IP");
    headers.delete("X-Proxy-Client-IP");
    headers.delete("X-Proxy-Secret");
    if (clientIp && env.API_PROXY_SECRET) {
      headers.set("X-Proxy-Client-IP", clientIp);
      headers.set("X-Proxy-Secret", env.API_PROXY_SECRET);
    }

    // Concatenated, not resolved: a path such as "//host" must stay a path, so
    // the secret can only ever be sent to the configured origin.
    return fetch(`${env.CONVEX_SITE_URL}${pathname}${search}`, {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
    });
  },
};

export default worker;
