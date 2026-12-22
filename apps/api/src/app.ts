import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { createDatabase } from "./db/client.js";
import {
  BusinessProvisioningError,
  createBusinessWorkspace,
  syncSupabaseIdentity
} from "./modules/business/business.service.js";
import { createSupabaseAuth, readBearerToken, type VerifiedIdentity } from "./modules/auth/supabase-auth.js";

async function authenticatedIdentity(request: FastifyRequest, reply: FastifyReply): Promise<VerifiedIdentity | null> {
  let auth: ReturnType<typeof createSupabaseAuth>;
  try {
    auth = createSupabaseAuth();
  } catch {
    reply.code(503).send({ error: "Authentication is not configured." });
    return null;
  }

  const token = readBearerToken(request.headers.authorization);
  if (!token) {
    reply.code(401).send({ error: "A bearer access token is required." });
    return null;
  }

  const identity = await auth.verifyAccessToken(token);
  if (!identity) {
    reply.code(401).send({ error: "The access token is invalid or expired." });
    return null;
  }
  if (!identity.emailVerifiedAt) {
    reply.code(403).send({ error: "Verify your email address before using business features." });
    return null;
  }
  return identity;
}

export function buildApp() {
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test"
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "ai-bos-api",
    version: "0.1.0"
  }));

  app.get("/auth/me", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply);
    if (!identity) return reply;
    let database: ReturnType<typeof createDatabase> | undefined;
    try {
      database = createDatabase();
      const profile = await syncSupabaseIdentity(database.db, identity);
      return { user: profile };
    } catch {
      return reply.code(503).send({ error: "The application database is temporarily unavailable." });
    } finally {
      await database?.close();
    }
  });

  app.post<{
    Body: {
      businessName: string;
      storeName: string;
      storeCode: string;
      currencyCode?: string;
      timeZone?: string;
    };
  }>("/businesses", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["businessName", "storeName", "storeCode"],
        properties: {
          businessName: { type: "string", minLength: 1, maxLength: 180 },
          storeName: { type: "string", minLength: 1, maxLength: 180 },
          storeCode: { type: "string", minLength: 1, maxLength: 40 },
          currencyCode: { type: "string", minLength: 3, maxLength: 3 },
          timeZone: { type: "string", maxLength: 80 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply);
    if (!identity) return reply;
    let database: ReturnType<typeof createDatabase> | undefined;
    try {
      database = createDatabase();
      await syncSupabaseIdentity(database.db, identity);
      const workspace = await createBusinessWorkspace(database.db, {
        ownerUserId: identity.id,
        ...request.body
      });
      return reply.code(201).send(workspace);
    } catch (error) {
      if (error instanceof BusinessProvisioningError) {
        return reply.code(400).send({ error: error.message });
      }
      return reply.code(503).send({ error: "The business workspace could not be created." });
    } finally {
      await database?.close();
    }
  });

  return app;
}
