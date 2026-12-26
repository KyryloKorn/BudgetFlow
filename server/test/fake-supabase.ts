import express from "express";
import { randomUUID, webcrypto } from "node:crypto";
import type { AddressInfo } from "node:net";

interface FakeUser {
  id: string;
  email: string;
  password: string;
  factors: { id: string; factor_type: "totp"; status: "verified" | "unverified" }[];
  updatedAt: Date;
}

interface TokenOptions {
  lifetimeSeconds?: number;
  method?: SignInMethod;
  signedInAt?: number;
  aal?: "aal1" | "aal2";
}

/** The only code the stand-in accepts as a second step. */
export const testCode = "123456";

type SignInMethod = "password" | "otp";

const base64url = (data: string | ArrayBuffer) =>
  Buffer.from(data as ArrayBuffer).toString("base64url");

/**
 * A small stand-in for Supabase Auth and Storage, used by tests and by local
 * development without an account. It speaks the same HTTP protocol, so the real
 * supabase-js client runs against it, including the token signature check.
 */
export async function startFakeSupabase(port = 0) {
  const users = new Map<string, FakeUser>();
  const files = new Map<string, { type: string; data: Buffer }>();
  const oneTimeTokens = new Map<string, string>();
  const refreshTokens = new Map<string, { userId: string } & Required<Omit<TokenOptions, "lifetimeSeconds">>>();
  const kid = randomUUID();
  const keys = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const publicKey = await webcrypto.subtle.exportKey("jwk", keys.publicKey);

  async function issueToken(
    userId: string,
    { lifetimeSeconds = 3600, method = "password", signedInAt, aal = "aal1" }: TokenOptions = {},
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const content = [
      { alg: "ES256", kid, typ: "JWT" },
      {
        sub: userId,
        role: "authenticated",
        iat: now,
        exp: now + lifetimeSeconds,
        aal,
        amr: [{ method, timestamp: signedInAt ?? now }],
      },
    ]
      .map((part) => base64url(JSON.stringify(part)))
      .join(".");
    const signature = await webcrypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      keys.privateKey,
      Buffer.from(content),
    );
    return `${content}.${base64url(signature)}`;
  }

  const toPublicUser = ({ id, email, factors, updatedAt }: FakeUser) => ({
    id,
    email,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: new Date().toISOString(),
    updated_at: updatedAt.toISOString(),
    factors: factors.map((factor) => ({ ...factor, created_at: "", updated_at: "" })),
  });

  async function newSession(
    user: FakeUser,
    { method = "password", aal = "aal1", signedInAt = Math.floor(Date.now() / 1000) }: TokenOptions = {},
  ) {
    const refreshToken = randomUUID();
    refreshTokens.set(refreshToken, { userId: user.id, method, aal, signedInAt });
    return {
      access_token: await issueToken(user.id, { method, aal, signedInAt }),
      token_type: "bearer",
      expires_in: 3600,
      refresh_token: refreshToken,
      user: toPublicUser(user),
    };
  }

  function addUser(email: string, password: string): FakeUser {
    const user = { id: randomUUID(), email, password, factors: [], updatedAt: new Date() };
    users.set(user.id, user);
    return user;
  }

  const byEmail = (email: string) => [...users.values()].find((user) => user.email === email);
  const app = express();
  app.use((req, res, next) => {
    res.set({
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": req.headers["access-control-request-headers"] ?? "*",
      "Access-Control-Allow-Methods": "*",
      "Access-Control-Expose-Headers": "X-Supabase-Api-Version",
      "X-Supabase-Api-Version": "2024-01-01",
    });
    if (req.method === "OPTIONS") res.status(204).end();
    else next();
  });

  app.use("/auth/v1", express.json());
  app.get("/auth/v1/.well-known/jwks.json", (_req, res) => {
    res.json({ keys: [{ ...publicKey, kid, alg: "ES256", use: "sig" }] });
  });
  app.post("/auth/v1/token", async (req, res) => {
    const previous = refreshTokens.get(req.body.refresh_token);
    const user =
      req.query["grant_type"] === "password"
        ? byEmail(req.body.email)
        : users.get(previous?.userId ?? "");
    const wrongPassword =
      req.query["grant_type"] === "password" && user?.password !== req.body.password;
    if (!user || wrongPassword) {
      res.status(400).json({ code: "invalid_credentials", message: "Invalid login credentials" });
      return;
    }
    res.json(await newSession(user, previous));
  });
  app.post("/auth/v1/verify", async (req, res) => {
    const user = users.get(oneTimeTokens.get(req.body.token_hash) ?? "");
    oneTimeTokens.delete(req.body.token_hash);
    if (!user) {
      res.status(403).json({ code: "otp_expired", message: "Token has expired or is invalid" });
      return;
    }
    res.json(await newSession(user, { method: "otp" }));
  });
  app.post("/auth/v1/logout", (_req, res) => {
    res.status(204).end();
  });
  app.post("/auth/v1/admin/generate_link", (req, res) => {
    const user = byEmail(req.body.email);
    if (!user) {
      res.status(404).json({ code: "user_not_found", message: "User not found" });
      return;
    }
    const token = randomUUID();
    oneTimeTokens.set(token, user.id);
    res.json({ ...toPublicUser(user), hashed_token: token, verification_type: "magiclink" });
  });
  app.get("/auth/v1/admin/users", (_req, res) => {
    res.json({ users: [...users.values()].map(toPublicUser), aud: "authenticated" });
  });
  app.post("/auth/v1/admin/users", (req, res) => {
    if (byEmail(req.body.email)) {
      res.status(422).json({ code: "email_exists", message: "Email already registered" });
      return;
    }
    res.json(toPublicUser(addUser(req.body.email, req.body.password)));
  });
  app
    .route("/auth/v1/admin/users/:id")
    .get((req, res) => {
      const user = users.get(req.params.id);
      if (user) res.json(toPublicUser(user));
      else res.status(404).json({ code: "user_not_found", message: "User not found" });
    })
    .put((req, res) => {
      const user = users.get(req.params.id)!;
      Object.assign(user, req.body, { updatedAt: new Date() });
      res.json(toPublicUser(user));
    })
    .delete((req, res) => {
      users.delete(req.params.id);
      res.json({});
    });

  app.get("/auth/v1/admin/users/:id/factors", (req, res) => {
    res.json(users.get(req.params.id)?.factors ?? []);
  });
  app.delete("/auth/v1/admin/users/:id/factors/:factor", (req, res) => {
    const user = users.get(req.params.id)!;
    user.factors = user.factors.filter(({ id }) => id !== req.params.factor);
    res.json({ id: req.params.factor });
  });

  const claimsOf = (req: express.Request) =>
    JSON.parse(
      Buffer.from(req.headers.authorization!.split(".")[1]!, "base64url").toString(),
    ) as { sub: string; amr: { timestamp: number }[] };
  app.get("/auth/v1/user", (req, res) => {
    res.json(toPublicUser(users.get(claimsOf(req).sub)!));
  });
  app.post("/auth/v1/factors", (req, res) => {
    const factor = { id: randomUUID(), factor_type: "totp" as const, status: "unverified" as const };
    users.get(claimsOf(req).sub)!.factors.push(factor);
    const qrCode =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="#000" d="M1 1h8v8H1z"/></svg>';
    res.json({ id: factor.id, type: "totp", totp: { qr_code: qrCode, secret: "TESTSECRET", uri: "otpauth://totp/x" } });
  });
  app.post("/auth/v1/factors/:id/challenge", (_req, res) => {
    res.json({ id: randomUUID(), type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 });
  });
  app.post("/auth/v1/factors/:id/verify", async (req, res) => {
    const { sub, amr } = claimsOf(req);
    const user = users.get(sub)!;
    const factor = user.factors.find(({ id }) => id === req.params.id);
    if (!factor || req.body.code !== testCode) {
      res.status(422).json({ code: "mfa_verification_failed", message: "Invalid TOTP code entered" });
      return;
    }
    factor.status = "verified";
    res.json(await newSession(user, { aal: "aal2", signedInAt: amr[0]!.timestamp }));
  });
  app.delete("/auth/v1/factors/:id", (req, res) => {
    const user = users.get(claimsOf(req).sub)!;
    user.factors = user.factors.filter(({ id }) => id !== req.params.id);
    res.json({ id: req.params.id });
  });

  const pathOf = (req: express.Request) => decodeURIComponent(req.path.split("/").slice(2).join("/"));
  const storage = express.Router();
  storage.post("/sign/*path", (req, res) => {
    const path = pathOf(req);
    if (files.has(path)) res.json({ signedURL: `/object/sign/${path}?token=test` });
    else res.status(400).json({ statusCode: "404", error: "not_found", message: "Not found" });
  });
  storage.get("/sign/*path", (req, res) => {
    const file = files.get(pathOf(req));
    if (file && req.query["token"]) res.type(file.type).send(file.data);
    else res.status(400).json({ message: "Not found" });
  });
  storage.delete("/:bucket", express.json(), (req, res) => {
    for (const path of req.body.prefixes) files.delete(`${req.params.bucket}/${path}`);
    res.json([]);
  });
  storage.post("/*path", express.raw({ type: () => true, limit: "20mb" }), (req, res) => {
    const path = decodeURIComponent(req.path.slice(1));
    files.set(path, {
      type: req.headers["content-type"] ?? "application/octet-stream",
      data: req.body,
    });
    res.json({ Key: path, Id: randomUUID() });
  });
  app.use("/storage/v1/object", storage);
  app.post("/storage/v1/bucket", express.json(), (req, res) => {
    res.json({ name: req.body.name });
  });

  const server = app.listen(port);
  await new Promise((resolve) => server.once("listening", resolve));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    addUser,
    issueToken,
    users,
    files,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
