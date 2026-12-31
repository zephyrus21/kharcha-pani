import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  dialect: "postgresql",
  schema: "./db/schema.ts",
  out: "./drizzle",
  // Migrations need Neon's direct address, not the pooled one the app uses. Other addresses are unchanged.
  dbCredentials: { url: process.env.DATABASE_URL!.replace("-pooler.", ".") },
});
