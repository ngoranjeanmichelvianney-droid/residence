import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import {
  envoyerEmail,
  emailReservationValidee,
  emailReservationRefusee,
} from "@/lib/email";

const supabaseAdmin = createAdminClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Transitions autorisées : statut actuel -> statuts possibles
const TRANSITIONS = {
  en_attente: ["confirmee", "refusee"],
  confirmee: ["terminee"],
};

export async function POST(request) {
  try {
    const supabase = createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ message: "Non authentifié." }, { status: 401 });
    }

    const { reservationId, nouveauStatut } = await request.json();

    if (!reservationId || !nouveauStatut) {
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
      .select(
        "id, statut, residence_id, client_id, client_nom, client_email, residences(titre, proprietaire_id)"
      )
      .eq("id", reservationId)
      .single();

    if (!reservation || reservation.residences?.proprietaire_id !== proprio.id) {
      return NextResponse.json({ message: "Réservation introuvable." }, { status: 404 });
    }

    if (!TRANSITIONS[reservation.statut]?.includes(nouveauStatut)) {
      return NextResponse.json(
        { message: "Changement de statut non autorisé." },
        { status: 400 }
      );
    }

    const { error: updateError } = await supabaseAdmin
      .from("reservations")
      .update({ statut: nouveauStatut })
      .eq("id", reservationId);

    if (updateError) {
      console.error("Erreur changement statut :", updateError);
      return NextResponse.json(
        { message: "Impossible de modifier la réservation." },
        { status: 500 }
      );
    }

    // Refusée ou terminée : la résidence redevient disponible
    if (nouveauStatut === "refusee" || nouveauStatut === "terminee") {
      await supabaseAdmin
        .from("residences")
        .update({ disponible: true })
        .eq("id", reservation.residence_id);
    }

    // Email au client (n'empêche jamais le changement de statut)
    if (nouveauStatut === "confirmee" || nouveauStatut === "refusee") {
      try {
        let emailClient = reservation.client_email;

        if (!emailClient) {
          const { data: clientRow } = await supabaseAdmin
            .from("clients")
            .select("email")
            .eq("id", reservation.client_id)
            .single();
          emailClient = clientRow?.email;
        }

        if (emailClient) {
          const donnees = {
            nomClient: reservation.client_nom,
            titreResidence: reservation.residences?.titre,
          };
          const { sujet, html } =
            nouveauStatut === "confirmee"
              ? emailReservationValidee(donnees)
              : emailReservationRefusee(donnees);

          await envoyerEmail({ destinataire: emailClient, sujet, html });
        }
      } catch (emailErr) {
        console.error("Email client non envoyé :", emailErr);
      }
    }

    return NextResponse.json({ succes: true });
  } catch (err) {
    console.error("Erreur /api/reservations/changer-statut :", err);
    return NextResponse.json({ message: "Erreur serveur." }, { status: 500 });
  }
}