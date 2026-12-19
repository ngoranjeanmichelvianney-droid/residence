const JETABLES = new Set([
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com",
  "temp-mail.org", "yopmail.com", "trashmail.com", "sharklasers.com",
  "getnada.com", "dispostable.com", "maildrop.cc", "throwawaymail.com",
  "fakeinbox.com",
]);

export const normaliserEmail = (e) => String(e || "").trim().toLowerCase();

export function emailJetable(email) {
  const domaine = normaliserEmail(email).split("@")[1];
  return !domaine || JETABLES.has(domaine);
}

export const echapperHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );