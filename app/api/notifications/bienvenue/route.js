import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/codeVerification";
import { envoyerEmail, emailBienvenue } from "@/lib/email";

export async function POST() {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Non connecté" }, { status: 401 });
    }

    // Profil lu en base : on ne fait jamais confiance au navigateur
    let table = "clients";
    let { data: profil } = await supabaseAdmin
      .from("clients")
      .select("nom, email, email_verifie_at, bienvenue_envoye_at")
      .eq("auth_id", user.id)
      .maybeSingle();

    if (!profil) {
      table = "proprietaires";
      const { data: proprio } = await supabaseAdmin
        .from("proprietaires")
        .select("nom, email, email_verifie_at, bienvenue_envoye_at")
        .eq("auth_id", user.id)
        .maybeSingle();
      profil = proprio;
    }

    if (!profil) {
      return NextResponse.json({ error: "Profil introuvable" }, { status: 404 });
    }

    // On n'écrit qu'à une adresse dont le titulaire a prouvé la possession
    if (!profil.email_verifie_at) {
      return NextResponse.json({ error: "Email non vérifié" }, { status: 403 });
    }

    if (profil.bienvenue_envoye_at) {
      return NextResponse.json({ envoye: false, deja_envoye: true });
    }

    // Réservation atomique : une seule requête peut passer, même en cas d'appels simultanés
    const { data: reserve } = await supabaseAdmin
      .from(table)
      .update({ bienvenue_envoye_at: new Date().toISOString() })
      .eq("auth_id", user.id)
      .is("bienvenue_envoye_at", null)
      .select("auth_id")
      .maybeSingle();

    if (!reserve) {
      return NextResponse.json({ envoye: false, deja_envoye: true });
    }

    const typeCompte = table === "proprietaires" ? "proprietaire" : "client";
    const { sujet, html } = emailBienvenue({ nom: profil.nom, typeCompte });
    const resultat = await envoyerEmail({ destinataire: profil.email, sujet, html });

    if (resultat?.erreur) {
      console.error("Email de bienvenue non envoyé :", resultat.erreur);
      // On libère la réservation pour qu'un nouvel essai soit possible
      await supabaseAdmin
        .from(table)
        .update({ bienvenue_envoye_at: null })
        .eq("auth_id", user.id);
      return NextResponse.json({ envoye: false });
    }

    return NextResponse.json({ envoye: true });
  } catch (err) {
    console.error("Erreur email de bienvenue :", err);
    // Ne jamais bloquer l'inscription pour un email de bienvenue
    return NextResponse.json({ envoye: false });
  }
}