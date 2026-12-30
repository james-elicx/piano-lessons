import { betterAuth } from "better-auth";
import { env } from "cloudflare:workers";

/** Accounts with an email address and a password. Nothing is sent to the address, so it is not checked. */
export const auth = betterAuth({
  database: env.DB,
  secret: env.BETTER_AUTH_SECRET,
  emailAndPassword: { enabled: true },
  session: {
    expiresIn: 60 * 60 * 24 * 60,
    // A signed copy in a cookie answers most requests, so not each one asks the database.
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  // In the database, because every copy of the Worker has a memory of its own.
  rateLimit: { storage: "database" },
  advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
  telemetry: { enabled: false },
  // It warns that its own address is not set. That comes from the request, which Cloudflare checks.
  logger: { level: "error" },
});
