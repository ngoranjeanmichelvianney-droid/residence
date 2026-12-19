"use client";

// Remplace ton composant DemandeAnnulation actuel (même nom, mêmes props).
// Les props reservationId, prixTotal et clientId existants continuent de
// fonctionner (clientId est ignoré : le serveur retrouve le client lui-même).
// Nouvelle prop facultative : montantPaye (sinon prixTotal est utilisé).

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";

// Doit rester identique à TAUX_RETENUE dans /api/annulation/demander
// (le serveur recalcule toujours : ce chiffre sert seulement à l'affichage).
const TAUX_RETENUE = 0.1;

const fcfa = (valeur) => `${Number(valeur || 0).toLocaleString("fr-FR")} FCFA`;

export default function DemandeAnnulation({ reservationId, prixTotal, montantPaye }) {
  const router = useRouter();

  const [ouvert, setOuvert] = useState(false);
  const [motif, setMotif] = useState("");
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState("");
  const [envoye, setEnvoye] = useState(false);

  const base = Number(montantPaye ?? prixTotal ?? 0);
  const fraisRetenus = Math.round(base * TAUX_RETENUE);
  const montantRembourse = Math.max(base - fraisRetenus, 0);
  const pourcentage = Math.round(TAUX_RETENUE * 100);

  function fermer() {
    if (chargement) return;
    const etaitEnvoye = envoye;
    setOuvert(false);
    setMotif("");
    setErreur("");
    setEnvoye(false);
    // Recharge la page : la réservation passe en "annulation demandée"
    if (etaitEnvoye) router.refresh();
  }

  // Fermeture avec la touche Échap
  useEffect(() => {
    if (!ouvert) return;
    const surTouche = (e) => e.key === "Escape" && fermer();
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  });

  async function confirmerAnnulation() {
    setChargement(true);
    setErreur("");

    try {
      const res = await fetch("/api/annulation/demander", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reservationId, motif }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErreur(data.message || "Une erreur est survenue. Réessayez.");
        return;
      }
      setEnvoye(true);
    } catch {
      setErreur("Connexion impossible. Vérifiez votre réseau et réessayez.");
    } finally {
      setChargement(false);
    }
  }

  return (
    <>
      <button
        onClick={() => setOuvert(true)}
        className="text-rouge-500 hover:text-rouge-600 font-medium text-sm underline"
      >
        Annuler ma réservation
      </button>

      {ouvert && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={fermer}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="titre-annulation"
            className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {envoye ? (
              <>
                <h3 id="titre-annulation" className="font-semibold text-anthracite-800">
                  Demande envoyée
                </h3>
                <p className="mt-2 text-sm text-anthracite-600">
                  Votre demande d&apos;annulation a été envoyée. Elle est en cours
                  d&apos;examen par notre équipe.
                </p>
                <button
                  onClick={fermer}
                  className="mt-4 w-full rounded-md bg-bleu-500 px-4 py-2 font-semibold text-white transition hover:opacity-90"
                >
                  Fermer
                </button>
              </>
            ) : (
              <>
                <div className="mb-4 flex items-start gap-3">
                  <AlertTriangle size={22} className="mt-0.5 shrink-0 text-jaune-500" />
                  <div>
                    <h3 id="titre-annulation" className="font-semibold text-anthracite-800">
                      Confirmer l&apos;annulation
                    </h3>
                    <p className="mt-1 text-sm text-anthracite-600">
                      En annulant, vous perdrez{" "}
                      <span className="font-semibold">{pourcentage} %</span> de l&apos;argent
                      payé ({fcfa(fraisRetenus)}). Vous serez remboursé(e) de{" "}
                      <span className="font-semibold">{fcfa(montantRembourse)}</span> sur les{" "}
                      {fcfa(base)} payés, après examen de votre demande par notre équipe.
                    </p>
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={motif}
                  onChange={(e) => setMotif(e.target.value)}
                  maxLength={500}
                  disabled={chargement}
                  placeholder="Motif de l'annulation (optionnel)"
                  className="w-full rounded-md border border-anthracite-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bleu-500"
                />

                {erreur && (
                  <p role="alert" className="mt-2 text-sm text-rouge-500">
                    {erreur}
                  </p>
                )}

                <div className="mt-3 flex gap-2">
                  <button
                    onClick={confirmerAnnulation}
                    disabled={chargement}
                    className="rounded-md bg-rouge-500 px-4 py-2 font-semibold text-white transition hover:bg-rouge-600 disabled:opacity-50"
                  >
                    {chargement ? "Envoi..." : "Confirmer l'annulation"}
                  </button>
                  <button
                    onClick={fermer}
                    disabled={chargement}
                    className="rounded-md border border-anthracite-100 px-4 py-2 font-medium text-anthracite-700 transition hover:bg-anthracite-50"
                  >
                    Retour
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}