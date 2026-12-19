// app/api/paiement/creer/route.js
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
    const body = await request.json();
    const { residenceId, message } = body;

    if (!residenceId || !body.dateArrivee || !body.dateDepart) {
      return NextResponse.json(
        { message: "Champs manquants (residenceId, dateArrivee, dateDepart requis)." },
        { status: 400 }
      );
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

    const supabase = createClient();

    // 1. Utilisateur connecté
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ message: "Non authentifié." }, { status: 401 });
    }

    // 2. Fiche client
    const { data: clientRow, error: clientError } = await supabase
      .from("clients")
      .select("id, nom, telephone, email")
      .eq("auth_id", user.id)
      .single();

    if (clientError || !clientRow) {
      return NextResponse.json(
        { message: "Profil client introuvable. Complétez votre profil avant de réserver." },
        { status: 400 }
      );
    }

    // 3. Résidence
    const { data: residence, error: residenceError } = await supabase
      .from("residences")
      .select("id, disponible, titre, proprietaire_id")
      .eq("id", residenceId)
      .single();

    if (residenceError || !residence) {
      return NextResponse.json({ message: "Résidence introuvable." }, { status: 404 });
    }

    if (!residence.disponible) {
      return NextResponse.json({ message: "Résidence indisponible." }, { status: 400 });
    }

    // 4. Prix calculé par la base
    const { data: prix, error: prixError } = await supabase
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

    // 5. Créer la réservation (paiement sur place)
    const { data: reservation, error: insertError } = await supabaseAdmin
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
        statut: "en_attente",
        paye: false,
        methode_paiement: "sur_place",
      })
      .select()
      .single();

    // 23P01 = contrainte anti-chevauchement
    if (insertError?.code === "23P01") {
      return NextResponse.json(
        { message: "Ces dates ne sont plus disponibles pour cette résidence." },
        { status: 409 }
      );
    }

    if (insertError || !reservation) {
      console.error("Erreur création réservation :", insertError);
      return NextResponse.json(
        { message: "Impossible de créer la réservation." },
        { status: 500 }
      );
    }

    // 6. Prévenir le propriétaire par email (n'empêche jamais la réservation)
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

    return NextResponse.json({
      reservationId: reservation.id,
      redirectUrl: `/reservation/confirmation/${reservation.id}`,
    });
  } catch (err) {
    console.error("Erreur /api/paiement/creer :", err);
    return NextResponse.json({ message: "Erreur serveur." }, { status: 500 });
  }
}