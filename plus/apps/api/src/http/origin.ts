import type { FastifyRequest } from "fastify";

/**
 * A browser request is same-origin when its Origin matches the configured
 * public app URL, or (when that is unset/malformed) the forwarded Host. A
 * request without Origin is a non-browser client and is allowed; the caller
 * still has to authenticate. Shared by login/registration CSRF hardening and
 * the WebSocket handshake, so a sibling subdomain cannot reuse a Strict
 * cookie against the realtime endpoint.
 */
export function isSameOrigin(
  request: FastifyRequest,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const origin = request.headers.origin;
  if (origin === undefined || origin.trim() === "") return true;
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  // codeql[js/polynomial-redos] trailing-slash strip over a configured URL.
  const configured = (env.ARTFLOW_PLUS_APP_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (configured !== "") {
    try {
      return originUrl.origin === new URL(configured).origin;
    } catch {
      // A malformed deployment URL falls through to the Host comparison.
    }
  }
  const forwarded = request.headers["x-forwarded-host"];
  const host = (Array.isArray(forwarded) ? forwarded[0] : forwarded) ?? request.host;
  return originUrl.host === host;
}
