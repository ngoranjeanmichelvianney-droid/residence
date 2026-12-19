import { echapperHtml as esc } from "@/lib/email-utils";

const RESEND_API_URL = "https://api.resend.com/emails";
const EXPEDITEUR = "HomTesti <notifications@homtesti.com>";
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://homtesti.com";
const LOGO_URL = `${SITE_URL}/images/L1.jpeg`;

// Ne lève jamais d'exception : retourne { succes: true } ou { erreur: "..." }
export async function envoyerEmail({ destinataire, sujet, html }) {
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    console.error("RESEND_API_KEY manquante : email non envoyé.");
    return { erreur: "Configuration email manquante." };
  }

  try {
    const reponse = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EXPEDITEUR,
        to: destinataire,
        subject: sujet,
        html,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!reponse.ok) {
      const erreur = await reponse.json().catch(() => ({}));
      console.error("Erreur envoi email Resend :", erreur);
      return { erreur: erreur?.message || "Erreur lors de l'envoi de l'email." };
    }

    return { succes: true };
  } catch (err) {
    console.error("Email non envoyé (réseau ou délai dépassé) :", err);
    return { erreur: "Service email injoignable." };
  }
}

function enveloppe(contenuHtml) {
  return `
    <div style="background: #f8f9fb; padding: 32px 16px; font-family: -apple-system, Segoe UI, Roboto, sans-serif;">
      <div style="max-width: 480px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.08);">
        <div style="background: #1e3a8a; padding: 24px; text-align: center;">
          <img src="${LOGO_URL}" alt="HomTesti" width="40" height="40" style="border-radius: 8px; display: inline-block; vertical-align: middle;" />
          <span style="color: #ffffff; font-size: 20px; font-weight: bold; vertical-align: middle; margin-left: 10px;">
            Hom<span style="color: #fbbf24;">Testi</span>
          </span>
        </div>
        <div style="padding: 32px 28px;">
          ${contenuHtml}
        </div>
        <div style="background: #f8f9fb; padding: 16px 28px; border-top: 1px solid #eef0f4;">
          <p style="color: #9ca3af; font-size: 12px; margin: 0;">
            HomTesti — Abidjan, Côte d'Ivoire<br />
            Vous recevez cet email suite à une action sur votre compte HomTesti.
          </p>
        </div>
      </div>
    </div>
  `;
}

// "lien" est toujours construit côté serveur (jamais fourni par un utilisateur)
function bouton(texte, lien, couleur = "#dc2626") {
  return `
    <div style="text-align: center; margin: 28px 0;">
      <a href="${esc(lien)}" style="display: inline-block; background: ${couleur}; color: #ffffff; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 15px;">
        ${texte}
      </a>
    </div>
  `;
}

export function emailBienvenue({ nom, typeCompte }) {
  const contenu = `
    <h1 style="color: #1a1a2e; font-size: 22px; margin: 0 0 16px;">Bienvenue, ${esc(nom)} !</h1>
    <p style="color: #374151; font-size: 15px; line-height: 1.6;">
      Votre compte ${typeCompte === "proprietaire" ? "propriétaire" : "client"} HomTesti a été créé avec succès.
    </p>
    ${
      typeCompte === "proprietaire"
        ? `<div style="background: #fffbeb; border-left: 4px solid #fbbf24; padding: 14px 16px; border-radius: 6px; margin: 20px 0;">
             <p style="color: #374151; font-size: 14px; margin: 0;">
               Votre compte est <strong>en attente de validation</strong> par notre équipe. Vous recevrez un email dès qu'il sera activé.
             </p>
           </div>`
        : `<p style="color: #374151; font-size: 15px; line-height: 1.6;">
             Vous pouvez dès maintenant parcourir nos résidences et faire vos réservations.
           </p>
           ${bouton("Voir les résidences", `${SITE_URL}/residences`)}`
    }
  `;
  return { sujet: "Bienvenue sur HomTesti !", html: enveloppe(contenu) };
}

export function emailCompteValide({ nom }) {
  const contenu = `
    <h1 style="color: #1a1a2e; font-size: 22px; margin: 0 0 16px;">Votre compte est activé !</h1>
    <p style="color: #374151; font-size: 15px; line-height: 1.6;">
      Bonjour ${esc(nom)}, bonne nouvelle : votre compte propriétaire HomTesti vient d'être validé par notre équipe.
    </p>
    <p style="color: #374151; font-size: 15px; line-height: 1.6;">
      Vous pouvez dès à présent ajouter vos résidences et commencer à recevoir des réservations.
    </p>
    ${bouton("Ajouter ma première résidence", `${SITE_URL}/proprietaire/dashboard`)}
  `;
  return { sujet: "Votre compte HomTesti est activé !", html: enveloppe(contenu) };
}

export function emailReinitialisationMotDePasse({ lienReinitialisation }) {
  const contenu = `
    <h1 style="color: #1a1a2e; font-size: 22px; margin: 0 0 16px;">Réinitialiser votre mot de passe</h1>
    <p style="color: #374151; font-size: 15px; line-height: 1.6;">
      Vous avez demandé à réinitialiser votre mot de passe HomTesti.
    </p>
    ${bouton("Choisir un nouveau mot de passe", lienReinitialisation)}
    <p style="color: #9ca3af; font-size: 13px; line-height: 1.5;">
      Ce lien expire dans 1 heure. Si vous n'êtes pas à l'origine de cette demande, ignorez simplement cet email — votre mot de passe restera inchangé.
    </p>
  `;
  return { sujet: "Réinitialisation de votre mot de passe HomTesti", html: enveloppe(contenu) };
}

export function emailNouvelleDemandeReservation({
  nomProprietaire,
  titreResidence,
  dateArrivee,
  dateDepart,
  nomClient,
  telephoneClient,
  montant,
}) {
  const contenu = `
    <h1 style="color: #1a1a2e; font-size: 22px; margin: 0 0 16px;">Nouvelle réservation</h1>
    <p style="color: #374151; font-size: 15px; line-height: 1.6;">
      Bonjour ${esc(nomProprietaire)}, vous avez reçu une nouvelle demande pour <strong>${esc(titreResidence)}</strong>.
    </p>
    <div style="background: #fffbeb; border-radius: 8px; padding: 16px; margin: 20px 0;">
      <p style="margin: 4px 0; color: #374151;"><strong>Client :</strong> ${esc(nomClient)}</p>
      <p style="margin: 4px 0; color: #374151;"><strong>Téléphone :</strong> ${esc(telephoneClient)}</p>
      <p style="margin: 4px 0; color: #374151;"><strong>Arrivée :</strong> ${esc(dateArrivee)}</p>
      <p style="margin: 4px 0; color: #374151;"><strong>Départ :</strong> ${esc(dateDepart)}</p>
      <p style="margin: 4px 0; color: #374151;"><strong>Montant à encaisser sur place :</strong> ${Number(montant).toLocaleString("fr-FR")} FCFA</p>
    </div>
    <p style="color: #374151; font-size: 14px; line-height: 1.6;">
      Connectez-vous pour valider ou refuser cette demande. Le client paiera sur place, à son arrivée.
    </p>
    ${bouton("Voir la demande", `${SITE_URL}/proprietaire/reservations`, "#1e3a8a")}
  `;
  return { sujet: "Nouvelle réservation — HomTesti", html: enveloppe(contenu) };
}

export function emailReservationValidee({ nomClient, titreResidence }) {
  const contenu = `
    <h1 style="color: #1a1a2e; font-size: 22px; margin: 0 0 16px;">Votre réservation est validée !</h1>
    <p style="color: #374151; font-size: 15px; line-height: 1.6;">
      Bonjour ${esc(nomClient)}, le propriétaire a validé votre demande pour <strong>${esc(titreResidence)}</strong>.
    </p>
    <p style="color: #374151; font-size: 15px; line-height: 1.6;">
      Vous réglerez votre séjour sur place, à votre arrivée.
    </p>
    ${bouton("Voir mes réservations", `${SITE_URL}/mes-reservations`, "#1e3a8a")}
  `;
  return { sujet: "Votre réservation est validée !", html: enveloppe(contenu) };
}

export function emailReservationRefusee({ nomClient, titreResidence }) {
  const contenu = `
    <h1 style="color: #1a1a2e; font-size: 22px; margin: 0 0 16px;">Demande non retenue</h1>
    <p style="color: #374151; font-size: 15px; line-height: 1.6;">
      Bonjour ${esc(nomClient)}, le propriétaire n'a malheureusement pas pu retenir votre demande pour <strong>${esc(titreResidence)}</strong>, probablement en raison d'une indisponibilité.
    </p>
    <p style="color: #374151; font-size: 15px; line-height: 1.6;">
      N'hésitez pas à consulter d'autres résidences disponibles sur HomTesti.
    </p>
    ${bouton("Voir d'autres résidences", `${SITE_URL}/residences`, "#1e3a8a")}
  `;
  return { sujet: "Votre demande de réservation — HomTesti", html: enveloppe(contenu) };
}