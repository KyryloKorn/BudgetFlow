import { defineConfig } from "prisma/config";
import { migrationAddress } from "./src/database-url.ts";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: migrationAddress(process.env["DIRECT_URL"]) },
});
