// Le guichet des réservations (fonction fp_reserver de la base), refait en JS pour la fausse base : mêmes réponses, mêmes refus.
// L'original est supabase/migrations/20261231120000_reservation_guichet.sql, essayé pour de vrai par tests/donnees/reservations-guichet.mjs.

const plaque = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), iso = (t) => new Date(t).toISOString();
const paris = (t) => { const x = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }).format(new Date(t)); return [x.slice(0, 10), x.slice(11, 16)]; };
// Heure de Paris → instant : on essaie +2 h puis +1 h, et on garde celle qui redonne la même heure à Paris.
const instant = (j, h, fin) => { const u = Date.parse(j + 'T' + h.padStart(5, '0') + ':00Z'); const bons = [7200000, 3600000].map((x) => u - x).filter((t) => paris(t).join() === [j, h.padStart(5, '0')].join()); return (fin ? bons.at(-1) : bons[0]) ?? (isNaN(u) ? null : u - 3600000); };
const soir = (j) => instant(new Date(Date.parse(String(j).slice(0, 10) + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10), '00:00');
const borne = (j, h, fin) => (!/^\d{4}-\d{2}-\d{2}/.test(j || '') ? null : /^\d{1,2}:\d{2}/.test(h || '') ? instant(j.slice(0, 10), h, fin) : /[T ]\d/.test(j) ? +new Date(j) : fin ? soir(j) : instant(j.slice(0, 10), '00:00'));
const periode = (r) => { const d = borne(r.debut, r.heureDebut), f = borne(r.fin || r.debut, r.heureFin, true); return [d, f]; };

/** reglages = { data } de la société, lignes = table reservations (snake_case), modifiées sur place. */
export function guichet(reglages, lignes, societe, type, resa, ecrire = (L) => { reglages.data.reservations = L; }) {
  if (!reglages) return { ok: false, motif: 'societe' };
  const L = Array.isArray(reglages.data.reservations) ? reglages.data.reservations : [], ancien = L.find((r) => r.id === resa.id);
  let n = resa, d, f, veh = null, im, demande = null;
  if (type === 'accepter') {
    demande = lignes.find((r) => r.id === resa.demande && r.societe === societe && !r.deleted_at);
    if (demande && demande.statut === 'confirmee' && ancien && ancien.resaId === demande.id) return { ok: true, resa: ancien };
    if (!demande || demande.statut !== 'en_attente') return { ok: false, motif: 'traitee' };
    d = +new Date(demande.debut); f = +new Date(demande.fin); veh = demande.vehicule_id; im = demande.immat || resa.vehicule;
    n = { id: resa.id, resaId: demande.id, vehicule: im, personne: demande.demandeur_nom || '', debut: paris(d)[0], heureDebut: paris(d)[1], fin: paris(f)[0], heureFin: paris(f)[1], note: 'Demande en ligne' + (demande.motif ? ' — ' + demande.motif : ''), ...(plaque(im) ? {} : { vehiculeId: veh }) };
  } else if (type === 'demande') {
    if (lignes.some((r) => r.id === resa.id)) return { ok: true };
    [d, f] = [+new Date(resa.debut), +new Date(resa.fin)]; veh = resa.vehicule_id; im = resa.immat;
  } else {
    if (type === 'modifier' && !ancien) return { ok: false, motif: 'absente' };
    n = { ...ancien, ...resa }; [d, f] = periode(n); im = n.vehicule;
  }
  if (!d || !f || f <= d) return { ok: false, motif: 'invalide' };
  const [ad, af] = ancien && plaque(ancien.vehicule) === plaque(im) && type !== 'accepter' ? periode(ancien) : [];
  if (!(ad && af && d >= ad && f <= af)) {
    const conflits = [];
    L.forEach((r) => { if (r.id === resa.id || !((plaque(im) && plaque(r.vehicule) === plaque(im)) || (veh && r.vehiculeId === veh)) || /^(refus|annul)/i.test(r.statut || '')) return; let [rd, rf] = periode(r); if (rd == null) return; if (rf == null || rf <= rd) rf = soir(r.debut); if (d < rf && f > rd) conflits.push({ type: 'reservation', id: r.id, qui: r.personne || '', debut: iso(rd), fin: iso(rf), jourDebut: !r.heureDebut, jourFin: !r.heureFin }); });
    lignes.forEach((r) => { if (r.societe !== societe || r.deleted_at || r === demande || !(r.statut === 'bloc' || (r.statut === 'en_attente' && type !== 'accepter')) || !(plaque(r.immat) === plaque(im) || (veh && r.vehicule_id === veh))) return; if (d < +new Date(r.fin) && f > +new Date(r.debut)) conflits.push({ type: r.statut === 'bloc' ? 'blocage' : 'demande', id: r.id, qui: r.demandeur_nom || '', debut: iso(r.debut), fin: iso(r.fin), jourDebut: false, jourFin: false }); });
    if (conflits.length) return { ok: false, motif: 'pris', conflits };
  }
  if (type === 'demande') { lignes.push({ ...resa, statut: 'en_attente' }); return { ok: true }; }
  if (demande) Object.assign(demande, { statut: 'confirmee', verifie: true });
  ecrire(ancien ? L.map((r) => (r === ancien ? n : r)) : [...L, n]);
  return { ok: true, resa: n };
}
