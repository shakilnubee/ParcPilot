<script>/* pp-depart : UNE PAGE = UN COMPTE + UNE SOCIÉTÉ, décidés ICI une seule fois, avant tout affichage, puis FIGÉS
   (window.__fpUid, window.__fpSoc) : ni un autre onglet, ni une bascule, ni une réponse tardive ne les change.
   • Compte client : la société de SON profil. CEO : celle ouverte dans cet onglet, sinon la dernière utilisée.
   • Société inconnue = '' → rien n'est lu, affiché ni enregistré. JAMAIS de société « par défaut ».
   • La page ne démarre que si les données de CETTE société sont en mémoire ; sinon elle passe par chargement.html
     (jamais d'écran ni d'enregistrement calculé sur des listes vides ou sur celles d'un autre).
   MODÈLE UNIQUE : scripts/depart-page.inline.js, recopié par scripts/sync-depart-page.mjs (contrôle : check-bugs). */
(function(w,d,lieu){
  var TOK='sb-tzjuptlzoywjeigmyfuj-auth-token';
  var lire=function(k){try{return localStorage.getItem(k);}catch(e){return null;}};
  var ecrire=function(k,v){try{localStorage.setItem(k,v);}catch(e){}};
  var onglet=function(k,v){try{if(v===undefined)return sessionStorage.getItem(k);sessionStorage.setItem(k,v);}catch(e){}return null;};
  var json=function(s){try{return JSON.parse(s||'null');}catch(e){return null;}};
  var figer=function(k,v){Object.defineProperty(w,k,{value:v,enumerable:true});};
  var racine=lieu.pathname.indexOf('/pages/')!==-1?'../':'',page=lieu.pathname.split('/').pop();
  /* Partir : la suite de la page ne doit PAS s'exécuter (elle lirait et enregistrerait à vide). */
  var partir=function(u){d.documentElement.style.display='none';lieu.replace(u);d.write('<plaintext style="display:none">');};
  /* Efface TOUT ce que ce navigateur garde d'un compte, sauf la liste ci-dessous : la connexion, les préférences de
     l'appareil, la dernière société ouverte par le CEO (son nom seul) et la file des saisies pas encore envoyées. (On liste ce qui RESTE : une nouvelle clé est donc effacée
     d'office, sans que personne ait à y penser.) */
  figer('__fpPurger',function(){
    var vider=function(m,garde){var l=[];for(var i=0;i<m.length;i++)l.push(m.key(i));l.forEach(function(k){if(k&&!garde.test(k))m.removeItem(k);});};   /* liste prise AVANT d'effacer : sinon Chrome en sautait une au hasard */
    try{vider(localStorage,/^(sb-|pp_build$|pp_lang$|pp_resa_lang$|fp_remember_|fp_dark_mode$|fp_haptics$|fp_density$|fp_install_dismissed$|fp_tour_|fp_splash_done$|fp_last_backup$|fp_last_uid$|fp_societe$|fp_push_uid$|fp_pending_writes|auto_flotte_vehicle_overrides$)/);}catch(e){}
    try{vider(sessionStorage,/^(fp_session_alive|fp_logout_burst|fp_relances)$/);}catch(e){}
  });
  /* 1) Session. « Se souvenir de moi » décoché + navigateur rouvert → on repart de la connexion. Le témoin est un cookie
     de session, commun à tous les onglets et effacé à la fermeture du navigateur (l'ancien, propre à un onglet, déconnectait
     tout dès qu'un lien s'ouvrait dans un nouvel onglet). */
  if(lire('fp_remember_me')!=='1'&&onglet('fp_session_alive')!=='1'&&!/(^|; )fp_session=1/.test(d.cookie)){try{localStorage.removeItem(TOK);}catch(e){}}
  onglet('fp_session_alive','1');
  try{d.cookie='fp_session=1;path=/;SameSite=Lax'+(lieu.protocol==='https:'?';Secure':'');}catch(e){}
  var t=json(lire(TOK)),uid=(t&&t.access_token&&t.user&&t.user.id)||'';
  figer('__fpUid',uid);
  if(!uid){figer('__fpSoc','');partir(racine+'login.html');return;}
  /* 2) Mémoire laissée par un AUTRE compte (ou par un inconnu) : effacée avant tout affichage. */
  if((lire('fp_cache_uid')||lire('fp_last_uid'))!==uid){w.__fpPurger();try{localStorage.removeItem('fp_societe');}catch(e){}}
  ecrire('fp_cache_uid',uid);ecrire('fp_last_uid',uid);
  /* 3) Société de la page (« Mes sociétés », réservée au CEO, n'en ouvre aucune). */
  var p=json(lire('fp_profile'));if(p&&p.uid!==uid){p=null;try{localStorage.removeItem('fp_profile');}catch(e){}}
  var ceo=!!p&&p.is_admin===true&&!p.societe;
  var soc=!p?'':ceo?(onglet('fp_societe')||lire('fp_societe')||''):(p.societe||'');
  if(soc==='__all__'||page==='mes-societes.html')soc='';
  if(ceo&&soc)onglet('fp_societe',soc);   /* l'onglet garde SA société, même si une autre s'ouvre ailleurs ensuite */
  figer('__fpSoc',soc);
  /* 4) Ses données sont-elles là ? Jeton expiré → on passe aussi par chargement.html, qui le renouvelle ; une seule fois par
     minute (« fp_passe ») : horloge de l'ordinateur fausse ou connexion en panne, la page s'ouvre avec sa copie, sans boucle. */
  var R='auto_flotte_settings_'+soc,D='fp_data_cache_v4_'+soc;
  var pret=!!soc&&lire(D+'::ok')===uid&&lire(D)!==null&&lire(R+'::uid')===uid&&lire(R+'::soc')===soc&&lire(R)!==null;
  var expire=!!t.expires_at&&t.expires_at*1000<Date.now()&&navigator.onLine!==false&&!(Math.abs(Date.now()-onglet('fp_passe'))<60000);
  figer('__fpPret',pret);figer('__fpPasse',function(){onglet('fp_passe',String(Date.now()));});
  if(page==='chargement.html'||page==='mes-societes.html')return;
  if(expire||(!pret&&!(soc&&onglet('fp_sans_cache')===uid+'|'+soc)))partir(racine+'chargement.html#'+encodeURIComponent(lieu.pathname+lieu.search+lieu.hash));
})(window,document,location);</script>
