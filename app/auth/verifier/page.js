"use client";

import { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Header from "@/components/Header";

export default function VerifierPage() {
  const [envoye, setEnvoye] = useState(false);
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState("");
  const [chargement, setChargement] = useState(false);
  const [delai, setDelai] = useState(0);

  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = searchParams.get("redirect") || "/";

  useEffect(() => {
    if (delai <= 0) return;
    const t = setTimeout(() => setDelai(delai - 1), 1000);
    return () => clearTimeout(t);
  }, [delai]);

  async function envoyer() {
    setErreur("");
    setChargement(true);
    const res = await fetch("/api/verification/code/envoyer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ canal: "email" }),
    });
    const data = await res.json().catch(() => ({}));
    setChargement(false);
    if (!res.ok) return setErreur(data.message || "Impossible d'envoyer le code.");
    if (data.deja_verifie) {
      router.push(redirect);
      router.refresh();
      return;
    }
    setEnvoye(true);
    setDelai(60);
  }

  async function valider(e) {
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
    if (!res.ok) return setErreur(data.message || "Code invalide.");

    fetch("/api/notifications/bienvenue", { method: "POST" }).catch(() => {});
    router.push(redirect);
    router.refresh();
  }

  return (
    <>
      <Header />
      <div className="max-w-md mx-auto px-4 py-16">
        <h1 className="text-2xl font-bold text-anthracite-800 mb-2">
          Confirmez votre email
        </h1>

        {!envoye ? (
          <>
            <p className="text-sm text-anthracite-400 mb-6">
              Nous allons envoyer un code à 6 chiffres à l&apos;adresse email de votre compte.
            </p>
            {erreur && <p className="text-rouge-500 text-sm mb-4">{erreur}</p>}
            <button
              type="button"
              onClick={envoyer}
              disabled={chargement}
              className="w-full bg-bleu-600 hover:bg-bleu-700 text-white font-semibold py-2.5 rounded-md transition disabled:opacity-50"
            >
              {chargement ? "Envoi..." : "Recevoir mon code"}
            </button>
          </>
        ) : (
          <>
            <p className="text-sm text-anthracite-400 mb-6">
              Code envoyé. Pensez à vérifier vos spams.
            </p>
            <form onSubmit={valider} className="space-y-4">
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
            <p className="text-sm text-anthracite-400 mt-6 text-center">
              {delai > 0 ? (
                <span>Renvoyer dans {delai}s</span>
              ) : (
                <button
                  type="button"
                  onClick={envoyer}
                  className="text-bleu-600 font-medium hover:underline"
                >
                  Renvoyer le code
                </button>
              )}
            </p>
          </>
        )}
      </div>
    </>
  );
}