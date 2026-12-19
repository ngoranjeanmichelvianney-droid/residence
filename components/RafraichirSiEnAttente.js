"use client";

// components/RafraichirSiEnAttente.jsx
// Rafraîchit la page toutes les 3 secondes (20 fois max, soit 1 minute) pour
// afficher la confirmation dès que le webhook GeniusPay a validé le paiement.
// Il n'est affiché que tant que le paiement est en attente.

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function RafraichirSiEnAttente({ intervalleMs = 3000, tentativesMax = 20 }) {
  const router = useRouter();

  useEffect(() => {
    let tentatives = 0;
    const id = setInterval(() => {
      tentatives += 1;
      router.refresh();
      if (tentatives >= tentativesMax) clearInterval(id);
    }, intervalleMs);

    return () => clearInterval(id);
  }, [router, intervalleMs, tentativesMax]);

  return null;
}