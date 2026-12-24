import { createClient, type User } from "@supabase/supabase-js";

export type VerifiedIdentity = {
  id: string;
  email: string;
  displayName: string;
  emailVerifiedAt: Date | null;
};

export function createSupabaseAuth() {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("SUPABASE_URL and SUPABASE_ANON_KEY are required for Supabase Auth.");
  }

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });

  return {
    async verifyAccessToken(accessToken: string): Promise<VerifiedIdentity | null> {
      const { data, error } = await supabase.auth.getUser(accessToken);
      if (error || !data.user?.email) return null;
      const user: User = data.user;
      const email = user.email;
      if (!email) return null;
      const verifiedAt = user.email_confirmed_at ?? user.confirmed_at ?? null;
      return {
        id: user.id,
        email,
        displayName:
          (typeof user.user_metadata?.full_name === "string" && user.user_metadata.full_name) ||
          (typeof user.user_metadata?.name === "string" && user.user_metadata.name) ||
          email,
        emailVerifiedAt: verifiedAt ? new Date(verifiedAt) : null
      };
    }
  };
}

export function readBearerToken(header?: string): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

export function createSupabaseAdmin() {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required to send team invitations.");
  }
  const admin = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  return {
    async inviteUserByEmail(email: string, redirectTo: string) {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
      if (error) throw new Error("Supabase could not send the team invitation.", { cause: error });
      if (!data.user?.id) throw new Error("Supabase did not return the invited user.");
      return { id: data.user.id, email: data.user.email ?? email };
    }
  };
}
