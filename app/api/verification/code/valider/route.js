import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin, hasherCode } from "@/lib/codeVerification";
import { normaliserEmail } from "@/lib/email-utils";

const MAX_TENTATIVES = 5;
const reponse = (message, status) => NextResponse.json({ message }, { status });

export async function POST(request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return reponse("Non connecté", 401);

    const { code } = await request.json().catch(() => ({}));
    if (!/^\d{6}$/.test(String(code || ""))) {
      return reponse("Le code doit contenir 6 chiffres.", 400);
    }

    const { data: ligne } = await supabaseAdmin
      .from("codes_verification")
      .select("email, code_hash, expires_at, tentatives")
      .eq("auth_id", user.id)
      .maybeSingle();

    if (!ligne || new Date(ligne.expires_at).getTime() < Date.now()) {
      return reponse("Code expiré ou introuvable. Demandez-en un nouveau.", 400);
    }

    if (ligne.tentatives >= MAX_TENTATIVES) {
      await supabaseAdmin.from("codes_verification").delete().eq("auth_id", user.id);
      return reponse("Trop d'essais. Demandez un nouveau code.", 429);
    }

    // Compte une tentative avant de vérifier (deux requêtes simultanées ne contournent pas la limite)
    const { data: maj } = await supabaseAdmin
      .from("codes_verification")
      .update({ tentatives: ligne.tentatives + 1 })
      .eq("auth_id", user.id)
      .eq("tentatives", ligne.tentatives)
      .select("auth_id")
      .maybeSingle();
    if (!maj) return reponse("Réessayez.", 409);

    const attendu = Buffer.from(ligne.code_hash, "hex");
    const recu = Buffer.from(hasherCode(user.id, code), "hex");
    if (attendu.length !== recu.length || !timingSafeEqual(attendu, recu)) {
      return reponse("Code incorrect.", 400);
    }

    // Un code ne sert qu'une fois
    const { data: supprime } = await supabaseAdmin
      .from("codes_verification")
      .delete()
      .eq("auth_id", user.id)
      .eq("code_hash", ligne.code_hash)
      .select("auth_id")
      .maybeSingle();
    if (!supprime) return reponse("Code déjà utilisé.", 409);

    // On valide seulement si l'email du profil est celui qui a reçu le code
    for (const table of ["clients", "proprietaires"]) {
      const { data: profil } = await supabaseAdmin
        .from(table)
        .select("email")
        .eq("auth_id", user.id)
        .maybeSingle();
      if (!profil) continue;

      if (normaliserEmail(profil.email) !== normaliserEmail(ligne.email)) {
        return reponse("Votre email a changé. Demandez un nouveau code.", 409);
      }

      await supabaseAdmin
        .from(table)
        .update({ email_verifie_at: new Date().toISOString() })
        .eq("auth_id", user.id);

      return NextResponse.json({ ok: true });
    }

    return reponse("Profil introuvable", 404);
  } catch (err) {
    console.error("Erreur validation code :", err);
    return reponse("Erreur serveur", 500);
  }
}