import { NextResponse } from "next/server";
import { createWorker } from "tesseract.js";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/codeVerification";

export const runtime = "nodejs";
export const maxDuration = 60; // l'OCR peut dépasser le délai par défaut

const MOTIFS_CNI = [
  /R[ÉE]PUBLIQUE.{0,20}C[ÔO]TE.{0,5}D.{0,3}IVOIRE/i,
  /CARTE NATIONALE D.{0,2}IDENTIT[ÉE]/i,
  /NATIONAL IDENTITY CARD/i,
  /PASSEPORT/i,
];

// Indicateur faible : un simple numéro de 6 chiffres suffit. La validation
// finale reste celle de l'administrateur.
const MOTIF_NUMERO = /[A-Z]{0,3}\d{6,}/;

export async function POST() {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ message: "Non connecté" }, { status: 401 });
    }

    // Le propriétaire est retrouvé par la session, jamais par un identifiant du navigateur
    const { data: proprio } = await supabaseAdmin
      .from("proprietaires")
      .select("id, piece_identite_recto_path, piece_identite_ocr_valide, piece_identite_ocr_texte")
      .eq("auth_id", user.id)
      .maybeSingle();

    if (!proprio) {
      return NextResponse.json({ message: "Profil propriétaire introuvable" }, { status: 404 });
    }
    if (!proprio.piece_identite_recto_path) {
      return NextResponse.json({ message: "Aucune pièce d'identité enregistrée" }, { status: 400 });
    }

    // Déjà traité : on ne relance pas l'OCR
    if (proprio.piece_identite_ocr_valide !== null || proprio.piece_identite_ocr_texte) {
      return NextResponse.json({ ok: true, deja_traite: true });
    }

    // URL signée générée côté serveur, à partir du chemin enregistré en base
    const { data: signee, error: signeeErr } = await supabaseAdmin.storage
      .from("pieces-identite")
      .createSignedUrl(proprio.piece_identite_recto_path, 120);

    let valide = null; // null = à vérifier manuellement par l'admin
    let texteDetecte = "Vérification automatique indisponible.";

    if (signeeErr || !signee?.signedUrl) {
      console.error("URL signée impossible :", signeeErr);
    } else {
      let worker;
      try {
        worker = await createWorker("fra");
        const { data: { text } } = await worker.recognize(signee.signedUrl);

        const texteNettoye = text.replace(/\s+/g, " ").trim();
        valide =
          MOTIFS_CNI.some((regex) => regex.test(texteNettoye)) ||
          MOTIF_NUMERO.test(texteNettoye);
        texteDetecte = texteNettoye.slice(0, 500);
      } catch (ocrErr) {
        // Échec technique (ex. PDF, délai dépassé) : on ne valide PAS, l'admin tranchera
        console.error("Erreur OCR pièce d'identité :", ocrErr);
      } finally {
        if (worker) await worker.terminate().catch(() => {});
      }
    }

    await supabaseAdmin
      .from("proprietaires")
      .update({
        piece_identite_ocr_valide: valide,
        piece_identite_ocr_texte: texteDetecte,
      })
      .eq("id", proprio.id);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Erreur route vérification pièce d'identité :", err);
    return NextResponse.json({ message: "Erreur serveur" }, { status: 500 });
  }
}