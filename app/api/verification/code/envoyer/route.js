import { NextResponse } from "next/server";
import crypto from "crypto";
import { createClient } from "@/lib/supabase/server";
import { envoyerEmail } from "@/lib/email";
import { supabaseAdmin, hasherCode } from "@/lib/codeVerification";
import { normaliserEmail, emailJetable, echapperHtml } from "@/lib/email-utils";

const DELAI_RENVOI_MS = 60 * 1000;
const VALIDITE_MS = 10 * 60 * 1000;
const HEURE = 3600 * 1000;
const JOUR = 24 * HEURE;

const MAX_PAR_EMAIL_HEURE = 3;
const MAX_PAR_IP_HEURE = 10;
const MAX_PAR_COMPTE_JOUR = 8;

const reponse = (message, status) => NextResponse.json({ message }, { status });
const depuis = (ms) => new Date(Date.now() - ms).toISOString();

async function compter(colonne, valeur, ms) {
  const { count } = await supabaseAdmin
    .from("codes_envois")
    .select("id", { count: "exact", head: true })
    .eq(colonne, valeur)
    .gte("created_at", depuis(ms));
  return count || 0;
}

export async function POST(request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return reponse("Non connecté", 401);

    // L'email vient de la base, jamais du navigateur
    let { data: profil } = await supabaseAdmin
      .from("clients")
      .select("nom, email, email_verifie_at")
      .eq("auth_id", user.id)
      .maybeSingle();

    if (!profil) {
      const { data: proprio } = await supabaseAdmin
        .from("proprietaires")
        .select("nom, email, email_verifie_at")
        .eq("auth_id", user.id)
        .maybeSingle();
      profil = proprio;
    }

    if (!profil) return reponse("Profil introuvable", 404);
    if (!profil.email) return reponse("Aucun email enregistré.", 404);
    if (profil.email_verifie_at) {
      return NextResponse.json({ ok: true, deja_verifie: true });
    }

    const email = normaliserEmail(profil.email);
    if (emailJetable(email)) {
      return reponse(
        "Cette adresse email n'est pas acceptée. Utilisez une adresse personnelle (Gmail, Yahoo, Outlook...).",
        400
      );
    }

    // Délai entre deux envois
    const { data: existant } = await supabaseAdmin
      .from("codes_verification")
      .select("envoye_at")
      .eq("auth_id", user.id)
      .maybeSingle();

    if (existant && Date.now() - new Date(existant.envoye_at).getTime() < DELAI_RENVOI_MS) {
      return reponse("Patientez une minute avant de demander un nouveau code.", 429);
    }

    // Limites anti-abus
    const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "inconnue";
    const ipHash = crypto.createHmac("sha256", process.env.OTP_SECRET).update(ip).digest("hex");

    if ((await compter("auth_id", user.id, JOUR)) >= MAX_PAR_COMPTE_JOUR)
      return reponse("Limite quotidienne atteinte. Réessayez demain.", 429);
    if ((await compter("email", email, HEURE)) >= MAX_PAR_EMAIL_HEURE)
      return reponse("Trop de codes demandés pour cette adresse. Réessayez dans une heure.", 429);
    if ((await compter("ip_hash", ipHash, HEURE)) >= MAX_PAR_IP_HEURE)
      return reponse("Trop de demandes depuis votre connexion. Réessayez plus tard.", 429);

    const { data: envoi } = await supabaseAdmin
      .from("codes_envois")
      .insert({ auth_id: user.id, email, ip_hash: ipHash })
      .select("id")
      .single();

    // Code à 6 chiffres
    const code = crypto.randomInt(0, 1000000).toString().padStart(6, "0");

    await supabaseAdmin.from("codes_verification").upsert(
      {
        auth_id: user.id,
        email,
        code_hash: hasherCode(user.id, code),
        expires_at: new Date(Date.now() + VALIDITE_MS).toISOString(),
        tentatives: 0,
        envoye_at: new Date().toISOString(),
      },
      { onConflict: "auth_id" }
    );

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto">
        <p>Bonjour ${echapperHtml(profil.nom)},</p>
        <p>Voici votre code de vérification :</p>
        <p style="font-size:32px;font-weight:bold;letter-spacing:6px">${code}</p>
        <p>Il est valable 10 minutes. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.</p>
      </div>
    `;

    const resultat = await envoyerEmail({
      destinataire: email,
      sujet: `${code} est votre code de vérification`,
      html,
    });

    if (resultat?.erreur) {
      console.error("Code de vérification non envoyé :", resultat.erreur);
      await supabaseAdmin.from("codes_verification").delete().eq("auth_id", user.id);
      if (envoi?.id) await supabaseAdmin.from("codes_envois").delete().eq("id", envoi.id);
      return reponse("Impossible d'envoyer l'email. Vérifiez votre adresse et réessayez.", 502);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Erreur envoi code de vérification :", err);
    return reponse("Erreur serveur", 500);
  }
}