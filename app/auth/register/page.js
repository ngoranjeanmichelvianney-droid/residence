"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Header from "@/components/Header";
import { Eye, EyeOff } from "lucide-react";

const TAILLE_MAX_PIECE = 5 * 1024 * 1024; // 5 Mo
const TYPES_PIECE = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

function telephoneVersEmailTechnique(telephone) {
  const nettoye = telephone.replace(/[^0-9]/g, "");
  return `${nettoye}@homtesti.local`;
}

function erreurFichier(fichier, nomPiece) {
  if (!fichier) return `La pièce d'identité (${nomPiece}) est obligatoire.`;
  if (!TYPES_PIECE.includes(fichier.type)) {
    return `Pièce d'identité (${nomPiece}) : formats acceptés JPG, PNG, WEBP ou PDF.`;
  }
  if (fichier.size > TAILLE_MAX_PIECE) {
    return `Pièce d'identité (${nomPiece}) : fichier trop lourd (5 Mo maximum).`;
  }
  return null;
}

export default function RegisterPage() {
  const [nom, setNom] = useState("");
  const [telephone, setTelephone] = useState("");
  const [emailContact, setEmailContact] = useState("");
  const [password, setPassword] = useState("");
  const [confirmationPassword, setConfirmationPassword] = useState("");
  const [afficherPassword, setAfficherPassword] = useState(false);
  const [afficherConfirmation, setAfficherConfirmation] = useState(false);
  const [pieceRecto, setPieceRecto] = useState(null);
  const [pieceVerso, setPieceVerso] = useState(null);
  const [cguAcceptees, setCguAcceptees] = useState(false);
  const [erreur, setErreur] = useState("");
  const [succes, setSucces] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [etapeChargement, setEtapeChargement] = useState("");

  const [etape, setEtape] = useState("formulaire");
  const [code, setCode] = useState("");
  const [delaiRenvoi, setDelaiRenvoi] = useState(0);

  const router = useRouter();
  const searchParams = useSearchParams();
  const typeProprietaire = searchParams.get("type") === "proprietaire";
  const redirect = searchParams.get("redirect") || "/";

  useEffect(() => {
    if (delaiRenvoi <= 0) return;
    const timer = setTimeout(() => setDelaiRenvoi(delaiRenvoi - 1), 1000);
    return () => clearTimeout(timer);
  }, [delaiRenvoi]);

  async function envoyerCode() {
    const res = await fetch("/api/verification/code/envoyer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ canal: "email" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.message || "Impossible d'envoyer le code.");
    }
    setDelaiRenvoi(60);
  }

  // Supprime le compte tout juste créé (route serveur) pour libérer le numéro
  async function annulerInscription(supabase) {
    try {
      await fetch("/api/inscription/annuler", { method: "POST" });
    } catch (err) {
      console.error("Annulation de l'inscription impossible :", err);
    }
    await supabase.auth.signOut().catch(() => {});
  }

  async function handleRegister(e) {
    e.preventDefault();
    setErreur("");

    if (password !== confirmationPassword) {
      setErreur("Les mots de passe ne correspondent pas.");
      return;
    }

    if (!cguAcceptees) {
      setErreur("Vous devez accepter les conditions générales pour continuer.");
      return;
    }

    // Vérification des fichiers AVANT de créer le compte
    if (typeProprietaire) {
      const e1 = erreurFichier(pieceRecto, "recto");
      const e2 = erreurFichier(pieceVerso, "verso");
      if (e1 || e2) {
        setErreur(e1 || e2);
        return;
      }
    }

    setChargement(true);
    setEtapeChargement("Création du compte...");

    const supabase = createClient();
    const emailTechnique = telephoneVersEmailTechnique(telephone);

    const { data: authData, error: authError } = await supabase.auth.signUp({
      email: emailTechnique,
      password,
    });

    if (authError) {
      setErreur(
        authError.message.includes("already registered")
          ? "Ce numéro de téléphone est déjà utilisé."
          : authError.message
      );
      setChargement(false);
      return;
    }

    // À partir d'ici, tout échec annule le compte pour pouvoir recommencer.
    async function echec(message) {
      await annulerInscription(supabase);
      setErreur(message + " Votre inscription a été annulée, vous pouvez recommencer.");
      setChargement(false);
    }

    const maintenant = new Date().toISOString();
    const emailAEnvoyer = emailContact.trim();

    if (typeProprietaire) {
      const extRecto = pieceRecto.name.split(".").pop();
      const extVerso = pieceVerso.name.split(".").pop();
      const cheminRecto = `${authData.user.id}/piece-recto.${extRecto}`;
      const cheminVerso = `${authData.user.id}/piece-verso.${extVerso}`;

      setEtapeChargement("Envoi de la pièce d'identité...");

      const { error: uploadRectoError } = await supabase.storage
        .from("pieces-identite")
        .upload(cheminRecto, pieceRecto, { upsert: true });
      if (uploadRectoError) {
        return echec("Erreur lors de l'envoi du recto : " + uploadRectoError.message + ".");
      }

      const { error: uploadVersoError } = await supabase.storage
        .from("pieces-identite")
        .upload(cheminVerso, pieceVerso, { upsert: true });
      if (uploadVersoError) {
        return echec("Erreur lors de l'envoi du verso : " + uploadVersoError.message + ".");
      }

      setEtapeChargement("Finalisation...");

      const { error: profilError } = await supabase.from("proprietaires").insert({
        auth_id: authData.user.id,
        nom,
        telephone,
        email: emailAEnvoyer,
        piece_identite_recto_path: cheminRecto,
        piece_identite_verso_path: cheminVerso,
        piece_identite_ocr_valide: null,
        cgu_accepted_at: maintenant,
      });
      if (profilError) {
        return echec("Erreur lors de la création du profil : " + profilError.message + ".");
      }
    } else {
      const { error: clientError } = await supabase.from("clients").insert({
        auth_id: authData.user.id,
        nom,
        telephone,
        email: emailAEnvoyer,
        cgu_accepted_at: maintenant,
      });
      if (clientError) {
        return echec("Erreur lors de la création du profil : " + clientError.message + ".");
      }
    }

    // Le code part par email. Si l'envoi échoue, le compte est annulé.
    setEtapeChargement("Envoi du code par email...");
    try {
      await envoyerCode();
    } catch (err) {
      return echec(err.message);
    }

    // Envoi réussi : OCR de la pièce en arrière-plan (propriétaires), puis écran du code.
    if (typeProprietaire) {
      fetch("/api/verification/piece-identite", { method: "POST" }).catch((err) =>
        console.error("Erreur OCR arrière-plan :", err)
      );
    }

    setChargement(false);
    setEtape("code");
  }

  async function handleValiderCode(e) {
    e.preventDefault();
    setErreur("");
    setChargement(true);

    const res = await fetch("/api/verification/code/valider", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const data = await res.json().catch(() => ({}));

    setChargement(false);

    if (!res.ok) {
      setErreur(data.message || "Code invalide.");
      return;
    }

    // La route lit l'email et le nom en base : rien n'est envoyé depuis le navigateur.
    fetch("/api/notifications/bienvenue", { method: "POST" }).catch((err) =>
      console.error("Erreur email bienvenue :", err)
    );

    if (typeProprietaire) {
      setSucces(true);
      return;
    }

    router.push(redirect);
    router.refresh();
  }

  async function handleRenvoyer() {
    setErreur("");
    try {
      await envoyerCode();
    } catch (err) {
      setErreur(err.message);
    }
  }

  if (succes) {
    return (
      <>
        <Header />
        <div className="max-w-md mx-auto px-4 py-16 text-center">
          <div className="bg-jaune-50 border border-jaune-300 rounded-lg p-6">
            <h1 className="text-xl font-bold text-anthracite-800 mb-2">
              Inscription reçue !
            </h1>
            <p className="text-anthracite-600 text-sm">
              Votre compte propriétaire est en attente de validation par
              l&apos;administrateur. Vous recevrez un accès dès que votre
              compte sera activé.
            </p>
          </div>
        </div>
      </>
    );
  }

  if (etape === "code") {
    return (
      <>
        <Header />
        <div className="max-w-md mx-auto px-4 py-16">
          <h1 className="text-2xl font-bold text-anthracite-800 mb-2">
            Saisissez votre code
          </h1>
          <p className="text-sm text-anthracite-400 mb-6">
            Nous avons envoyé un code à 6 chiffres par email à{" "}
            <span className="font-medium text-anthracite-600">
              {emailContact.trim()}
            </span>
            .
          </p>

          <form onSubmit={handleValiderCode} className="space-y-4">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className="w-full border border-anthracite-100 rounded-md px-3 py-3 text-center text-2xl tracking-[0.5em] focus:outline-none focus:ring-2 focus:ring-bleu-500"
            />

            {erreur && <p className="text-rouge-500 text-sm">{erreur}</p>}

            <button
              type="submit"
              disabled={chargement || code.length !== 6}
              className="w-full bg-bleu-600 hover:bg-bleu-700 text-white font-semibold py-2.5 rounded-md transition disabled:opacity-50"
            >
              {chargement ? "Vérification..." : "Confirmer"}
            </button>
          </form>

          <div className="text-sm text-anthracite-400 mt-6 text-center space-y-2">
            <p>
              Vous n&apos;avez rien reçu ?{" "}
              {delaiRenvoi > 0 ? (
                <span>Renvoyer dans {delaiRenvoi}s</span>
              ) : (
                <button
                  type="button"
                  onClick={handleRenvoyer}
                  className="text-bleu-600 font-medium hover:underline"
                >
                  Renvoyer le code
                </button>
              )}
            </p>
            <p>Pensez à vérifier vos spams.</p>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Header />
      <div className="max-w-md mx-auto px-4 py-16">
        <h1 className="text-2xl font-bold text-anthracite-800 mb-2">
          {typeProprietaire ? "Devenir partenaire" : "Créer un compte"}
        </h1>
        <p className="text-sm text-anthracite-400 mb-6">
          {typeProprietaire
            ? "Inscrivez-vous pour proposer vos résidences sur la plateforme. Votre compte sera activé après validation."
            : "Créez votre compte pour réserver et suivre vos demandes."}
        </p>

        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-anthracite-600 mb-1">
              Nom complet
            </label>
            <input
              type="text"
              required
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              className="w-full border border-anthracite-100 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-bleu-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-anthracite-600 mb-1">
              Téléphone
            </label>
            <input
              type="tel"
              required
              placeholder="+225 XX XX XX XX XX"
              value={telephone}
              onChange={(e) => setTelephone(e.target.value)}
              className="w-full border border-anthracite-100 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-bleu-500"
            />
            <p className="text-xs text-anthracite-400 mt-1">
              Ce numéro sert d&apos;identifiant pour vous connecter.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-anthracite-600 mb-1">
              Email
            </label>
            <input
              type="email"
              required
              placeholder="votre@gmail.com"
              value={emailContact}
              onChange={(e) => setEmailContact(e.target.value)}
              className="w-full border border-anthracite-100 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-bleu-500"
            />
            <p className="text-xs text-anthracite-400 mt-1">
              Un code de vérification sera envoyé à cette adresse. Vous y recevrez aussi vos confirmations et reçus.
            </p>
          </div>

          {typeProprietaire && (
            <>
              <div>
                <label className="block text-sm font-medium text-anthracite-600 mb-1">
                  Pièce d&apos;identité — recto
                </label>
                <input
                  type="file"
                  required
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => setPieceRecto(e.target.files[0] || null)}
                  className="w-full border border-anthracite-100 rounded-md px-3 py-2 text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-bleu-50 file:text-bleu-600 file:text-sm file:font-medium"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-anthracite-600 mb-1">
                  Pièce d&apos;identité — verso
                </label>
                <input
                  type="file"
                  required
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => setPieceVerso(e.target.files[0] || null)}
                  className="w-full border border-anthracite-100 rounded-md px-3 py-2 text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-bleu-50 file:text-bleu-600 file:text-sm file:font-medium"
                />
                <p className="text-xs text-anthracite-400 mt-1">
                  CNI, passeport ou carte de séjour (JPG, PNG, WEBP ou PDF, 5 Mo maximum). Nécessaire pour la validation de votre compte.
                </p>
              </div>
            </>
          )}

          <div>
            <label className="block text-sm font-medium text-anthracite-600 mb-1">
              Mot de passe
            </label>
            <div className="relative">
              <input
                type={afficherPassword ? "text" : "password"}
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border border-anthracite-100 rounded-md px-3 py-2 pr-10 focus:outline-none focus:ring-2 focus:ring-bleu-500"
              />
              <button
                type="button"
                onClick={() => setAfficherPassword(!afficherPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-anthracite-400 hover:text-anthracite-600"
                tabIndex={-1}
              >
                {afficherPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <p className="text-xs text-anthracite-400 mt-1">8 caractères minimum.</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-anthracite-600 mb-1">
              Confirmer le mot de passe
            </label>
            <div className="relative">
              <input
                type={afficherConfirmation ? "text" : "password"}
                required
                minLength={8}
                value={confirmationPassword}
                onChange={(e) => setConfirmationPassword(e.target.value)}
                className="w-full border border-anthracite-100 rounded-md px-3 py-2 pr-10 focus:outline-none focus:ring-2 focus:ring-bleu-500"
              />
              <button
                type="button"
                onClick={() => setAfficherConfirmation(!afficherConfirmation)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-anthracite-400 hover:text-anthracite-600"
                tabIndex={-1}
              >
                {afficherConfirmation ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <label className="flex items-start gap-2 text-sm text-anthracite-600">
            <input
              type="checkbox"
              required
              checked={cguAcceptees}
              onChange={(e) => setCguAcceptees(e.target.checked)}
              className="mt-1"
            />
            <span>
              J&apos;ai lu et j&apos;accepte les{" "}
              <Link href="/conditions" target="_blank" className="text-bleu-600 hover:underline">
                conditions générales d&apos;utilisation
              </Link>
              .
            </span>
          </label>

          {erreur && <p className="text-rouge-500 text-sm">{erreur}</p>}

          <button
            type="submit"
            disabled={chargement}
            className="w-full bg-bleu-600 hover:bg-bleu-700 text-white font-semibold py-2.5 rounded-md transition disabled:opacity-50"
          >
            {chargement ? etapeChargement || "Inscription..." : "S'inscrire"}
          </button>
        </form>

        <p className="text-sm text-anthracite-400 mt-6 text-center">
          Déjà un compte ?{" "}
          <a
            href={`/auth/login?redirect=${encodeURIComponent(redirect)}`}
            className="text-bleu-600 font-medium hover:underline"
          >
            Connectez-vous
          </a>
        </p>
      </div>
    </>
  );
}