import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

const supabaseAdmin = createAdminClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export async function POST(request) {
  try {
    const supabase = createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ message: "Non authentifié." }, { status: 401 });
    }

    const { reservationId } = await request.json();

    if (!reservationId) {
      return NextResponse.json({ message: "Champs manquants." }, { status: 400 });
    }

    const { data: proprio } = await supabase
      .from("proprietaires")
      .select("id")
      .eq("auth_id", user.id)
      .single();

    if (!proprio) {
      return NextResponse.json({ message: "Accès refusé." }, { status: 403 });
    }

    const { data: reservation } = await supabaseAdmin
      .from("reservations")
      .select("id, statut, paye, montant, residences(proprietaire_id)")
      .eq("id", reservationId)
      .single();

    if (!reservation || reservation.residences?.proprietaire_id !== proprio.id) {
      return NextResponse.json({ message: "Réservation introuvable." }, { status: 404 });
    }

    if (reservation.paye) {
      return NextResponse.json({ message: "Déjà marquée comme payée." }, { status: 400 });
    }

    if (!["confirmee", "terminee"].includes(reservation.statut)) {
      return NextResponse.json(
        { message: "La réservation doit d'abord être confirmée." },
        { status: 400 }
      );
    }

    const maintenant = new Date().toISOString();

    const { error } = await supabaseAdmin
      .from("reservations")
      .update({
        paye: true,
        montant_paye: reservation.montant,
        paye_at: maintenant,
        methode_paiement: "sur_place",
      })
      .eq("id", reservationId);

    if (error) {
      console.error("Erreur marquer payé :", error);
      return NextResponse.json({ message: "Impossible d'enregistrer le paiement." }, { status: 500 });
    }

    return NextResponse.json({ succes: true });
  } catch (err) {
    console.error("Erreur /api/reservations/marquer-paye :", err);
    return NextResponse.json({ message: "Erreur serveur." }, { status: 500 });
  }
}