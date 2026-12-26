import express from "express";
import { randomUUID, webcrypto } from "node:crypto";
import type { AddressInfo } from "node:net";

interface FakeUser {
  id: string;
  email: string;
  password: string;
}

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
  const refreshTokens = new Map<string, { userId: string; method: SignInMethod }>();
  const kid = randomUUID();
  const keys = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const publicKey = await webcrypto.subtle.exportKey("jwk", keys.publicKey);

  async function issueToken(
    userId: string,
    lifetimeSeconds = 3600,
    method: SignInMethod = "password",
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const content = [
      { alg: "ES256", kid, typ: "JWT" },
      {
        sub: userId,
        role: "authenticated",
        iat: now,
        exp: now + lifetimeSeconds,
        amr: [{ method, timestamp: now }],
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

  const toPublicUser = ({ id, email }: FakeUser) => ({
    id,
    email,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: new Date().toISOString(),
  });

  async function newSession(user: FakeUser, method: SignInMethod) {
    const refreshToken = randomUUID();
    refreshTokens.set(refreshToken, { userId: user.id, method });
    return {
      access_token: await issueToken(user.id, 3600, method),
      token_type: "bearer",
      expires_in: 3600,
      refresh_token: refreshToken,
      user: toPublicUser(user),
    };
  }

  function addUser(email: string, password: string): FakeUser {
    const user = { id: randomUUID(), email, password };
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
    res.json(await newSession(user, previous?.method ?? "password"));
  });
  app.post("/auth/v1/verify", async (req, res) => {
    const user = users.get(oneTimeTokens.get(req.body.token_hash) ?? "");
    oneTimeTokens.delete(req.body.token_hash);
    if (!user) {
      res.status(403).json({ code: "otp_expired", message: "Token has expired or is invalid" });
      return;
    }
    res.json(await newSession(user, "otp"));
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
      Object.assign(user, req.body);
      res.json(toPublicUser(user));
    })
    .delete((req, res) => {
      users.delete(req.params.id);
      res.json({});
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
