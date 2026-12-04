<script>/* Sidebar : affiche la barre DANS SON ÉTAT FINAL avant le 1er affichage (sinon elle « saute » quand
   app.js la réorganise). MODÈLE UNIQUE : scripts/sidebar-prerender.inline.js, recopié tel quel dans chaque
   page par scripts/sync-sidebar-prerender.mjs (check-bugs vérifie que les copies sont identiques).
   1) Menu : reprend la dernière version construite par app.js (FP.saveNavSnapshot, même compte/société/
      rôle) et garde le HTML d'origine dans window.__fpNavOrig : app.js le remet au DOMContentLoaded et
      reconstruit le menu comme d'habitude (seule source), dans la même tâche → rien ne bouge à l'écran. Sans copie (1re visite),
      seule la barre de recherche est posée et l'ordre vient du CSS (styles.css).
   2) Onglet actif + sous-menu de la page déplié.
   3) Bouton « Retour » : décide tout de suite s'il y en aura un (même règle que FP.injectBackButton) pour
      que le CSS lui réserve sa place → le titre ne descend plus quand il apparaît. Autonome (localStorage). */
(function(){try{
  var sb=document.querySelector('.fp-sidebar');if(!sb)return;var nav=sb.querySelector('nav');if(!nav)return;
  var ls=function(k){try{return localStorage.getItem(k);}catch(e){return null;}};
  var soc=ls('fp_societe')||'PXP';if(soc==='__all__')soc='PXP';
  var s={};try{var raw=ls('auto_flotte_settings_'+soc);if(raw==null&&soc==='PXP')raw=ls('auto_flotte_settings');s=raw?(JSON.parse(raw)||{}):{};}catch(e){}
  if(!sb.querySelector('.fp-global-search')){
    var w=document.createElement('div');w.className='fp-global-search';
    w.innerHTML='<div style="position: relative"><span style="position:absolute; left:.65rem; top:50%; transform:translateY(-50%); color:rgba(255,255,255,.5); font-size:.85rem">\u{1F50D}</span><input type="text" class="fp-search-input" placeholder="Rechercher..." /></div><div class="fp-search-results"></div>';
    sb.insertBefore(w,nav);
  }
  var snap=null;try{snap=JSON.parse(ls('fp_nav_snap')||'null');}catch(e){}
  var key=(ls('fp_last_uid')||'')+'|'+(ls('fp_societe')||'PXP')+'|'+(ls('fp_profile')||'');
  if(snap&&snap.k===key&&typeof snap.html==='string'&&snap.html){
    window.__fpNavOrig=nav.innerHTML;nav.innerHTML=snap.html;
    if(snap.dark&&!sb.querySelector('.fp-dark-toggle')){var lg=sb.querySelector('.fp-logo');if(lg)lg.insertAdjacentHTML('afterend',snap.dark);}
  }else{
    var lb=s.sidebarLabels||{};
    [].slice.call(nav.querySelectorAll('a[data-nav]')).forEach(function(a){var t=lb[a.dataset.nav];if(!t)return;
      for(var i=0;i<a.childNodes.length;i++){var n=a.childNodes[i];if(n.nodeType===3&&n.textContent.trim()){n.textContent=' '+t;break;}}});
  }
  var file=location.pathname.split('/').pop()||'index.html';var page=file.replace(/\.html$/,'');
  [].slice.call(nav.querySelectorAll('a[data-nav]')).forEach(function(a){a.classList.toggle('active',(a.dataset.nav||'').replace(/\.html$/,'')===page);});
  var cur=nav.querySelector('a[data-nav="'+file+'"]'),box=cur&&cur.nextElementSibling;
  if(box&&box.classList&&box.classList.contains('fp-subnav')){
    box.classList.add('open');cur.classList.add('sub-open');
    var tab='';try{tab=new URLSearchParams(location.search).get('tab')||'';}catch(e){}
    if(!tab){try{tab=((s.lastTab||{})[page])||'';}catch(e){}}
    [].slice.call(box.querySelectorAll('.fp-subnav-item')).forEach(function(a){a.classList.toggle('active',a.dataset.subtab===tab);});
  }
  var back='0';
  try{if(!/dashboard|index|login|brochure|prix|logos|carte|avis|ecran|demo/i.test(location.pathname)){var r=document.referrer?new URL(document.referrer):null;if(r&&r.host===location.host&&r.pathname!==location.pathname)back='1';}}catch(e){}
  document.documentElement.setAttribute('data-fp-back',back);
}catch(e){}})();</script>
