import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createHmac } from "crypto";

export const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

// HMAC avec secret : sans le secret, impossible de retrouver le code
// à partir du hash, même avec la base en main (6 chiffres = 1 million de possibilités).
export function hasherCode(authId, code) {
  if (!process.env.OTP_SECRET) throw new Error("OTP_SECRET manquant");
  return createHmac("sha256", process.env.OTP_SECRET)
    .update(`${authId}:${code}`)
    .digest("hex");
}