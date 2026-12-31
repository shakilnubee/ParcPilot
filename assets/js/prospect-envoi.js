/* Envoi du formulaire PUBLIC « Être recontacté » (index.html, login.html) — source unique.
   La demande part toujours comme celle d'un VISITEUR : un client à part, sans session. Avec le client de la page, un
   navigateur déjà connecté envoyait la demande au nom du compte, et la base la refusait (dépôt réservé aux visiteurs).
   Rend { ok: true } ou { message } : une phrase à afficher, jamais le texte technique de la base. */
(function () {
  var CONTACT = 'jis.nubee@gmail.com', client = null;
  function visiteur() {
    if (!client) client = window.supabase.createClient('https://tzjuptlzoywjeigmyfuj.supabase.co', 'sb_publishable_KC3TZ1zda-ja-0wkyjHUlg_aKohD6tq',
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'pp-visiteur' } });
    return client;
  }
  window.PP_PROSPECT = {
    envoyer: async function (rec) {
      var e;
      try { e = (await visiteur().from('prospects').insert(rec)).error; } catch (x) { e = x; }
      if (!e) return { ok: true };
      try { console.warn('[prospect]', e); } catch (x) {}
      // 23514 : phrases écrites pour le visiteur par la base (« Trop de demandes récentes… »), sauf le texte d'une contrainte.
      var clair = e.code === '23514' && !/violates|relation/i.test(e.message) ? e.message : 'La demande n\'est pas partie. Merci de réessayer dans un instant.';
      return { message: clair + ' Autre solution : écrire à ' + CONTACT + '.' };
    },
    /** Champ piège rempli : robot, ou remplissage automatique du navigateur. Rien n'est envoyé, mais on le DIT (jamais un faux « envoyé »). */
    piege: function (champ) { if (!champ || !champ.value) return ''; champ.value = ''; return 'La demande n\'est pas encore partie : merci de cliquer une seconde fois sur « Envoyer ma demande ».'; },
    /** Le message est en haut de la fenêtre, le bouton en bas : on l'amène sous les yeux. */
    montrer: function (el) { try { el.scrollIntoView({ block: 'center' }); } catch (x) {} }
  };
})();
