import { readFileSync } from "node:fs";
import { rootCertificates } from "node:tls";
import { fileURLToPath } from "node:url";

// Supabase signs its database certificates itself, so systems do not know this root.
const supabaseRoot = fileURLToPath(new URL("./certs/supabase-root-2021.crt", import.meta.url));

const sslSettings = [
  "ssl", "sslmode", "sslaccept", "sslcert", "sslkey", "sslrootcert", "sslnegotiation", "uselibpqcompat",
];

function readAddress(address: string): URL {
  if (!URL.canParse(address)) throw new Error("The database address in .env is not a valid URL");
  const url = new URL(address);
  for (const name of sslSettings) url.searchParams.delete(name);
  return url;
}

// This computer, or a name without a dot, such as "db" inside Docker.
const isLocal = ({ hostname }: URL) =>
  hostname === "127.0.0.1" || hostname === "[::1]" || !/[.:]/.test(hostname);

/**
 * Connection settings for the running server. Everything except a local test
 * database must be encrypted with a trusted certificate. SSL settings inside the
 * address are ignored, because pg would let them switch this off.
 */
export function serverConnection(address: string) {
  const url = readAddress(address);
  return {
    connectionString: url.href,
    ssl: isLocal(url)
      ? false
      : { ca: [...rootCertificates, readFileSync(supabaseRoot, "utf8")], rejectUnauthorized: true },
  };
}

/** The same rule in the form that the Prisma command line tools understand. */
export function migrationAddress(address: string | undefined): string {
  if (!address) return "";
  const url = readAddress(address);
  if (!isLocal(url)) {
    url.searchParams.set("sslmode", "require");
    url.searchParams.set("sslaccept", "strict");
    if (/\.supabase\.(co|com)$/.test(url.hostname)) url.searchParams.set("sslcert", supabaseRoot);
  }
  return url.href;
}
