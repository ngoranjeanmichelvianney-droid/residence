import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/codeVerification";

const AGE_MAX_MS = 15 * 60 * 1000; // uniquement pour un compte tout juste créé

export async function POST() {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: true }); // rien à annuler

    // Garde-fous : seulement un compte récent, créé par ce formulaire, jamais vérifié
    if (!user.email?.endsWith("@homtesti.local")) {
      return NextResponse.json({ message: "Refusé" }, { status: 403 });
    }
    if (Date.now() - new Date(user.created_at).getTime() > AGE_MAX_MS) {
      return NextResponse.json({ message: "Compte trop ancien" }, { status: 403 });
    }

    for (const table of ["clients", "proprietaires"]) {
      const { data: profil } = await supabaseAdmin
        .from(table).select("email_verifie_at").eq("auth_id", user.id).maybeSingle();
      if (profil?.email_verifie_at) {
        return NextResponse.json({ message: "Compte déjà vérifié" }, { status: 409 });
      }
    }

    // Pièces d'identité éventuellement envoyées
    const { data: fichiers } = await supabaseAdmin.storage
      .from("pieces-identite").list(user.id);
    if (fichiers?.length) {
      await supabaseAdmin.storage
        .from("pieces-identite")
        .remove(fichiers.map((f) => `${user.id}/${f.name}`));
    }

    await supabaseAdmin.from("clients").delete().eq("auth_id", user.id);
    await supabaseAdmin.from("proprietaires").delete().eq("auth_id", user.id);

    const { error } = await supabaseAdmin.auth.admin.deleteUser(user.id);
    if (error) {
      console.error("Suppression du compte impossible :", error);
      return NextResponse.json({ message: "Erreur serveur" }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Erreur annulation inscription :", err);
    return NextResponse.json({ message: "Erreur serveur" }, { status: 500 });
  }
}