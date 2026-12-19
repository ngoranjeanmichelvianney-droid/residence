// app/api/annulation/demander/route.js
import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

// 10 % du montant payé sont retenus en cas d'annulation.
// Doit rester identique à la valeur affichée dans le modal.
const TAUX_RETENUE = 0.1;

// Client serveur uniquement (clé service_role). La propriété de la réservation
// est vérifiée avec le client connecté avant tout usage de ce client admin.
const supabaseAdmin = createAdminClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export async function POST(request) {
  try {
    const supabase = createClient();

    // 1. Utilisateur connecté
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ message: "Non authentifié." }, { status: 401 });
    }

    // 2. Fiche client
    const { data: client } = await supabase
      .from("clients")
      .select("id")
      .eq("auth_id", user.id)
      .single();

    if (!client) {
      return NextResponse.json({ message: "Client introuvable." }, { status: 403 });
    }

    const { reservationId, motif } = await request.json();

    if (!reservationId) {
      return NextResponse.json({ message: "reservationId requis." }, { status: 400 });
    }

    // 3. La réservation doit appartenir à ce client
    const { data: reservation } = await supabase
      .from("reservations")
      .select("id, statut, paye, montant, montant_paye, date_arrivee")
      .eq("id", reservationId)
      .eq("client_id", client.id)
      .single();

    if (!reservation) {
      return NextResponse.json({ message: "Réservation introuvable." }, { status: 404 });
    }

    // 4. Règles d'annulation
    if (!reservation.paye || reservation.statut !== "confirmee") {
      return NextResponse.json(
        { message: "Seules les réservations payées et confirmées peuvent être annulées." },
        { status: 400 }
      );
    }

    const aujourdhui = new Date().toISOString().slice(0, 10);
    if (String(reservation.date_arrivee) <= aujourdhui) {
      return NextResponse.json(
        { message: "Le séjour a déjà commencé : l'annulation en ligne n'est plus possible." },
        { status: 400 }
      );
    }

    // 5. Pas de doublon : une seule demande en attente par réservation
    const { data: dejaEnAttente } = await supabaseAdmin
      .from("demandes_annulation")
      .select("id")
      .eq("reservation_id", reservation.id)
      .eq("statut", "en_attente")
      .maybeSingle();

    if (dejaEnAttente) {
      return NextResponse.json(
        { message: "Une demande d'annulation est déjà en cours pour cette réservation." },
        { status: 409 }
      );
    }

    // 6. Calcul des montants, toujours côté serveur
    const montantPaye = Number(reservation.montant_paye ?? reservation.montant);
    if (!(montantPaye > 0)) {
      return NextResponse.json({ message: "Montant payé invalide." }, { status: 400 });
    }

    const montantRetenu = Math.round(montantPaye * TAUX_RETENUE);
    const montantRembourse = Math.max(montantPaye - montantRetenu, 0);

    // 7. Enregistrer la demande (statut par défaut : en_attente)
    const { data: demande, error: insertError } = await supabaseAdmin
      .from("demandes_annulation")
      .insert({
        reservation_id: reservation.id,
        client_id: client.id,
        motif: typeof motif === "string" ? motif.trim().slice(0, 500) || null : null,
        prix_total: Number(reservation.montant),
        montant_rembourse: montantRembourse,
        montant_retenu: montantRetenu,
        statut: "en_attente",
      })
      .select("id")
      .single();

    // 23505 = l'index unique a bloqué une deuxième demande simultanée
    if (insertError?.code === "23505") {
      return NextResponse.json(
        { message: "Une demande d'annulation est déjà en cours pour cette réservation." },
        { status: 409 }
      );
    }

    if (insertError || !demande) {
      console.error("Erreur création demande d'annulation :", insertError);
      return NextResponse.json(
        { message: "Impossible d'enregistrer la demande." },
        { status: 500 }
      );
    }

    // 8. La réservation passe en "annulation_demandee" pendant l'examen par l'admin.
    // Ce statut doit faire partie de la contrainte anti-chevauchement
    // (voir le SQL) pour que les dates restent bloquées tant que rien n'est tranché.
    const { error: statutError } = await supabaseAdmin
      .from("reservations")
      .update({ statut: "annulation_demandee" })
      .eq("id", reservation.id)
      .eq("statut", "confirmee");

    if (statutError) {
      console.error("Statut annulation_demandee non appliqué :", statutError);
      // On annule l'enregistrement de la demande pour rester cohérent
      await supabaseAdmin.from("demandes_annulation").delete().eq("id", demande.id);
      return NextResponse.json(
        { message: "Impossible d'enregistrer la demande." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      demandeId: demande.id,
      montantRetenu,
      montantRembourse,
    });
  } catch (err) {
    console.error("Erreur /api/annulation/demander :", err);
    return NextResponse.json({ message: "Erreur serveur." }, { status: 500 });
  }
}