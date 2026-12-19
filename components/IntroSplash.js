"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";

const DUREE_AVANT_FERMETURE = 2200; // ms

export default function IntroSplash() {
  const [visible, setVisible] = useState(null); // null = pas encore déterminé
  const [enSortie, setEnSortie] = useState(false);
  const [attenteClic, setAttenteClic] = useState(false);
  const audioRef = useRef(null);
  const ferme = useRef(false);

  function fermerIntro() {
    if (ferme.current) return;
    ferme.current = true;
    setEnSortie(true);
    try {
      sessionStorage.setItem("introVue", "1");
    } catch {}
    setTimeout(() => setVisible(false), 600); // laisse le temps au fondu
  }

  // 1. L'intro a-t-elle déjà été vue pendant cette session ?
  useEffect(() => {
    let dejaVu = false;
    try {
      dejaVu = !!sessionStorage.getItem("introVue");
    } catch {}
    setVisible(!dejaVu);
  }, []);

  // 2. Une fois l'intro affichée (l'<audio> existe), on tente le son
  useEffect(() => {
    if (visible !== true) return;

    let timer;
    const lecture = audioRef.current?.play();

    if (lecture && typeof lecture.then === "function") {
      lecture
        .then(() => {
          timer = setTimeout(fermerIntro, DUREE_AVANT_FERMETURE);
        })
        .catch(() => {
          // Son bloqué par le navigateur : on attend un toucher
          setAttenteClic(true);
        });
    } else {
      timer = setTimeout(fermerIntro, DUREE_AVANT_FERMETURE);
    }

    return () => clearTimeout(timer);
  }, [visible]);

  function auClic() {
    const audio = audioRef.current;
    if (audio && audio.paused) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
    }
    // Laisse le temps d'entendre le son avant de fermer
    setTimeout(fermerIntro, attenteClic ? 1200 : 0);
  }

  if (visible !== true) return null;

  return (
    <div
      onClick={auClic}
      className={`fixed inset-0 z-[9999] bg-bleu-600 flex items-center justify-center cursor-pointer ${
        enSortie ? "intro-overlay-sortie" : ""
      }`}
    >
      <audio ref={audioRef} src="/sounds/intro-ding.mp3" preload="auto" />

      <div className="relative overflow-hidden">
        <div className="intro-logo relative w-28 h-28 rounded-2xl overflow-hidden bg-white shadow-2xl">
          <Image
            src="/images/L1.jpeg"
            alt="Les Résidences Testi"
            fill
            sizes="112px"
            className="object-contain p-3"
            priority
          />
          <div className="intro-shine absolute inset-0 w-1/3 bg-white/40 blur-sm" />
        </div>
      </div>

      {attenteClic && !enSortie && (
        <p className="absolute bottom-16 text-white/80 text-sm animate-pulse">
          Touchez pour entrer
        </p>
      )}
    </div>
  );
}