// app/api/admin/annulations/traiter/route.js
import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { envoyerEmail } from "@/lib/email";

// Client serveur uniquement (clé service_role). Il n'est utilisé qu'après
// vérification que l'utilisateur connecté est administrateur (is_admin()).
const supabaseAdmin = createAdminClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const echapper = (texte) =>
  String(texte ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const fcfa = (valeur) => `${Number(valeur || 0).toLocaleString("fr-FR")} FCFA`;
const dateFr = (valeur) => new Date(valeur).toLocaleDateString("fr-FR");

async function prevenirClient({ email, sujet, corps }) {
  if (!email) {
    console.warn("Email d'annulation non envoyé : aucune adresse pour ce client.");
    return;
  }
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#1f2937">
    ${corps}
    <p style="margin-top:24px;color:#6b7280;font-size:13px">L'équipe HomTesti</p>
  </div>`;
  try {
    const resultat = await envoyerEmail({ destinataire: email, sujet, html });
    if (resultat?.erreur) console.error("Email annulation non envoyé :", resultat.erreur);
  } catch (err) {
    console.error("Erreur envoi email annulation :", err);
  }
}

export async function POST(request) {
  try {
    // 1. Seul un administrateur peut traiter une demande
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ message: "Non authentifié." }, { status: 401 });
    }

    const { data: estAdmin } = await supabase.rpc("is_admin");
    if (estAdmin !== true) {
      return NextResponse.json({ message: "Accès réservé aux administrateurs." }, { status: 403 });
    }

    const { demandeId, action, commentaire, referenceRemboursement } = await request.json();

    if (!demandeId || !["approuver", "refuser", "rembourser"].includes(action)) {
      return NextResponse.json({ message: "Requête invalide." }, { status: 400 });
    }

    // 2. Charger la demande et la réservation
    const { data: demande } = await supabaseAdmin
      .from("demandes_annulation")
      .select("*")
      .eq("id", demandeId)
      .single();

    if (!demande) {
      return NextResponse.json({ message: "Demande introuvable." }, { status: 404 });
    }

    const { data: reservation } = await supabaseAdmin
      .from("reservations")
      .select("id, client_id, client_email, date_arrivee, date_depart, residences(titre)")
      .eq("id", demande.reservation_id)
      .single();

    if (!reservation) {
      return NextResponse.json({ message: "Réservation introuvable." }, { status: 404 });
    }

    // Adresse email du client (celle de la réservation, sinon celle de sa fiche)
    let emailClient = reservation.client_email;
    if (!emailClient) {
      const { data: fiche } = await supabaseAdmin
        .from("clients")
        .select("email")
        .eq("id", reservation.client_id)
        .maybeSingle();
      emailClient = fiche?.email || null;
    }

    // Identifiant à enregistrer dans traite_par : la fiche admin si elle existe,
    // sinon l'identifiant d'authentification.
    let traitePar = user.id;
    const { data: ficheAdmin } = await supabaseAdmin
      .from("admins")
      .select("id")
      .eq("auth_id", user.id)
      .maybeSingle();
    if (ficheAdmin?.id) traitePar = ficheAdmin.id;

    const maintenant = new Date().toISOString();
    const commentaireNet = typeof commentaire === "string" ? commentaire.trim().slice(0, 500) || null : null;

    const montantRembourse = Number(demande.montant_rembourse || 0);
    const montantRetenu =
      Number(demande.montant_retenu) ||
      Math.max(Number(demande.prix_total || 0) - montantRembourse, 0);
    const titre = echapper(reservation.residences?.titre || "votre résidence");
    const sejour = `${dateFr(reservation.date_arrivee)} au ${dateFr(reservation.date_depart)}`;

    // ------------------------------------------------------------------
    // APPROUVER : la réservation est annulée, les dates sont libérées
    // ------------------------------------------------------------------
    if (action === "approuver") {
      const { data: verrou, error: erreurVerrou } = await supabaseAdmin
        .from("demandes_annulation")
        .update({
          statut: "approuvee",
          traite_par: traitePar,
          traite_le: maintenant,
          commentaire_admin: commentaireNet,
        })
        .eq("id", demande.id)
        .eq("statut", "en_attente")
        .select("id");

      if (erreurVerrou) {
        console.error("Approbation impossible :", erreurVerrou);
        return NextResponse.json({ message: "Erreur lors de l'enregistrement." }, { status: 500 });
      }
      if (!verrou || verrou.length === 0) {
        return NextResponse.json({ message: "Cette demande a déjà été traitée." }, { status: 409 });
      }

      const { error: erreurResa } = await supabaseAdmin
        .from("reservations")
        .update({ statut: "annulee" })
        .eq("id", reservation.id);

      if (erreurResa) {
        console.error("Annulation de la réservation impossible :", erreurResa);
        // On remet la demande en attente pour rester cohérent
        await supabaseAdmin
          .from("demandes_annulation")
          .update({ statut: "en_attente", traite_par: null, traite_le: null, commentaire_admin: null })
          .eq("id", demande.id);
        return NextResponse.json(
          { message: "La réservation n'a pas pu être annulée. Rien n'a été modifié." },
          { status: 500 }
        );
      }

      await prevenirClient({
        email: emailClient,
        sujet: "Votre annulation a été acceptée",
        corps: `<p>Bonjour,</p>
          <p>Votre demande d'annulation pour <strong>${titre}</strong> (${sejour}) a été acceptée.</p>
          <p>Montant retenu : <strong>${fcfa(montantRetenu)}</strong><br/>
          Montant à vous rembourser : <strong>${fcfa(montantRembourse)}</strong></p>
          <p>Nous vous informerons dès que le remboursement aura été effectué.</p>`,
      });

      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // REFUSER : la réservation redevient confirmée
    // ------------------------------------------------------------------
    if (action === "refuser") {
      const { data: verrou, error: erreurVerrou } = await supabaseAdmin
        .from("demandes_annulation")
        .update({
          statut: "refusee",
          traite_par: traitePar,
          traite_le: maintenant,
          commentaire_admin: commentaireNet,
        })
        .eq("id", demande.id)
        .eq("statut", "en_attente")
        .select("id");

      if (erreurVerrou) {
        console.error("Refus impossible :", erreurVerrou);
        return NextResponse.json({ message: "Erreur lors de l'enregistrement." }, { status: 500 });
      }
      if (!verrou || verrou.length === 0) {
        return NextResponse.json({ message: "Cette demande a déjà été traitée." }, { status: 409 });
      }

      const { error: erreurResa } = await supabaseAdmin
        .from("reservations")
        .update({ statut: "confirmee" })
        .eq("id", reservation.id)
        .eq("statut", "annulation_demandee");

      if (erreurResa) {
        console.error("Remise en confirmée impossible :", erreurResa);
        await supabaseAdmin
          .from("demandes_annulation")
          .update({ statut: "en_attente", traite_par: null, traite_le: null, commentaire_admin: null })
          .eq("id", demande.id);
        return NextResponse.json(
          { message: "La réservation n'a pas pu être rétablie. Rien n'a été modifié." },
          { status: 500 }
        );
      }

      await prevenirClient({
        email: emailClient,
        sujet: "Votre demande d'annulation n'a pas été acceptée",
        corps: `<p>Bonjour,</p>
          <p>Votre demande d'annulation pour <strong>${titre}</strong> (${sejour}) n'a pas pu être acceptée.
          Votre réservation reste confirmée.</p>
          ${commentaireNet ? `<p>Message de notre équipe : ${echapper(commentaireNet)}</p>` : ""}`,
      });

      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // REMBOURSER : l'admin indique que le remboursement a été effectué
    // ------------------------------------------------------------------
    if (demande.statut !== "approuvee") {
      return NextResponse.json(
        { message: "Seule une demande approuvée peut être marquée comme remboursée." },
        { status: 409 }
      );
    }

    const reference =
      typeof referenceRemboursement === "string" ? referenceRemboursement.trim().slice(0, 100) || null : null;

    const { data: verrou, error: erreurVerrou } = await supabaseAdmin
      .from("demandes_annulation")
      .update({ rembourse_le: maintenant, reference_remboursement: reference })
      .eq("id", demande.id)
      .is("rembourse_le", null)
      .select("id");

    if (erreurVerrou) {
      console.error("Remboursement non enregistré :", erreurVerrou);
      return NextResponse.json({ message: "Erreur lors de l'enregistrement." }, { status: 500 });
    }
    if (!verrou || verrou.length === 0) {
      return NextResponse.json({ message: "Ce remboursement est déjà enregistré." }, { status: 409 });
    }

    await prevenirClient({
      email: emailClient,
      sujet: "Votre remboursement a été effectué",
      corps: `<p>Bonjour,</p>
        <p>Votre remboursement de <strong>${fcfa(montantRembourse)}</strong> pour <strong>${titre}</strong>
        a été effectué.</p>
        ${reference ? `<p>Référence : ${echapper(reference)}</p>` : ""}`,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Erreur /api/admin/annulations/traiter :", err);
    return NextResponse.json({ message: "Erreur serveur." }, { status: 500 });
  }
}