// HEURE DE PARIS. Le serveur tourne en UTC : une heure saisie (« 10:00 ») ou écrite sans dire « Paris » est décalée d'une heure l'hiver, deux l'été.
const F = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const mur = (t) => { const p = Object.fromEntries(F.formatToParts(new Date(t)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute); };   // l'horloge murale de Paris, comme si elle était en UTC

// Date « AAAA-MM-JJ » + heure « HH:MM » de Paris → instant (ms), ou null. Sans heure : 00:00 pour un début, 23:59 pour une fin (journée entière).
// Une date complète avec son fuseau (« …Z ») est déjà un instant. Heure qui existe deux fois (fin octobre) : la 1re pour un début, la 2e pour une fin.
export function instantParis(date, heure, fin) {
  const s = String(date || ""), m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return null;
  const h = String(heure || "").match(/^(\d{1,2}):(\d{2})/) || (/[T ]\d/.test(s) ? null : (fin ? [0, 23, 59] : [0, 0, 0]));
  if (!h) { const t = new Date(s).getTime(); return isNaN(t) ? null : t; }
  const voulu = Date.UTC(+m[1], +m[2] - 1, +m[3], +h[1], +h[2]); if (isNaN(voulu)) return null;
  const bons = [voulu - 7200000, voulu - 3600000].filter((t) => mur(t) === voulu);
  return bons.length ? (fin ? bons[bons.length - 1] : bons[0]) : voulu - 3600000;   // heure sautée (fin mars) : 02:30 → 03:30
}
// Le même instant, écrit pour être lu : « 31/12/2026 10:00 ».
export function quandParis(t, langue) {
  return new Intl.DateTimeFormat(langue === "en" ? "en-GB" : "fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }).format(new Date(t)).replace(",", "");
}
