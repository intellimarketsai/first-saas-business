export type RuntimeConfig = {
  nodeEnv: "development" | "test" | "production";
  port: number;
  host: string;
  tursoDatabaseUrl: string;
  tursoAuthToken?: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  webOrigins: string[];
};

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`${key} is required.`);
  return value;
}

function validateOrigin(value: string, nodeEnv: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`WEB_ORIGINS contains an invalid origin: ${value}`);
  }
  const localHttp = parsed.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (parsed.origin !== value || parsed.username || parsed.password ||
      parsed.pathname !== "/" || parsed.search || parsed.hash ||
      (parsed.protocol !== "https:" && !localHttp) ||
      (nodeEnv === "production" && !parsed.protocol.startsWith("https:"))) {
    throw new Error(`WEB_ORIGINS must contain exact HTTPS origins (HTTP is allowed only for local development): ${value}`);
  }
  return parsed.origin;
}

export function loadRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  if (nodeEnv !== "development" && nodeEnv !== "test" && nodeEnv !== "production") {
    throw new Error("NODE_ENV must be development, test, or production.");
  }

  const tursoDatabaseUrl = required(env, "TURSO_DATABASE_URL");
  const isLocalDatabase = tursoDatabaseUrl.startsWith("file:");
  if (!isLocalDatabase) {
    let databaseUrl: URL;
    try {
      databaseUrl = new URL(tursoDatabaseUrl);
    } catch {
      throw new Error("TURSO_DATABASE_URL must use file:, libsql://, or https://.");
    }
    if (databaseUrl.protocol !== "libsql:" && databaseUrl.protocol !== "https:") {
      throw new Error("TURSO_DATABASE_URL must use file:, libsql://, or https://.");
    }
  }

  const supabaseUrl = required(env, "SUPABASE_URL");
  let parsedSupabaseUrl: URL;
  try {
    parsedSupabaseUrl = new URL(supabaseUrl);
  } catch {
    throw new Error("SUPABASE_URL must be a valid absolute URL.");
  }
  const localSupabase = parsedSupabaseUrl.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(parsedSupabaseUrl.hostname);
  if (parsedSupabaseUrl.pathname !== "/" || (parsedSupabaseUrl.protocol !== "https:" && !(nodeEnv !== "production" && localSupabase))) {
    throw new Error("SUPABASE_URL must use HTTPS outside local development.");
  }
  if (parsedSupabaseUrl.username || parsedSupabaseUrl.password ||
      parsedSupabaseUrl.search || parsedSupabaseUrl.hash) {
    throw new Error("SUPABASE_URL must be a base URL without credentials, query, or fragment.");
  }

  const webOriginsRaw = env.WEB_ORIGINS?.trim();
  if (nodeEnv === "production" && !webOriginsRaw) {
    throw new Error("WEB_ORIGINS must be explicitly configured in production.");
  }
  const webOrigins = (webOriginsRaw || "http://localhost:3000")
    .split(",").map((origin) => origin.trim()).filter(Boolean)
    .map((origin) => validateOrigin(origin, nodeEnv));
  if (webOrigins.length === 0 || new Set(webOrigins).size !== webOrigins.length) {
    throw new Error("WEB_ORIGINS must contain at least one unique origin.");
  }

  const port = Number(env.PORT ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  const host = env.HOST?.trim() || "0.0.0.0";
  const supabaseAnonKey = required(env, "SUPABASE_ANON_KEY");
  const tursoAuthToken = env.TURSO_AUTH_TOKEN?.trim() || undefined;
  if (!isLocalDatabase && !tursoAuthToken) {
    throw new Error("TURSO_AUTH_TOKEN is required for a remote Turso database.");
  }

  return {
    nodeEnv, port, host, tursoDatabaseUrl, tursoAuthToken,
    supabaseUrl: parsedSupabaseUrl.origin,
    supabaseAnonKey, webOrigins
  };
}
