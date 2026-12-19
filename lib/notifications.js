// SMS désactivés pour l'instant : les fonctions existent (les appels ne cassent pas)
// mais n'envoient rien.

export async function sendReservationConfirmation(phone, residenceName) {
  return { ok: false, desactive: true };
}

export async function sendReminderNotification(phone, residenceName, date) {
  return { ok: false, desactive: true };
}