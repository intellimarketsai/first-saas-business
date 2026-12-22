import Fastify from "fastify";
import { createSupabaseAuth, readBearerToken } from "./modules/auth/supabase-auth.js";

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
    let auth: ReturnType<typeof createSupabaseAuth>;
    try {
      auth = createSupabaseAuth();
    } catch {
      return reply.code(503).send({ error: "Authentication is not configured." });
    }

    const token = readBearerToken(request.headers.authorization);
    if (!token) return reply.code(401).send({ error: "A bearer access token is required." });

    const identity = await auth.verifyAccessToken(token);
    if (!identity) return reply.code(401).send({ error: "The access token is invalid or expired." });

    return { user: identity };
  });

  return app;
}
