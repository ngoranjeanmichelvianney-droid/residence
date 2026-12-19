// Les numéros sont saisis librement ("+225 07 00 00 00 00", "07.00.00.00.00"...).
// On enlève juste les séparateurs, sans deviner l'indicatif du pays.
export function normaliserTelephone(telephone) {
  if (!telephone) return "";
  const nettoye = telephone.replace(/[\s.\-()]/g, "");
  return nettoye.startsWith("00") ? `+${nettoye.slice(2)}` : nettoye;
}