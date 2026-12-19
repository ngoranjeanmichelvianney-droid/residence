// app/reservation/confirmation/[id]/page.js
import { createClient } from "@/lib/supabase/server";
import Header from "@/components/Header";
import Link from "next/link";
import { CheckCircle2, Clock, MapPin, MessageCircle, XCircle } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function ConfirmationPage({ params }) {
  const supabase = createClient();

  const { data: reservation } = await supabase
    .from("reservations")
    .select("*, residences(id, titre, adresse, proprietaires(nom)), clients(nom, email)")
    .eq("id", params.id)
    .single();

  if (!reservation) {
    return (
      <>
        <Header />
        <div className="max-w-md mx-auto px-4 py-24 text-center">
          <p className="text-anthracite-600">Réservation introuvable.</p>
          <Link href="/" className="text-bleu-600 hover:underline text-sm mt-4 inline-block">
            Retour à l&apos;accueil
          </Link>
        </div>
      </>
    );
  }

  const residence = reservation.residences;
  const proprietaireNom = residence?.proprietaires?.nom;

  const refusee = reservation.statut === "refusee";
  const confirmee =
    reservation.statut === "confirmee" || reservation.statut === "terminee";
  const enAttente = !refusee && !confirmee;

  return (
    <>
      <Header />
      <div className="max-w-lg mx-auto px-4 py-16">
        {confirmee ? (
          <div className="text-center mb-8">
            <div className="w-16 h-16 bg-bleu-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 size={32} className="text-bleu-600" />
            </div>
            <h1 className="text-xl font-bold text-anthracite-800 mb-1">
              Réservation confirmée !
            </h1>
            <p className="text-sm text-anthracite-500">
              Le propriétaire a validé votre demande. Vous réglerez le séjour sur place,
              à votre arrivée.
            </p>
          </div>
        ) : refusee ? (
          <div className="text-center mb-8">
            <div className="w-16 h-16 bg-rouge-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <XCircle size={32} className="text-rouge-500" />
            </div>
            <h1 className="text-xl font-bold text-anthracite-800 mb-1">
              Demande non retenue
            </h1>
            <p className="text-sm text-anthracite-500">
              Le propriétaire n&apos;a pas pu retenir votre demande. Vous pouvez consulter
              d&apos;autres résidences.
            </p>
            <Link
              href="/residences"
              className="inline-block mt-4 bg-bleu-600 hover:bg-bleu-700 text-white font-semibold px-4 py-2 rounded-md transition"
            >
              Voir les résidences
            </Link>
          </div>
        ) : (
          <div className="text-center mb-8">
            <div className="w-16 h-16 bg-jaune-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <Clock size={32} className="text-jaune-500" />
            </div>
            <h1 className="text-xl font-bold text-anthracite-800 mb-1">
              Demande envoyée !
            </h1>
            <p className="text-sm text-anthracite-500">
              Le propriétaire a été prévenu. Vous recevrez un email dès qu&apos;il aura
              validé votre demande. Le paiement se fera sur place.
            </p>
          </div>
        )}

        <div className="bg-white border border-anthracite-100 rounded-xl p-5 space-y-3">
          <div>
            <p className="font-bold text-anthracite-800">{residence?.titre}</p>
            <div className="flex items-center gap-1 text-sm text-anthracite-400 mt-1">
              <MapPin size={14} />
              <span>{residence?.adresse}</span>
            </div>
          </div>

          <div className="border-t border-anthracite-100 pt-3 text-sm text-anthracite-600">
            <p>
              Du{" "}
              <strong>
                {new Date(reservation.date_arrivee).toLocaleDateString("fr-FR")}
              </strong>{" "}
              au{" "}
              <strong>
                {new Date(reservation.date_depart).toLocaleDateString("fr-FR")}
              </strong>
            </p>
            <p className="mt-1">
              Montant à payer sur place :{" "}
              <strong className="text-bleu-600">
                {Number(reservation.montant ?? 0).toLocaleString("fr-FR")} FCFA
              </strong>
            </p>
          </div>

          {!refusee && (
            <div className="border-t border-anthracite-100 pt-3">
              <p className="text-xs text-anthracite-500 mb-2">
                Pour toute question sur votre arrivée, contactez
                {proprietaireNom ? ` ${proprietaireNom}` : " le propriétaire"} directement
                via la messagerie HomTesti.
              </p>
              <ContacterProprietaireBouton residenceId={residence?.id} />
            </div>
          )}
        </div>

        <Link
          href="/"
          className="block text-center text-bleu-600 hover:underline text-sm mt-6"
        >
          Retour à l&apos;accueil
        </Link>
      </div>
    </>
  );
}

function ContacterProprietaireBouton({ residenceId }) {
  return (
    <a
      href={`/api/messages/conversation/creer-et-rediriger?residenceId=${residenceId}`}
      className="flex items-center justify-center gap-2 w-full bg-bleu-600 hover:bg-bleu-700 text-white font-semibold py-2.5 rounded-md transition"
    >
      <MessageCircle size={18} />
      Contacter le propriétaire
    </a>
  );
}