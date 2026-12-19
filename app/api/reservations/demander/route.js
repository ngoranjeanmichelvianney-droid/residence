import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { envoyerEmail, emailNouvelleDemandeReservation } from "@/lib/email";

const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;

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

    const { data: clientRow } = await supabase
      .from("clients")
      .select("id, nom, telephone, email")
      .eq("auth_id", user.id)
      .single();

    if (!clientRow) {
      return NextResponse.json(
        { message: "Profil client introuvable." },
        { status: 400 }
      );
    }

    const body = await request.json();
    const { residenceId, message } = body;

    if (!residenceId || !body.dateArrivee || !body.dateDepart) {
      return NextResponse.json({ message: "Champs manquants." }, { status: 400 });
    }

    const dateArrivee = String(body.dateArrivee).slice(0, 10);
    const dateDepart = String(body.dateDepart).slice(0, 10);

    if (!DATE_ISO.test(dateArrivee) || !DATE_ISO.test(dateDepart)) {
      return NextResponse.json({ message: "Format de date invalide." }, { status: 400 });
    }

    const aujourdhui = new Date().toISOString().slice(0, 10);
    if (dateArrivee < aujourdhui) {
      return NextResponse.json(
        { message: "La date d'arrivée ne peut pas être dans le passé." },
        { status: 400 }
      );
    }
    if (dateDepart <= dateArrivee) {
      return NextResponse.json(
        { message: "La date de départ doit être après la date d'arrivée." },
        { status: 400 }
      );
    }

    const { data: residence } = await supabase
      .from("residences")
      .select("id, titre, disponible, statut, proprietaire_id")
      .eq("id", residenceId)
      .single();

    if (!residence || residence.statut !== "publie" || !residence.disponible) {
      return NextResponse.json(
        { message: "Résidence indisponible." },
        { status: 400 }
      );
    }

    // Prix calculé par la base (nuits, réduction, total)
    const { data: prix, error: prixError } = await supabaseAdmin
      .rpc("calculer_prix", {
        p_residence: residenceId,
        p_arrivee: dateArrivee,
        p_depart: dateDepart,
      })
      .single();

    if (prixError || !prix || !(Number(prix.montant_total) > 0)) {
      console.error("Erreur calculer_prix :", prixError, prix);
      return NextResponse.json(
        { message: "Impossible de calculer le prix de ce séjour." },
        { status: 500 }
      );
    }

    const montant = Number(prix.montant_total);

    // Demande de réservation : paiement sur place, validation par le propriétaire
    const { data: reservation, error } = await supabaseAdmin
      .from("reservations")
      .insert({
        residence_id: residenceId,
        client_id: clientRow.id,
        client_nom: clientRow.nom,
        client_telephone: clientRow.telephone,
        client_email: clientRow.email || user.email || null,
        date_arrivee: dateArrivee,
        date_depart: dateDepart,
        message: message || null,
        nuits: prix.nuits,
        montant_brut: prix.montant_brut,
        montant_reduction: prix.montant_reduction,
        montant,
        paye: false,
        statut: "en_attente",
        methode_paiement: "sur_place",
      })
      .select()
      .single();

    // 23P01 = contrainte anti-chevauchement
    if (error?.code === "23P01") {
      return NextResponse.json(
        { message: "Ces dates ne sont plus disponibles pour cette résidence." },
        { status: 409 }
      );
    }

    if (error || !reservation) {
      console.error("Erreur création demande :", error);
      return NextResponse.json(
        { message: "Impossible d'envoyer la demande." },
        { status: 500 }
      );
    }

    // Prévenir le propriétaire par email (n'empêche jamais la demande)
    try {
      const { data: proprio } = await supabaseAdmin
        .from("proprietaires")
        .select("nom, email")
        .eq("id", residence.proprietaire_id)
        .single();

      if (proprio?.email) {
        const { sujet, html } = emailNouvelleDemandeReservation({
          nomProprietaire: proprio.nom,
          titreResidence: residence.titre,
          dateArrivee,
          dateDepart,
          nomClient: clientRow.nom,
          telephoneClient: clientRow.telephone,
          montant,
        });
        await envoyerEmail({ destinataire: proprio.email, sujet, html });
      }
    } catch (emailErr) {
      console.error("Email propriétaire non envoyé :", emailErr);
    }

    return NextResponse.json({ reservationId: reservation.id });
  } catch (err) {
    console.error("Erreur /api/reservations/demander :", err);
    return NextResponse.json({ message: "Erreur serveur." }, { status: 500 });
  }
}