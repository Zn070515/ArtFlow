import { randomUUID } from "node:crypto";

import { closeDb, createDb, insertLocalAccount, migrate, sessionTokenDigest } from "@artflow-plus/db";
import type { Database } from "@artflow-plus/db";
import { hashPassword, MemoryRateLimiter } from "@artflow-plus/runtime";
import type { RuntimeDeps } from "@artflow-plus/runtime";
import type { FastifyInstance } from "fastify";
import { Client } from "pg";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../src/app.js";

const connectionString = process.env.ARTFLOW_PLUS_DATABASE_URL;
if (process.env.REQUIRE_DB === "1" && connectionString === undefined) {
  throw new Error("REQUIRE_DB=1 but ARTFLOW_PLUS_DATABASE_URL is unset.");
}
const schema = `artflow_api_auth_${Date.now()}_${process.pid}`;

let db: Kysely<Database>;
let admin: Client;
let app: FastifyInstance;

const deps: RuntimeDeps = {
  now: () => new Date().toISOString(),
  newEventId: () => randomUUID(),
};

function headers(extra: Record<string, string> = {}) {
  return { "content-type": "application/json", ...extra };
}

function setCookies(response: { headers: Record<string, unknown> }): string {
  const raw = response.headers["set-cookie"];
  const values = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  return values.map((value) => String(value).split(";")[0]).join("; ");
}

function cookieValue(cookies: string, name: string): string {
  const encoded = cookies
    .split("; ")
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  if (encoded === undefined) throw new Error(`${name} cookie was not set.`);
  return decodeURIComponent(encoded);
}

async function login(username: string, password: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: headers(),
    payload: { username, password },
  });
  return response;
}

async function token(username: string, password: string): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/token",
    headers: headers(),
    payload: { username, password },
  });
  expect(response.statusCode).toBe(200);
  return response.json().token as string;
}

async function seedActivity(status = "active"): Promise<string> {
  const activityId = `act-${randomUUID()}`;
  await db.insertInto("activity").values({
    id: activityId,
    public_code: activityId,
    title: "Auth test",
    status,
    revision: 1,
    enabled_capabilities: JSON.stringify([]),
    active_definition_version: 1,
  }).execute();
  return activityId;
}

describe.skipIf(!connectionString)("cookie auth and CSRF", () => {
  beforeAll(async () => {
    if (!connectionString) return;
    admin = new Client({ connectionString });
    await admin.connect();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    db = createDb({ connectionString, schema });
    await migrate(db);
    app = await buildApp({ db, deps });
    await app.ready();
    await insertLocalAccount(db, {
      username: "auth-staff",
      passwordDigest: hashPassword("staff-password"),
      actor: {
        actorId: "staff-1",
        actorType: "user",
        roles: ["staff"],
        permissions: ["registration.review", "studio.manage"],
      },
      active: true,
    });
  });

  afterAll(async () => {
    if (!connectionString) return;
    await app.close();
    await closeDb(db);
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  });

  it("sets cookies, serves me, and revokes on logout", async () => {
    const loggedIn = await login("auth-staff", "staff-password");
    expect(loggedIn.statusCode).toBe(200);
    const cookies = setCookies(loggedIn);
    expect(cookies).toContain("artflow_session=");
    expect(cookies).toContain("artflow_csrf=");
    const raw = loggedIn.headers["set-cookie"];
    expect(JSON.stringify(raw)).toContain("HttpOnly");
    expect(JSON.stringify(raw)).toContain("SameSite=Strict");
    const cookieHeaders = Array.isArray(raw) ? raw.map(String) : [String(raw)];
    expect(cookieHeaders.find((cookie) => cookie.startsWith("artflow_session="))).toContain("HttpOnly");
    expect(cookieHeaders.find((cookie) => cookie.startsWith("artflow_csrf="))).not.toContain("HttpOnly");
    // The browser login must not return the session secret to JavaScript.
    expect(loggedIn.json().token).toBeUndefined();
    expect(loggedIn.json().csrfToken).toEqual(expect.any(String));
    expect(loggedIn.json().actor.authContext).toBeUndefined();

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: cookies },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ actor: { actorId: "staff-1" } });
    // The resumed session must derive the same CSRF token as login; otherwise
    // every write after a page reload would be rejected.
    expect(me.json().csrfToken).toBe(loggedIn.json().csrfToken);

    const loggedOut = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: cookies },
    });
    expect(loggedOut.statusCode).toBe(200);
    const cleared = Array.isArray(loggedOut.headers["set-cookie"])
      ? loggedOut.headers["set-cookie"].map(String)
      : [String(loggedOut.headers["set-cookie"] ?? "")];
    expect(cleared.find((cookie) => cookie.startsWith("artflow_session="))).toContain("Max-Age=0");
    expect(cleared.find((cookie) => cookie.startsWith("artflow_csrf="))).not.toContain("HttpOnly");
    const after = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: cookies },
    });
    expect(after.statusCode).toBe(401);
  });

  it("slides a session expiry when it enters the renewal window", async () => {
    const loggedIn = await login("auth-staff", "staff-password");
    const cookies = setCookies(loggedIn);
    const token = cookieValue(cookies, "artflow_session");
    const digest = sessionTokenDigest(token);
    await db.updateTable("local_session")
      .set({ expires_at: new Date(Date.now() + 60 * 60 * 1000) })
      .where("token_digest", "=", digest)
      .execute();

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: cookies },
    });
    expect(me.statusCode).toBe(200);

    const row = await db.selectFrom("local_session")
      .select("expires_at")
      .where("token_digest", "=", digest)
      .executeTakeFirstOrThrow();
    expect(Date.parse(String(row.expires_at))).toBeGreaterThan(
      Date.now() + 7 * 60 * 60 * 1000,
    );
  });

  it("resolves a raw session created by an old pod during a rolling upgrade", async () => {
    const raw = `legacy-${randomUUID()}`;
    await db.insertInto("local_session").values({
      token: raw,
      token_digest: null,
      actor_id: "staff-1",
      actor_type: "user",
      roles: JSON.stringify(["staff"]),
      permissions: JSON.stringify(["studio.manage"]),
      auth_context: null,
      expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000),
      revoked_at: null,
      created_at: new Date(),
    }).execute();

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: `artflow_session=${raw}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ actor: { actorId: "staff-1" } });
  });

  it("rejects a cross-origin login attempt", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: headers({ origin: "https://evil.example" }),
      payload: { username: "auth-staff", password: "staff-password" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: "CSRF_INVALID" });
  });

  it("issues bearer tokens only from the programmatic endpoint", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/token",
      headers: headers(),
      payload: { username: "auth-staff", password: "staff-password" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().token).toEqual(expect.any(String));
    expect(response.headers["set-cookie"]).toBeUndefined();
  });

  it("requires CSRF for cookie mutations but not for bearer clients", async () => {
    const loggedIn = await login("auth-staff", "staff-password");
    const cookies = setCookies(loggedIn);
    const csrf = loggedIn.json().csrfToken as string;
    const activityId = await seedActivity();
    const missing = await app.inject({
      method: "POST",
      url: `/api/activities/${activityId}/close`,
      headers: headers({ "idempotency-key": `close-missing-${activityId}`, cookie: cookies }),
      payload: { expectedRevision: 1 },
    });
    expect(missing.statusCode).toBe(403);
    expect(missing.json().code).toBe("CSRF_INVALID");

    const valid = await app.inject({
      method: "POST",
      url: `/api/activities/${activityId}/close`,
      headers: headers({ "idempotency-key": `close-valid-${activityId}`, cookie: cookies, "x-csrf-token": csrf }),
      payload: { expectedRevision: 1 },
    });
    expect(valid.statusCode, valid.body).toBe(200);
    expect(valid.json()).toMatchObject({ status: "closed" });

    const bearerActivity = await seedActivity();
    const bearerToken = await token("auth-staff", "staff-password");
    const bearer = await app.inject({
      method: "POST",
      url: `/api/activities/${bearerActivity}/close`,
      headers: headers({ "idempotency-key": `close-bearer-${bearerActivity}`, authorization: `Bearer ${bearerToken}` }),
      payload: { expectedRevision: 1 },
    });
    expect(bearer.statusCode).toBe(200);
  });

  it("rejects an incorrect CSRF token and expires the session at the database boundary", async () => {
    const loggedIn = await login("auth-staff", "staff-password");
    const cookies = setCookies(loggedIn);
    const activityId = await seedActivity();
    const incorrect = await app.inject({
      method: "POST",
      url: `/api/activities/${activityId}/close`,
      headers: headers({
        "idempotency-key": `close-wrong-csrf-${activityId}`,
        cookie: cookies,
        "x-csrf-token": "wrong-csrf-token",
      }),
      payload: { expectedRevision: 1 },
    });
    expect(incorrect.statusCode).toBe(403);
    expect(incorrect.json().code).toBe("CSRF_INVALID");

    const sessionToken = cookieValue(cookies, "artflow_session");
    await db.updateTable("local_session")
      .set({ expires_at: new Date(Date.now() - 1_000) })
      .where("token_digest", "=", sessionTokenDigest(sessionToken))
      .execute();
    const expired = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: cookies },
    });
    expect(expired.statusCode).toBe(401);
  });

  it("rotates the browser session and CSRF token on a second login", async () => {
    const first = await login("auth-staff", "staff-password");
    const second = await login("auth-staff", "staff-password");
    const firstCookies = setCookies(first);
    const secondCookies = setCookies(second);
    expect(cookieValue(secondCookies, "artflow_session")).not.toBe(cookieValue(firstCookies, "artflow_session"));
    expect(second.json().csrfToken).not.toBe(first.json().csrfToken);
  });

  it("authorizes each request with the account's live permissions", async () => {
    const username = `live-staff-${randomUUID().slice(0, 8)}`;
    await insertLocalAccount(db, {
      username,
      passwordDigest: hashPassword("staff-password"),
      actor: {
        actorId: `live-staff-actor-${username}`,
        actorType: "user",
        roles: ["staff"],
        permissions: ["studio.manage"],
      },
      active: true,
    });
    const activityId = await seedActivity();
    const loggedIn = await login(username, "staff-password");
    expect(loggedIn.statusCode).toBe(200);
    const cookies = setCookies(loggedIn);

    const before = await app.inject({
      method: "GET",
      url: `/api/activities/${activityId}/studio`,
      headers: { cookie: cookies },
    });
    expect(before.statusCode).toBe(200);

    await db.updateTable("local_account")
      .set({ permissions: JSON.stringify([]) })
      .where("username", "=", username)
      .execute();

    const downgraded = await app.inject({
      method: "GET",
      url: `/api/activities/${activityId}/studio`,
      headers: { cookie: cookies },
    });
    expect(downgraded.statusCode).toBe(403);
    expect(downgraded.json().code).toBe("FORBIDDEN");

    await db.updateTable("local_account")
      .set({ permissions: JSON.stringify(["studio.manage"]) })
      .where("username", "=", username)
      .execute();

    const regranted = await app.inject({
      method: "GET",
      url: `/api/activities/${activityId}/studio`,
      headers: { cookie: cookies },
    });
    expect(regranted.statusCode).toBe(200);
  });

  it("rejects a session whose account has been deactivated", async () => {
    const username = `deactivated-${randomUUID().slice(0, 8)}`;
    await insertLocalAccount(db, {
      username,
      passwordDigest: hashPassword("staff-password"),
      actor: {
        actorId: `deactivated-actor-${username}`,
        actorType: "user",
        roles: ["staff"],
        permissions: ["studio.manage"],
      },
      active: true,
    });
    const loggedIn = await login(username, "staff-password");
    expect(loggedIn.statusCode).toBe(200);
    const cookies = setCookies(loggedIn);

    await db.updateTable("local_account")
      .set({ active: false })
      .where("username", "=", username)
      .execute();

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: cookies },
    });
    expect(me.statusCode).toBe(401);
  });

  it("requires a lifecycle permission to close an activity", async () => {
    const username = `closer-${randomUUID().slice(0, 8)}`;
    const registered = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      headers: headers(),
      payload: { username, password: "participant-password" },
    });
    expect(registered.statusCode).toBe(201);
    expect(registered.json().token).toBeUndefined();
    const cookies = setCookies(registered);
    const csrf = registered.json().csrfToken as string;
    const activityId = await seedActivity();
    const response = await app.inject({
      method: "POST",
      url: `/api/activities/${activityId}/close`,
      headers: headers({
        "idempotency-key": `close-forbidden-${activityId}`,
        cookie: cookies,
        "x-csrf-token": csrf,
      }),
      payload: { expectedRevision: 1 },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe("FORBIDDEN");
  });

  it("rate limits password guesses per IP and per username", async () => {
    const limited = await buildApp({ db, deps, rateLimiter: new MemoryRateLimiter() });
    await limited.ready();
    try {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const response = await limited.inject({
          method: "POST",
          url: "/api/auth/login",
          headers: headers(),
          payload: { username: `guess-${attempt}`, password: "wrong-password" },
        });
        expect(response.statusCode).toBe(401);
      }
      const blockedByIp = await limited.inject({
        method: "POST",
        url: "/api/auth/login",
        headers: headers(),
        payload: { username: "guess-10", password: "wrong-password" },
      });
      expect(blockedByIp.statusCode).toBe(429);

      for (let attempt = 0; attempt < 20; attempt += 1) {
        const response = await limited.inject({
          method: "POST",
          url: "/api/auth/login",
          headers: headers(),
          remoteAddress: `10.0.1.${attempt}`,
          payload: { username: "auth-staff", password: "wrong-password" },
        });
        expect(response.statusCode).toBe(401);
      }
      const blockedByUsername = await limited.inject({
        method: "POST",
        url: "/api/auth/login",
        headers: headers(),
        remoteAddress: "10.0.2.1",
        payload: { username: "auth-staff", password: "wrong-password" },
      });
      expect(blockedByUsername.statusCode).toBe(429);
    } finally {
      await limited.close();
    }
  });

  it("registers participants and rejects duplicate usernames", async () => {
    const username = `participant-${randomUUID().slice(0, 8)}`;
    const registered = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      headers: headers(),
      payload: { username, password: "participant-password" },
    });
    expect(registered.statusCode).toBe(201);
    expect(registered.json().token).toBeUndefined();
    expect(registered.json().actor).toMatchObject({ roles: ["participant"], permissions: [] });
    expect(registered.json().actor.authContext).toBeUndefined();
    const cookies = setCookies(registered);
    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: cookies },
    });
    expect(me.statusCode).toBe(200);

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      headers: headers(),
      payload: { username, password: "participant-password" },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().code).toBe("USERNAME_TAKEN");
  });

  it("rejects weak registration input", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      headers: headers(),
      payload: { username: "ab", password: "short" },
    });
    expect(response.statusCode).toBe(400);
  });

  it("keeps the OpenAPI document on the operations read surface", async () => {
    const anonymous = await app.inject({ method: "GET", url: "/openapi.json" });
    expect(anonymous.statusCode).toBe(401);

    const username = `openapi-${randomUUID().slice(0, 8)}`;
    await insertLocalAccount(db, {
      username,
      passwordDigest: hashPassword("participant-password"),
      actor: {
        actorId: username,
        actorType: "user",
        roles: ["participant"],
        permissions: [],
      },
      active: true,
    });
    const participantToken = await token(username, "participant-password");
    const participant = await app.inject({
      method: "GET",
      url: "/openapi.json",
      headers: { authorization: `Bearer ${participantToken}` },
    });
    expect(participant.statusCode).toBe(403);

    const staffToken = await token("auth-staff", "staff-password");
    const staff = await app.inject({
      method: "GET",
      url: "/openapi.json",
      headers: { authorization: `Bearer ${staffToken}` },
    });
    expect(staff.statusCode).toBe(200);
    expect(staff.json().openapi).toBeDefined();
  });

  it("rate limits repeated registration attempts for one username", async () => {
    const counts = new Map<string, number>();
    const limited = await buildApp({
      db,
      deps,
      rateLimiter: {
        allow: ({ key, limit }) => {
          if (!key.startsWith("auth-register-user:")) return true;
          const next = (counts.get(key) ?? 0) + 1;
          counts.set(key, next);
          return next <= limit;
        },
      },
    });
    await limited.ready();
    try {
      const username = `enum-${randomUUID().slice(0, 8)}`;
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const response = await limited.inject({
          method: "POST",
          url: "/api/auth/register",
          headers: headers(),
          payload: { username, password: "participant-password" },
        });
        statuses.push(response.statusCode);
      }
      expect(statuses.slice(0, 3)).toEqual([201, 409, 409]);
      expect(statuses[3]).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
