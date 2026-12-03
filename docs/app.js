(function () {
  'use strict';

  /* ---------- État ---------- */
  var S = { jeton: null, etat: null, onglet: 'accueil', detailSemaine: null, recetteEdit: null, semaineTreso: '', archiveTreso: null, rapportAffiche: null, filtreJournal: { par: '', action: '', texte: '' } };
  try { S.jeton = sessionStorage.getItem('lumidor_jeton'); } catch (e) {}
  try { S.onglet = sessionStorage.getItem('lumidor_onglet') || 'accueil'; } catch (e) {}

  var ONGLETS = [
    { id: 'accueil',    label: 'Accueil & catalogue', droit: null },
    { id: 'recolte',    label: 'Récolte',             droit: null },
    { id: 'stock',      label: 'Stock',               droit: 'stock' },
    { id: 'ventes',     label: 'Ventes',              droit: 'ventes' },
    { id: 'commandes',  label: 'Commandes',           droit: 'commandes' },
    { id: 'depenses',   label: 'Dépenses',            droit: 'depenses' },
    { id: 'tresorerie', label: 'Trésorerie',          droit: 'finances' },
    { id: 'effectifs',  label: 'Effectifs & salaires', droit: 'effectifs' },
    { id: 'historique', label: 'Historique',          droit: 'historique' },
    { id: 'comptes',    label: 'Comptes',             droit: ['comptes', 'grades'] }
  ];

  /* ---------- Utilitaires ---------- */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  function esc(v) {
    return String(v === undefined || v === null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function argent(n) {
    var v = Number(n) || 0;
    var s = Math.abs(v).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    return (v < 0 ? '−' : '') + s + ' ' + ((S.etat || S.carte || {}).devise || 'Septimes');
  }
  function qte(n) { return (Number(n) || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 }); }
  function dateFr(d) {
    if (!d) return '';
    var p = String(d).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : d;
  }
  var ZONES_LIB = { breche: 'La Brèche', hors: 'Hors Brèche' };
  function prixZone(p, zone) { return zone === 'hors' ? (p.prixHors || p.prix) : p.prix; }
  function libPrix(p) { return p.nom + ' — Brèche ' + argent(p.prix) + ' · hors ' + argent(p.prixHors || p.prix); }
  function choixZone() {
    return '<label>Tarif<select name="zone" required><option value="">Choisir…</option>' +
      '<option value="breche">La Brèche</option><option value="hors">Hors Brèche</option></select></label>';
  }
  function badgeZone(z) { return ZONES_LIB[z] ? ' <span class="badge zone">' + ZONES_LIB[z] + '</span>' : ''; }

  function a(droit) {
    if (Array.isArray(droit)) return droit.some(a);
    return !droit || S.etat.moi.droits.indexOf(droit) >= 0;
  }
  function signe(n) { return n < 0 ? 'neg' : n > 0 ? 'pos' : ''; }
  function toast(msg, err) {
    var t = $('#toast');
    t.textContent = msg; t.className = 'toast visible' + (err ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = 'toast' + (err ? ' err' : ''); }, 3200);
  }
  function opts(liste, valeur, vide) {
    return (vide ? '<option value="">' + esc(vide) + '</option>' : '') + liste.map(function (o) {
      return '<option value="' + esc(o.id) + '"' + (o.id === valeur ? ' selected' : '') + '>' + esc(o.label) + '</option>';
    }).join('');
  }
  function lireForm(form) {
    var o = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) return;
      o[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    });
    return o;
  }

  /* ---------- Appels serveur ---------- */
  function appeler(action, payload, ok) {
    $('#vue').classList.add('chargement');
    google.script.run
      .withSuccessHandler(function (r) {
        $('#vue').classList.remove('chargement');
        if (!r.ok) {
          if (r.session) return deconnecter(r.erreur);
          toast(r.erreur, true);
          if (ok) ok(r);
          return;
        }
        S.etat = r.data;
        rendre();
        if (r.message) toast(r.message);
        if (ok) ok(r);
      })
      .withFailureHandler(function (e) {
        $('#vue').classList.remove('chargement');
        toast('Erreur : ' + (e && e.message || e), true);
        if (ok) ok({ ok: false, erreur: String(e && e.message || e) });
      })
      .api(S.jeton, action, payload || {});
  }

  /* ---------- Connexion ---------- */
  $('#form-connexion').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var f = lireForm(ev.target);
    var btn = ev.target.querySelector('button');
    btn.disabled = true; $('#erreur-connexion').textContent = '';
    google.script.run
      .withSuccessHandler(function (r) {
        btn.disabled = false;
        if (!r.ok) { $('#erreur-connexion').textContent = r.erreur; return; }
        S.jeton = r.jeton;
        try { sessionStorage.setItem('lumidor_jeton', r.jeton); } catch (e) {}
        try { localStorage.setItem('lumidor_compte', f.identifiant); } catch (e) {}
        ev.target.mdp.value = '';
        demarrer();
      })
      .withFailureHandler(function (e) { btn.disabled = false; $('#erreur-connexion').textContent = String(e && e.message || e); })
      .connexion(f.identifiant, f.mdp);
  });

  function chargerComptes() {
    var sel = $('#choix-compte');
    google.script.run
      .withSuccessHandler(function (liste) {
        var dernier = '';
        try { dernier = localStorage.getItem('lumidor_compte') || ''; } catch (e) {}
        sel.innerHTML = '<option value="">Choisis ton nom…</option>' + liste.map(function (c) {
          return '<option value="' + esc(c.identifiant) + '"' + (c.identifiant === dernier ? ' selected' : '') + '>' + esc(c.nom) + '</option>';
        }).join('');
      })
      .withFailureHandler(function () { sel.innerHTML = '<option value="">Impossible de charger les comptes</option>'; })
      .listeComptes();
  }

  function demarrer() {
    $('#ecran-carte').classList.add('cache');
    $('#ecran-connexion').classList.add('cache');
    $('#ecran-app').classList.remove('cache');
    $('#vue').innerHTML = '<p class="note">Chargement…</p>';
    appeler('etat');
  }

  function deconnecter(msg) {
    if (S.jeton) google.script.run.deconnexion(S.jeton);
    S.jeton = null; S.etat = null;
    try { sessionStorage.removeItem('lumidor_jeton'); } catch (e) {}
    $('#ecran-app').classList.add('cache');
    $('#ecran-connexion').classList.remove('cache');
    $('#erreur-connexion').textContent = msg || '';
    chargerComptes();
  }
  $('#btn-deconnexion').addEventListener('click', function () { deconnecter(); });
  $('#btn-mdp').addEventListener('click', function () {
    modale('Changer mon mot de passe', [
      { name: 'ancien', label: 'Mot de passe actuel', type: 'password' },
      { name: 'nouveau', label: 'Nouveau mot de passe (4 caractères min.)', type: 'password' }
    ], function (v, fin) { appeler('motdepasse.changer', v, fin); });
  });

  /* ---------- Modale générique ---------- */
  function modale(titre, champs, envoyer) {
    var d = $('#modale');
    $('#modale-titre').textContent = titre;
    $('#modale-erreur').textContent = '';
    $('#modale-champs').innerHTML = champs.map(function (c) {
      if (c.type === 'select') return '<label>' + esc(c.label) + '<select name="' + c.name + '">' + opts(c.options, c.value) + '</select></label>';
      if (c.type === 'brut') return c.value;
      if (c.type === 'info') return '<div class="' + (c.classe || 'note') + '">' + esc(c.value) + '</div>';
      if (c.type === 'checkbox') return '<label style="display:flex;gap:8px;align-items:center"><input style="width:auto" type="checkbox" name="' + c.name + '"' + (c.value ? ' checked' : '') + '>' + esc(c.label) + '</label>';
      return '<label>' + esc(c.label) + '<input name="' + c.name + '" type="' + (c.type || 'text') + '"' +
        (c.type === 'number' ? ' step="any"' : '') + ' value="' + esc(c.value === undefined ? '' : c.value) + '"' +
        (c.placeholder ? ' placeholder="' + esc(c.placeholder) + '"' : '') + '></label>';
    }).join('');
    var form = $('#modale-form');
    form.onsubmit = function (ev) {
      ev.preventDefault();
      var btn = $('#modale-ok'); btn.disabled = true;
      envoyer(lireForm(form), function (r) {
        btn.disabled = false;
        if (r && r.ok) d.close(); else $('#modale-erreur').textContent = (r && r.erreur) || '';
      });
    };
    $('#modale-annuler').onclick = function () { d.close(); };
    d.showModal();
  }

  function afficherCode(nom, code) {
    modale('Nouveau code de ' + nom, [
      { name: 'c', type: 'info', classe: 'code-affiche', value: code },
      { name: 'n', type: 'info', value: 'Note-le et transmets-le à ' + nom + '. Il ne sera plus jamais affiché. ' + nom + ' pourra le changer avec le bouton « Mot de passe ».' }
    ], function (v, fin) { fin({ ok: true }); });
    $('#modale-ok').textContent = 'J\'ai noté le code';
    $('#modale-annuler').classList.add('cache');
    $('#modale').addEventListener('close', function rz() {
      $('#modale-ok').textContent = 'Enregistrer'; $('#modale-annuler').classList.remove('cache');
      $('#modale').removeEventListener('close', rz);
    });
  }

  function confirmer(msg, action, payload) {
    modale(msg, [], function (v, fin) { appeler(action, payload, fin); });
    $('#modale-ok').textContent = 'Confirmer';
    $('#modale').addEventListener('close', function r() { $('#modale-ok').textContent = 'Enregistrer'; $('#modale').removeEventListener('close', r); });
  }

  /* ---------- Rendu ---------- */
  function rendre() {
    var e = S.etat;
    if (e.app) { $('#nom-app').textContent = e.app; document.title = e.app; var nc = $('#nom-app-connexion'); if (nc) nc.textContent = e.app; }
    $('#profil-nom').textContent = e.moi.nom;
    $('#profil-role').textContent = e.moi.roleLabel;
    var visibles = ONGLETS.filter(function (o) { return a(o.droit); });
    if (!visibles.some(function (o) { return o.id === S.onglet; })) S.onglet = 'accueil';
    $('#onglets').innerHTML = visibles.map(function (o) {
      return '<button data-onglet="' + o.id + '" class="' + (o.id === S.onglet ? 'actif' : '') + '">' + esc(o.label) + '</button>';
    }).join('');
    $('#vue').innerHTML = VUES[S.onglet]();
    brancher();
  }

  $('#onglets').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-onglet]');
    if (!b) return;
    S.onglet = b.getAttribute('data-onglet');
    S.detailSemaine = null; S.recetteEdit = null;
    try { sessionStorage.setItem('lumidor_onglet', S.onglet); } catch (e) {}
    rendre();
  });

  function tableau(entetes, lignes, vide) {
    return '<div class="tableau"><table><thead><tr>' + entetes.map(function (h) {
      return '<th' + (h.charAt(0) === '#' ? ' class="num">' + esc(h.slice(1)) : '>' + esc(h)) + '</th>';
    }).join('') + '</tr></thead><tbody>' +
      (lignes.length ? lignes.join('') : '<tr><td class="vide" colspan="' + entetes.length + '">' + esc(vide || 'Rien pour le moment.') + '</td></tr>') +
      '</tbody></table></div>';
  }

  function blocCompteurs(compteurs, titre) {
    return '<div class="carte"><h3>' + esc(titre) + '</h3>' + (compteurs && compteurs.length
      ? '<div class="compteurs">' + compteurs.map(function (c) {
          return '<div class="compteur"><div class="q">' + qte(c.quantite) + '</div><div class="n">' + esc(c.produit) + '</div><div class="m">' + argent(c.montant) + '</div></div>';
        }).join('') + '</div>'
      : '<p class="note">Aucune vente pour l\'instant.</p>') + '</div>';
  }

  var VUES = {
    accueil: function () {
      var e = S.etat, h = '';
      h += '<div class="titre-ligne"><h2>Semaine du ' + dateFr(e.semaine.debut) + '</h2>' +
        (a('finances') ? '<button class="btn" data-act="aller-treso">Voir la trésorerie →</button>' : '') + '</div>';
      if (a('finances') && e.rapport) {
        var rs = e.rapport, prec = (e.historique || [])[0], comp = '';
        if (prec) {
          var ecart = Math.round((rs.benefice - (Number(prec.benefice) || 0)) * 100) / 100;
          comp = '<div class="note">' + (ecart >= 0 ? '+' : '−') + ' ' + argent(Math.abs(ecart)) + ' vs semaine passée</div>';
        }
        h += '<div class="kpis kpis-treso" style="margin-bottom:16px">' +
          '<div class="kpi"><div class="lib">Gains</div><div class="val pos">' + argent(rs.ca) + '</div><div class="note">' + rs.nbVentes + ' vente(s)</div></div>' +
          '<div class="kpi"><div class="lib">Dépenses</div><div class="val">' + argent(rs.depensesTotal) + '</div><div class="note">loyer, achats, salaires</div></div>' +
          '<div class="kpi vedette"><div class="lib">Bénéfice net</div><div class="val ' + signe(rs.benefice) + '">' + argent(rs.benefice) + '</div>' + comp + '</div>' +
          '<div class="kpi"><div class="lib">Après taxe (' + qte(rs.taux) + ' %)</div><div class="val ' + signe(rs.net) + '">' + argent(rs.net) + '</div></div>' +
          '</div>';
      }
      if (e.compteurs) h += blocCompteurs(e.compteurs, 'Ventes de la semaine par produit');

      // Produits disponibles à la vente (actifs et en stock) + carte PDF
      var dispo = e.catalogue.filter(function (p) { return p.actif && (p.stock === undefined || Number(p.stock) > 0); })
        .sort(function (x, y) { return String(x.nom).localeCompare(String(y.nom), 'fr'); });
      var entD = ['Produit', '#Prix Brèche', '#Prix hors Brèche'];
      if (a('stock')) entD.push('#En stock');
      h += '<div class="carte"><div class="titre-ligne"><h2>Produits disponibles à la vente</h2>' +
        '<button class="btn" data-act="carte-pdf">Télécharger la carte (PDF)</button></div>' +
        tableau(entD, dispo.map(function (p) {
          return '<tr><td>' + esc(p.nom) + '</td><td class="num">' + argent(p.prix) + '</td><td class="num">' + argent(p.prixHors || p.prix) + '</td>' +
            (a('stock') ? '<td class="num">' + qte(p.stock) + '</td>' : '') + '</tr>';
        }), 'Aucun produit disponible pour le moment.') + '</div>';

      var edit = a('catalogue');
      var lignes = e.catalogue.map(function (p) {
        return '<tr class="' + (p.actif ? '' : 'inactif') + '"><td>' + esc(p.nom) + (p.actif ? '' : ' <span class="note">(retiré)</span>') + (p.ctrlVente && p.maxVente ? ' <span class="badge jour" title="Alerte au-delà de cette quantité par vente">max ' + qte(p.maxVente) + ' / vente</span>' : '') + '</td>' +
          '<td class="num">' + argent(p.prix) + '</td><td class="num">' + argent(p.prixHors || p.prix) + '</td>' +
          (a('stock') ? '<td class="num ' + (p.stock < 0 ? 'neg' : '') + '">' + qte(p.stock) + '</td>' : '') +
          (edit ? '<td class="num"><span class="groupe-btn" style="justify-content:flex-end"><button class="btn petit" data-act="prod-modif" data-id="' + p.id + '">Modifier</button>' +
            '<button class="btn petit danger" data-act="prod-suppr" data-id="' + p.id + '">Supprimer</button></span></td>' : '') + '</tr>';
      });
      var ent = ['Produit', '#Prix Brèche', '#Prix hors Brèche'];
      if (a('stock')) ent.push('#En stock');
      if (edit) ent.push('#');
      h += '<div class="carte"><h2>Catalogue</h2>' +
        (edit ? '<form id="f-produit" class="form-ligne" style="margin-bottom:14px"><label>Nouveau produit<input name="nom" required></label>' +
          '<label>Prix Brèche (' + esc(e.devise) + ')<input name="prix" type="number" step="any" min="0" required></label>' +
          '<label>Prix hors Brèche (' + esc(e.devise) + ')<input name="prixHors" type="number" step="any" min="0" placeholder="Identique si vide"></label><button class="btn primaire">Ajouter</button></form>' : '') +
        tableau(ent, lignes, 'Aucun produit dans le catalogue.') + '</div>';
      return h;
    },

    recolte: function () {
      var e = S.etat, off = S.semRecolte || 0, rec = e.recoltes || [];
      var NOMS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
      var t = new Date(e.aujourdhui + 'T12:00:00Z');
      var lundi = t.getTime() - ((t.getUTCDay() + 6) % 7) * 864e5 + off * 7 * 864e5;
      var jours = [];
      for (var i = 0; i < 7; i++) jours.push(new Date(lundi + i * 864e5).toISOString().slice(0, 10));
      var deux = function (n) { return (n < 10 ? '0' : '') + n; };
      var hm = function (m) { return deux(Math.floor(m / 60)) + 'h' + deux(m % 60); };
      var champ = function (m) { m = m % 1440; return deux(Math.floor(m / 60)) + ':' + deux(m % 60); };
      var qui = function (d, m) { return rec.filter(function (r) { return r.date === d && r.debut <= m && r.fin > m; })[0]; };
      var pre = S.recoltePre || null;
      var h = '<div class="titre-ligne"><h2>Récolte — semaine du ' + dateFr(jours[0]) + ' au ' + dateFr(jours[6]) + '</h2>' +
        '<span class="groupe-btn"><button class="btn petit" data-act="recolte-sem" data-id="-1"' + (off <= -1 ? ' disabled' : '') + '>‹ Précédente</button>' +
        (off ? '<button class="btn petit" data-act="recolte-sem" data-id="0">Cette semaine</button>' : '') +
        '<button class="btn petit" data-act="recolte-sem" data-id="1"' + (off >= 6 ? ' disabled' : '') + '>Suivante ›</button></span></div>';
      h += '<div class="carte"><h3>Je serai présent</h3><form id="f-recolte" class="form-ligne">' +
        '<label>Jour<select name="date" required>' + jours.map(function (d, k) {
          return '<option value="' + d + '"' + (d < e.aujourdhui ? ' disabled' : '') + (pre && pre.date === d ? ' selected' : '') + '>' + NOMS[k] + ' ' + dateFr(d).slice(0, 5) + '</option>';
        }).join('') + '</select></label>' +
        '<label>Début<input type="time" name="debut" step="600" required value="' + champ(pre ? pre.m : 480) + '"></label>' +
        '<label>Fin<input type="time" name="fin" step="600" required value="' + champ(pre ? Math.min(1440, pre.m + 60) : 720) + '"></label>' +
        '<button class="btn primaire">Valider ma présence</button></form>' +
        '<p class="note">Par tranches de 10 minutes (ex. 14:10 → 15:40). Une seule personne par créneau. Clique sur une zone rouge pour la présélectionner.</p></div>';
      var g = '<div class="tableau"><table><thead><tr><th></th>' + jours.map(function (d, k) {
        return '<th style="text-align:center' + (d === e.aujourdhui ? ';color:var(--miel-fonce)' : '') + '">' + NOMS[k] + '<br><span class="note">' + dateFr(d).slice(0, 5) + '</span></th>';
      }).join('') + '</tr></thead><tbody>';
      for (var n = 0; n < 24; n++) {
        g += '<tr><th style="text-align:right;white-space:nowrap;padding:2px 8px">' + deux(n) + 'h</th>';
        jours.forEach(function (d) {
          var passe = d < e.aujourdhui, seg = '', nomsH = [];
          for (var s = 0; s < 6; s++) {
            var m = n * 60 + s * 10, r = qui(d, m);
            if (r && r.debut >= n * 60 && r.debut < n * 60 + 60 && nomsH.indexOf(r.nom) < 0) nomsH.push(r.nom);
            seg += r
              ? '<span title="' + esc(r.nom) + ' : ' + hm(r.debut) + ' → ' + hm(r.fin) + '" style="flex:1;background:#3f9b4f"></span>'
              : '<span' + (passe ? '' : ' data-act="recolte-case" data-id="' + d + '|' + m + '"') + ' title="Personne · ' + hm(m) + '" style="flex:1;background:#c0392b;' + (passe ? '' : 'cursor:pointer') + '"></span>';
          }
          g += '<td style="padding:2px 4px;min-width:84px;opacity:' + (passe ? '.5' : '1') + '"><div style="position:relative;display:flex;gap:1px;height:24px;border-radius:3px;overflow:hidden">' + seg +
            (nomsH.length ? '<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font-size:.72rem;font-weight:700;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,.6);white-space:nowrap;overflow:hidden">' + esc(nomsH.join(', ')) + '</span>' : '') +
            '</div></td>';
        });
        g += '</tr>';
      }
      g += '</tbody></table></div>';
      h += '<div class="carte"><h3>Calendrier</h3><p class="note" style="margin-bottom:8px">Chaque heure est découpée en 6 tranches de 10 minutes · ' +
        '<span style="display:inline-block;width:12px;height:12px;background:#3f9b4f;vertical-align:middle;border-radius:2px"></span> quelqu\'un est présent · ' +
        '<span style="display:inline-block;width:12px;height:12px;background:#c0392b;vertical-align:middle;border-radius:2px"></span> personne</p>' + g + '</div>';
      var admin = a('comptes');
      var sem = rec.filter(function (r) { return r.date >= jours[0] && r.date <= jours[6]; })
        .sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : x.debut - y.debut; });
      h += '<div class="carte"><h3>Présences de la semaine</h3>' + tableau(['Jour', 'Horaire', 'Qui', '#'], sem.map(function (r) {
        var moiR = r.compteId === e.moi.id;
        return '<tr><td>' + NOMS[jours.indexOf(r.date)] + ' ' + dateFr(r.date) + '</td><td>' + hm(r.debut) + ' → ' + hm(r.fin) + '</td><td>' + esc(r.nom) + (moiR ? ' <span class="note">(toi)</span>' : '') + '</td>' +
          '<td class="num">' + ((moiR || admin) && r.date >= e.aujourdhui ? '<button class="btn petit danger" data-act="recolte-suppr" data-id="' + r.id + '">Retirer</button>' : '') + '</td></tr>';
      }), 'Personne n\'est encore inscrit cette semaine.') + '</div>';
      return h;
    },
    stock: function () {
      var e = S.etat, definir = a('stock.definir');
      var lignes = e.catalogue.map(function (p) {
        return '<tr class="' + (p.actif ? '' : 'inactif') + '"><td>' + esc(p.nom) + (p.actif ? '' : ' <span class="note">(hors vente)</span>') + '</td><td class="num ' + (p.stock < 0 ? 'neg' : '') + '"><strong>' + qte(p.stock) + '</strong></td>' +
          '<td><div class="stock-saisie"><input type="number" step="any" min="0" placeholder="Qté" data-qte="' + p.id + '">' +
          '<button class="btn petit" data-act="stock-plus" data-id="' + p.id + '">+ Ajouter</button>' +
          '<button class="btn petit" data-act="stock-moins" data-id="' + p.id + '">− Retirer</button>' +
          (definir ? '<button class="btn petit lien" data-act="stock-definir" data-id="' + p.id + '" title="Remplacer la quantité en stock">Définir</button>' : '') +
          '</div></td></tr>';
      });
      var mouv = (e.mouvements || []).map(function (m) {
        return '<tr><td>' + dateFr(m.date) + '</td><td>' + esc(m.produit) + '</td><td class="num ' + signe(m.delta) + '">' + (m.delta > 0 ? '+' : '') + qte(m.delta) + '</td><td>' + esc(m.motif) + '</td><td>' + esc(m.par) + '</td></tr>';
      });
      return '<div class="carte"><div class="titre-ligne"><h2>Stock</h2><p class="note">Conservé d\'une semaine à l\'autre · les ventes retirent automatiquement du stock' +
        (definir ? '' : ' · seuls le Thane et l\'Intendant peuvent fixer une quantité') + '</p></div>' +
        tableau(['Produit', '#Quantité', 'Ajouter / retirer'], lignes, 'Ajoute d\'abord des produits au catalogue.') + '</div>' +
        vueControleVente() +
        vueFabrication() +
        '<div class="carte"><h3>Derniers mouvements</h3>' + tableau(['Date', 'Produit', '#Quantité', 'Motif', 'Par'], mouv, 'Aucun mouvement cette semaine.') + '</div>';
    },

    ventes: function () {
      var e = S.etat;
      var produits = e.catalogue.filter(function (p) { return p.actif; });
      var h = '<div class="carte"><h2>Nouvelle vente</h2><form id="f-vente" class="form-ligne">' +
        '<label>Date<input name="date" type="date" value="' + e.aujourdhui + '" required></label>' +
        choixZone() +
        '<label>Produit<select name="produitId" required>' + opts(produits.map(function (p) { return { id: p.id, label: libPrix(p) }; }), '', 'Choisir…') + '</select></label>' +
        '<label>Quantité<input name="quantite" type="number" step="any" min="0" required></label>' +
        '<label>Montant obtenu (' + esc(e.devise) + ')<input name="montant" type="number" step="any" min="0" placeholder="Auto : prix du tarif × qté"></label>' +
        '<label>Acheteur<input name="acheteur" required></label>' +
        '<button class="btn primaire">Enregistrer</button></form>' +
        '<p id="alerte-max-vente" class="erreur cache" style="margin-top:10px;font-weight:700"></p></div>';
      h += blocCompteurs(e.compteurs, 'Compteur de la semaine — quantités vendues par produit');
      var suppr = a('ventes.suppr');
      var lignes = e.ventes.map(function (v) {
        return '<tr><td>' + dateFr(v.date) + '</td><td>' + esc(v.produit) + '</td><td class="num">' + qte(v.quantite) + '</td><td class="num">' + argent(v.montant) + '</td><td>' + esc(v.acheteur) + badgeZone(v.zone) + '</td><td>' + esc(v.par) + '</td>' +
          (suppr ? '<td class="num"><button class="btn petit danger" data-act="vente-suppr" data-id="' + v.id + '">Supprimer</button></td>' : '') + '</tr>';
      });
      var ent = ['Date', 'Produit', '#Qté', '#Montant', 'Acheteur', 'Saisi par'];
      if (suppr) ent.push('#');
      var total = e.ventes.reduce(function (s, v) { return s + v.montant; }, 0);
      h += '<div class="carte"><div class="titre-ligne"><h2>Ventes de la semaine</h2><strong>' + argent(total) + '</strong></div>' + tableau(ent, lignes, 'Aucune vente cette semaine.') + '</div>';
      return h;
    },

    commandes: function () {
      var e = S.etat;
      var enCours = e.commandes.filter(function (c) { return c.statut === 'En attente'; });
      var finies = e.commandes.filter(function (c) { return c.statut !== 'En attente'; }).sort(function (x, y) {
        var dx = x.livreLe || x.livrerPour, dy = y.livreLe || y.livrerPour;
        return dx < dy ? 1 : dx > dy ? -1 : (y.rang || 0) - (x.rang || 0);
      }).slice(0, 30);
      var plan = planLivraisons(enCours);
      var retard = enCours.filter(function (c) { return c.livrerPour < e.aujourdhui; }).length;
      var auj = enCours.filter(function (c) { return c.livrerPour === e.aujourdhui; }).length;
      var montant = enCours.reduce(function (s, c) { return s + c.prix; }, 0);
      var h = '<div class="carte"><h2>Nouvelle commande</h2><form id="f-commande">' +
        '<div class="form-ligne">' +
        '<label>Date de la commande<input name="date" type="date" value="' + e.aujourdhui + '" required></label>' +
        '<label>Nom du client<input name="client" required></label>' +
        '<label>Lieu de vie / de travail<input name="lieu" placeholder="Ex. : Ferme Chausseneige"></label>' +
        choixZone() +
        '<label>À livrer pour<input name="livrerPour" type="date" required></label>' +
        '<label>Heure de livraison<input name="heureLivraison" type="time"></label>' +
        '<label>Qui livre ?<select name="livreurId"><option value="">— Choisir —</option>' + (e.membres || []).map(function (m) { return '<option value="' + esc(m.id) + '">' + esc(m.nom) + (m.id === e.moi.id ? ' (moi)' : '') + '</option>'; }).join('') + '</select></label>' +
        '<label style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="livraisonOuverte" style="width:auto"> Qui peut faire la livraison ?</label></div>' +
        '<h3 style="margin:18px 0 8px">Produits commandés</h3>' +
        '<div class="lignes-cmd-entete"><span>Produit</span><span>Quantité</span><span>Prix (' + esc(e.devise) + ')</span><span></span></div>' +
        '<div id="lignes-cmd">' + ligneCommandeHtml() + '</div>' +
        '<div class="titre-ligne" style="margin-top:6px"><button type="button" class="btn" data-act="cmd-ligne-plus">+ Ajouter un produit</button>' +
        '<div class="total-cmd">Total : <strong id="total-cmd">' + argent(0) + '</strong></div></div>' +
        '<p class="note estim-cmd" id="estim-cmd">La date « À livrer pour » se remplit seule d\'après le stock (hors réserve) et la production ; tu peux la changer.</p>' +
        '<div style="margin-top:14px"><button class="btn primaire">Enregistrer la commande</button></div></form></div>';
      h += '<div class="kpis">' +
        '<div class="kpi"><div class="lib">Commandes en attente</div><div class="val">' + enCours.length + '</div></div>' +
        '<div class="kpi"><div class="lib">À livrer aujourd\'hui</div><div class="val">' + auj + '</div></div>' +
        '<div class="kpi"><div class="lib">En retard</div><div class="val ' + (retard ? 'neg' : '') + '">' + retard + '</div></div>' +
        '<div class="kpi vedette"><div class="lib">Montant à encaisser</div><div class="val">' + argent(montant) + '</div></div></div>';
      h += vueProduction();
      var lignes = enCours.map(function (c, i) {
        var badge = c.livrerPour < e.aujourdhui ? '<span class="badge retard">En retard</span>'
          : c.livrerPour === e.aujourdhui ? '<span class="badge jour">Aujourd\'hui</span>' : '';
        var est = plan[c.id];
        if (!est.bloque.length && est.date > c.livrerPour && c.livrerPour >= e.aujourdhui) badge += ' <span class="badge retard">Retard prévu</span>';
        var livr = c.livreur
          ? '<strong>' + esc(c.livreur) + '</strong>' + (c.livreurId === e.moi.id ? ' <span class="note">(toi)</span> <button class="btn petit" data-act="cmd-lacher" data-id="' + c.id + '">Me retirer</button>' : '')
          : '<span class="badge retard">Qui peut livrer ?</span><br><button class="btn petit primaire" data-act="cmd-prendre" data-id="' + c.id + '" style="margin-top:4px">Je m\'occupe de la livraison</button>';
        return '<tr><td class="num"><strong>' + (i + 1) + '</strong></td><td>' + dateFr(c.date) + (c.par ? '<br><span class="note">prise par ' + esc(c.par) + '</span>' : '') + '</td><td>' + esc(c.client) + '</td><td>' + esc(c.lieu) + badgeZone(c.zone) + '</td>' +
          '<td>' + detailLignes(c) + '</td><td class="num">' + argent(c.prix) + '</td><td>' + celluleEstimation(est) + '</td>' +
          '<td><strong>' + dateFr(c.livrerPour) + '</strong>' + (c.heureLivraison ? ' à <strong>' + esc(c.heureLivraison.replace(':', 'h')) + '</strong>' : '') + ' ' + badge + '</td>' +
          '<td>' + livr + '</td>' +
          '<td class="num"><span class="groupe-btn" style="justify-content:flex-end"><button class="btn petit primaire" data-act="cmd-livrer" data-id="' + c.id + '">Livrer</button>' +
          '<button class="btn petit" data-act="cmd-devis" data-id="' + c.id + '">Devis</button>' +
          '<button class="btn petit" data-act="cmd-annuler" data-id="' + c.id + '">Annuler</button></span></td></tr>';
      });
      h += '<div class="carte"><h2>À livrer</h2><p class="note" style="margin-bottom:10px">Classées par ordre d\'arrivée. « Prête le » est une estimation : le stock actuel (hors réserve) sert d\'abord les commandes les plus anciennes, puis la production journalière comble le manque. « Livrer » enregistre automatiquement les ventes (et retire du stock). « Devis » crée une image .jpeg à envoyer au client.</p>' +
        tableau(['#N°', 'Commandé le', 'Client', 'Lieu', 'Commande', '#Prix', 'Prête le (estim.)', 'À livrer pour', 'Livreur', '#'], lignes, 'Aucune commande en attente.') + '</div>';
      var lignes2 = finies.map(function (c) {
        return '<tr class="' + (c.statut === 'Annulée' ? 'inactif' : '') + '"><td>' + dateFr(c.livreLe || c.livrerPour) + (c.livreur ? '<br><span class="note">par ' + esc(c.livreur) + '</span>' : '') + '</td><td>' + esc(c.client) + (c.par ? '<br><span class="note">prise par ' + esc(c.par) + '</span>' : '') + '</td><td>' + esc(c.lieu) + badgeZone(c.zone) + '</td>' +
          '<td>' + detailLignes(c) + '</td><td class="num">' + argent(c.prix) + '</td><td>' + (c.statut === 'Livrée' ? '<span class="pos">Livrée</span>' : 'Annulée') + '</td>' +
          '<td class="num"><span class="groupe-btn" style="justify-content:flex-end">' +
          (c.statut === 'Livrée' ? '<button class="btn petit primaire" data-act="cmd-facture" data-id="' + c.id + '">Facture</button>' : '') +
          '<button class="btn petit danger" data-act="cmd-suppr" data-id="' + c.id + '">Supprimer</button></span></td></tr>';
      });
      h += '<div class="carte"><h3>Commandes livrées ou annulées</h3>' + tableau(['Livrée le', 'Client', 'Lieu', 'Commande', '#Prix', 'Statut', '#'], lignes2, 'Aucune pour le moment.') + '</div>';
      return h;
    },

    depenses: function () {
      var e = S.etat;
      var h = '<div class="carte"><h2>Nouvelle dépense</h2><form id="f-depense" class="form-ligne">' +
        '<label>Date<input name="date" type="date" value="' + e.aujourdhui + '" required></label>' +
        '<label>Catégorie<select name="categorie" id="dep-cat">' + opts(e.categories.map(function (c) { return { id: c, label: c }; }), 'Achat') + '</select></label>' +
        '<label id="dep-employe" class="cache">Employé<select name="employeId">' + opts(e.employes.map(function (x) { return { id: x.id, label: x.nom }; }), '', 'Autre / non listé') + '</select></label>' +
        '<label>Libellé<input name="libelle" placeholder="Facultatif"></label>' +
        '<label>Montant (' + esc(e.devise) + ')<input name="montant" type="number" step="any" min="0" required></label>' +
        '<button class="btn primaire">Enregistrer</button></form></div>';
      var parCat = {};
      e.depenses.forEach(function (d) { parCat[d.categorie] = (parCat[d.categorie] || 0) + d.montant; });
      h += '<div class="kpis">' + e.categories.map(function (c) {
        return '<div class="kpi"><div class="lib">' + esc(c) + '</div><div class="val">' + argent(parCat[c] || 0) + '</div></div>';
      }).join('') + '</div>';
      var lignes = e.depenses.map(function (d) {
        return '<tr><td>' + dateFr(d.date) + '</td><td>' + esc(d.categorie) + '</td><td>' + esc(d.libelle) + '</td><td class="num">' + argent(d.montant) + '</td><td>' + esc(d.par) + '</td>' +
          '<td class="num"><button class="btn petit danger" data-act="dep-suppr" data-id="' + d.id + '">Supprimer</button></td></tr>';
      });
      h += '<div class="carte"><h2>Dépenses de la semaine</h2>' + tableau(['Date', 'Catégorie', 'Libellé', '#Montant', 'Saisi par', '#'], lignes, 'Aucune dépense cette semaine.') + '</div>';
      return h;
    },

    tresorerie: function () {
      var e = S.etat;
      var arch = S.semaineTreso && S.archiveTreso && S.archiveTreso.rapport.debut === S.semaineTreso ? S.archiveTreso : null;
      if (S.semaineTreso && !arch) return '<div class="carte"><p class="note">Chargement de la semaine…</p></div>';
      var r = arch ? arch.rapport : e.rapport;
      S.rapportAffiche = r;
      var choix = [{ id: '', label: 'Semaine en cours (depuis le ' + dateFr(e.rapport.debut) + ')' }].concat((e.historique || []).map(function (b) {
        return { id: b.debut, label: 'Semaine du ' + dateFr(b.debut) + ' au ' + dateFr(b.fin) };
      }));
      var h = '<div class="carte"><div class="titre-ligne"><h2>Trésorerie</h2><div class="groupe-btn" style="align-items:flex-end">' +
        '<label class="choix-semaine">Semaine consultée<select id="choix-semaine-treso">' + opts(choix, S.semaineTreso) + '</select></label>' +
        '<button class="btn primaire" data-act="treso-pdf">Exporter en PDF</button></div></div>' +
        '<p class="note" style="margin-top:8px">' + (r.enCours
          ? 'Semaine en cours : du ' + dateFr(r.debut) + ' à aujourd\'hui. Les chiffres évoluent jusqu\'à la clôture.'
          : 'Semaine clôturée le ' + dateFr(r.fin) + (r.cloturePar ? ' (' + esc(r.cloturePar) + ')' : '') + '.') + '</p></div>';
      h += '<div class="kpis kpis-treso">' +
        '<div class="kpi"><div class="lib">Gains totaux</div><div class="val pos">' + argent(r.ca) + '</div><div class="note">' + r.nbVentes + ' vente(s)</div></div>' +
        '<div class="kpi"><div class="lib">Loyer</div><div class="val">' + argent(r.loyer) + '</div></div>' +
        '<div class="kpi"><div class="lib">Autres dépenses</div><div class="val">' + argent(r.autres) + '</div><div class="note">achats, divers</div></div>' +
        '<div class="kpi"><div class="lib">Salaires</div><div class="val">' + argent(r.salaires) + '</div></div>' +
        '<div class="kpi vedette"><div class="lib">Bénéfice net</div><div class="val ' + signe(r.benefice) + '">' + argent(r.benefice) + '</div></div>' +
        '<div class="kpi"><div class="lib">Taxe (' + qte(r.taux) + ' %)</div><div class="val">' + argent(r.taxe) + '</div>' + (r.benefice <= 0 ? '<div class="note">pas de taxe sur une perte</div>' : '') + '</div>' +
        '<div class="kpi vedette"><div class="lib">Bénéfice après taxe</div><div class="val ' + signe(r.net) + '">' + argent(r.net) + '</div></div>' +
        '</div>';
      h += '<div class="carte"><h2>Bilan de la semaine</h2>' + tableau(['Poste', '#Montant'], lignesBilan(r).map(function (l) {
        return '<tr class="' + (l.total ? 'ligne-total' : '') + '"><td>' + (l.sous ? '<span class="retrait">' + esc(l.lib) + '</span>' : esc(l.lib)) + '</td>' +
          '<td class="num ' + (l.total ? signe(l.val) : '') + '">' + montantBilan(l) + '</td></tr>';
      })) +
        '<p class="note" style="margin-top:8px">Salaires : pour chaque employé actif, son salaire prévu ou ce qui lui a été payé si c\'est plus. La taxe ne s\'applique que sur un bénéfice positif.</p>';
      if (r.enCours && a('taxe')) {
        h += '<form id="f-taxe" class="form-ligne" style="margin-top:14px;max-width:520px"><label>Taux de taxe sur le bénéfice net (%)' +
          '<input name="taux" type="number" step="any" min="0" max="100" value="' + esc(r.taux) + '" required></label>' +
          '<button class="btn">Appliquer</button></form><p class="note">Le nouveau taux s\'applique à la semaine en cours ; les semaines clôturées gardent le leur.</p>';
      }
      h += '</div>';
      h += blocCompteurs(r.compteurs, 'Gains par produit');
      h += '<div class="carte"><h3>Dépenses de la semaine</h3>' + tableau(['Date', 'Catégorie', 'Libellé', '#Montant'], (r.depensesListe || []).map(function (x) {
        return '<tr><td>' + dateFr(x.date) + '</td><td>' + esc(x.categorie) + '</td><td>' + esc(x.libelle) + '</td><td class="num">' + argent(x.montant) + '</td></tr>';
      }), 'Aucune dépense enregistrée.') + '</div>';
      if (arch) {
        h += '<div class="carte"><h3>Stock en fin de semaine</h3>' + tableau(['Produit', '#Quantité'], arch.stock.map(function (s) {
          return '<tr><td>' + esc(s.produit) + '</td><td class="num">' + qte(s.stockFinal) + '</td></tr>';
        }), 'Aucun produit.') + '</div>';
      }
      if (r.enCours && a('cloture')) {
        h += '<div class="carte"><div class="titre-ligne"><div><h3 style="margin-bottom:4px">Clôture de la semaine</h3>' +
          '<p class="note">Faite automatiquement chaque lundi. La clôture archive la semaine, remet les ventes et dépenses à zéro et garde le stock.</p></div>' +
          '<button class="btn" data-act="cloturer">Clôturer maintenant</button></div></div>';
      }
      if (a('tresorerie') && e.tresorerie) h += vueCoffres(r);
      return h;
    },

    effectifs: function () {
      var e = S.etat;
      var actifs = e.effectifs.filter(function (x) { return x.actif; });
      var masse = actifs.reduce(function (s, x) { return s + x.salaire; }, 0);
      var h = '<div class="kpis"><div class="kpi"><div class="lib">Employés actifs</div><div class="val">' + actifs.length + '</div></div>' +
        '<div class="kpi vedette"><div class="lib">Masse salariale par semaine</div><div class="val">' + argent(masse) + '</div></div></div>';
      h += '<div class="carte"><h2>Ajouter un employé</h2><form id="f-effectif" class="form-ligne">' +
        '<label>Nom<input name="nom" required></label><label>Poste<input name="poste"></label>' +
        '<label>Salaire / semaine (' + esc(e.devise) + ')<input name="salaire" type="number" step="any" min="0" required></label>' +
        '<button class="btn primaire">Ajouter</button></form></div>';
      var payer = a('depenses');
      var lignes = e.effectifs.map(function (x) {
        var paye = x.payeSemaine >= x.salaire && x.salaire > 0;
        var statut = !x.actif ? '—' : paye ? '<span class="pos">✔ Payé (' + argent(x.payeSemaine) + ')</span>'
          : x.payeSemaine > 0 ? 'Partiel (' + argent(x.payeSemaine) + ')' : '<span class="note">À payer</span>';
        if (x.actif && payer) {
          if (!paye && x.salaire > 0) statut += ' <button class="btn petit primaire" data-act="eff-payer" data-id="' + x.id + '">Valider le paiement</button>';
          if (x.payeSemaine > 0) statut += ' <button class="btn petit" data-act="eff-annuler-paie" data-id="' + x.id + '">Annuler</button>';
        }
        return '<tr class="' + (x.actif ? '' : 'inactif') + '"><td>' + esc(x.nom) + '</td><td>' + esc(x.poste) + '</td><td class="num">' + argent(x.salaire) + '</td><td>' + statut + '</td>' +
          '<td class="num"><span class="groupe-btn" style="justify-content:flex-end"><button class="btn petit" data-act="eff-modif" data-id="' + x.id + '">Modifier</button>' +
          '<button class="btn petit danger" data-act="eff-suppr" data-id="' + x.id + '">Retirer</button></span></td></tr>';
      });
      h += '<div class="carte"><h2>Effectifs</h2><p class="note" style="margin-bottom:10px">Les salaires des employés actifs sont toujours comptés dans le bénéfice de la semaine. « Valider le paiement » enregistre le salaire de la semaine (une dépense « Salaire ») ; tout repasse à « À payer » à la clôture du lundi.</p>' +
        tableau(['Nom', 'Poste', '#Salaire / sem.', 'Cette semaine', '#'], lignes, 'Aucun employé.') + '</div>';
      return h;
    },

    historique: function () {
      var e = S.etat;
      var j = e.journal || [], f = S.filtreJournal;
      var uniques = function (cle) { var vu = {}; j.forEach(function (x) { vu[x[cle]] = true; }); return Object.keys(vu).sort(function (a, b) { return a.localeCompare(b, 'fr'); }); };
      return '<div class="carte"><div class="titre-ligne"><h2>Journal des actions</h2><span class="note">' + j.length + ' dernières actions</span></div>' +
        '<div class="form-ligne filtres-journal" style="margin-bottom:12px">' +
        '<label>Membre<select data-filtre="par">' + opts(uniques('par').map(function (v) { return { id: v, label: v }; }), f.par, 'Tous') + '</select></label>' +
        '<label>Action<select data-filtre="action">' + opts(uniques('action').map(function (v) { return { id: v, label: v }; }), f.action, 'Toutes') + '</select></label>' +
        '<label>Rechercher<input data-filtre="texte" value="' + esc(f.texte) + '" placeholder="Client, produit, montant…"></label></div>' +
        '<div id="table-journal">' + tableJournal() + '</div></div>';
    },

    comptes: function () {
      var e = S.etat;
      if (!a('comptes')) return vueGrades();
      var h = '<div class="carte"><h2>Créer un compte</h2><form id="f-compte" class="form-ligne">' +
        '<label>Identifiant<input name="identifiant" required autocomplete="off"></label>' +
        '<label>Nom affiché<input name="nom" required></label>' +
        '<label>Rôle<select name="role">' + opts(rolesPermis(), 'vendeur') + '</select></label>' +
        '<label>Mot de passe<input name="mdp" type="password" required autocomplete="new-password"></label>' +
        '<button class="btn primaire">Créer</button></form>' +
        '<p class="note" style="margin-top:10px"><strong>Thane</strong> : tout · <strong>Intendant</strong> : accueil avec chiffres, stock, ventes, dépenses, effectifs, historique, et gère les comptes (sauf celui du Thane) · <strong>Vendeur</strong> : catalogue (sans chiffres), stock, ventes et commandes. Tout le monde a accès aux commandes.</p></div>';
      var labels = {}; e.roles.forEach(function (r) { labels[r.id] = r.label; });
      var lignes = e.comptes.map(function (c) {
        return '<tr class="' + (c.actif ? '' : 'inactif') + '"><td>' + esc(c.identifiant) + '</td><td>' + esc(c.nom) + '</td><td>' + esc(labels[c.role] || c.role) + '</td><td>' + (c.actif ? 'Actif' : 'Désactivé') + '</td>' +
          '<td class="num">' + (protege(c) ? '<span class="note">' + (c.identifiant === e.moi.identifiant ? 'Ton compte' : 'Protégé') + '</span>'
            : '<span class="groupe-btn" style="justify-content:flex-end"><button class="btn petit" data-act="compte-modif" data-id="' + c.id + '">Modifier</button>' +
            '<button class="btn petit" data-act="compte-code" data-id="' + c.id + '">Nouveau code</button>' +
            (c.identifiant === e.moi.identifiant ? '' : '<button class="btn petit danger" data-act="compte-suppr" data-id="' + c.id + '">Supprimer</button>') + '</span>') + '</td></tr>';
      });
      h += '<div class="carte"><h2>Comptes</h2>' + tableau(['Identifiant', 'Nom', 'Rôle', 'Statut', '#'], lignes) + '</div>';
      h += carteImagesDocuments();
      h += '<div class="carte"><h2>Notifications Discord</h2>' +
        '<p class="note" style="margin-bottom:10px">' + (e.discordActif
          ? '<span class="pos"><strong>Actif</strong></span> : chaque nouvelle commande est annoncée sur ton salon Discord.'
          : 'Inactif. Colle l\'adresse du webhook de ton salon (Discord → Paramètres du salon → Intégrations → Webhooks → Copier l\'URL).') + '</p>' +
        '<form id="f-discord" class="form-ligne"><label>Adresse du webhook' + (e.discordActif ? ' (pour la remplacer)' : '') +
        '<input name="url" type="password" autocomplete="off" placeholder="https://discord.com/api/webhooks/…" required></label>' +
        '<button class="btn primaire">Enregistrer</button></form>' +
        (e.discordActif ? '<div class="groupe-btn" style="margin-top:10px"><button class="btn" data-act="discord-tester">Envoyer un message de test</button>' +
          '<button class="btn" data-act="discord-devis-test">Envoyer un devis d\'exemple</button>' +
          '<button class="btn danger" data-act="discord-retirer">Désactiver</button></div>' : '') + '</div>';
      h += '<div class="carte"><h2>Notifications Discord — Récolte</h2>' +
        '<p class="note" style="margin-bottom:10px">' + (e.discordRecolteActif
          ? '<span class="pos"><strong>Actif</strong></span> : chaque inscription à un créneau de récolte est annoncée sur ce salon.'
          : 'Inactif. Colle l\'adresse du webhook du salon où annoncer les inscriptions à la récolte (peut être un autre salon que celui des commandes).') + '</p>' +
        '<form id="f-discord-recolte" class="form-ligne"><label>Adresse du webhook' + (e.discordRecolteActif ? ' (pour la remplacer)' : '') +
        '<input name="url" type="password" autocomplete="off" placeholder="https://discord.com/api/webhooks/…" required></label>' +
        '<button class="btn primaire">Enregistrer</button></form>' +
        (e.discordRecolteActif ? '<div class="groupe-btn" style="margin-top:10px"><button class="btn" data-act="discord-recolte-tester">Envoyer un message de test</button>' +
          '<button class="btn danger" data-act="discord-recolte-retirer">Désactiver</button></div>' : '') + '</div>';
      return h;
    }
  };

  /* ---------- Fabrication ---------- */
  function nomProduit(id) { var p = trouver(S.etat.catalogue, id); return p ? p.nom : '(produit supprimé)'; }
  function texteLignes(lignes) {
    return lignes.map(function (l) { return qte(l.quantite) + ' × ' + esc(nomProduit(l.produitId)); }).join(' + ');
  }
  /** Nombre de fois qu'une recette peut être lancée avec le stock actuel. */
  function maxFabrications(r) {
    var max = Infinity;
    r.entrees.forEach(function (l) {
      var p = trouver(S.etat.catalogue, l.produitId);
      max = Math.min(max, p && l.quantite > 0 ? Math.floor((p.stock + 1e-9) / l.quantite) : 0);
    });
    return max === Infinity ? 0 : Math.max(0, max);
  }
  function ligneRecetteHtml(produitId, quantite) {
    return '<div class="ligne-rec">' +
      '<input data-r="quantite" type="number" step="any" min="0" placeholder="Qté" value="' + esc(quantite || '') + '" required>' +
      '<select data-r="produit" required>' + opts(S.etat.catalogue.map(function (p) { return { id: p.id, label: p.nom }; }), produitId || '', 'Choisir un produit…') + '</select>' +
      '<button type="button" class="btn petit danger" data-act="rec-ligne-moins" title="Retirer">✕</button></div>';
  }
  function lireLignesRecette(cible) {
    return Array.prototype.map.call(document.querySelectorAll('#rec-' + cible + ' .ligne-rec'), function (l) {
      return { produitId: l.querySelector('[data-r=produit]').value, quantite: l.querySelector('[data-r=quantite]').value };
    });
  }
  function formRecette() {
    var r = S.recetteEdit === 'nouvelle' ? { nom: '', entrees: [{}], sorties: [{}] } : trouver(S.etat.recettes, S.recetteEdit);
    if (!r) { S.recetteEdit = null; return ''; }
    var lignes = function (l) { return l.map(function (x) { return ligneRecetteHtml(x.produitId, x.quantite); }).join(''); };
    return '<form id="f-recette" class="recette-edition">' +
      '<h3 style="margin-bottom:10px">' + (S.recetteEdit === 'nouvelle' ? 'Nouvelle recette' : 'Modifier « ' + esc(r.nom) + ' »') + '</h3>' +
      '<label>Nom de la recette<input name="nom" value="' + esc(r.nom) + '" placeholder="Ex. : Fondue d\'Elsweyr" required></label>' +
      '<div class="recette-colonnes">' +
      '<div><div class="recette-titre">Ingrédients (retirés du stock)</div><div id="rec-entrees">' + lignes(r.entrees) + '</div>' +
      '<button type="button" class="btn petit" data-act="rec-ligne-plus" data-cible="entrees">+ Ingrédient</button></div>' +
      '<div class="recette-fleche">→</div>' +
      '<div><div class="recette-titre">Produits obtenus (ajoutés au stock)</div><div id="rec-sorties">' + lignes(r.sorties) + '</div>' +
      '<button type="button" class="btn petit" data-act="rec-ligne-plus" data-cible="sorties">+ Produit obtenu</button></div>' +
      '</div><div class="groupe-btn" style="margin-top:14px"><button class="btn primaire">Enregistrer la recette</button>' +
      '<button type="button" class="btn" data-act="rec-annuler">Annuler</button></div>' +
      '<p class="note" style="margin-top:8px">Un ingrédient qui n\'existe pas encore (ex. : Meule d\'Eidar) s\'ajoute d\'abord au catalogue ; décoche « Disponible à la vente » s\'il ne se vend pas.</p></form>';
  }
  function vueFabrication() {
    var e = S.etat, gerer = a('recettes'), recettes = e.recettes || [];
    var cartes = recettes.map(function (r) {
      var max = maxFabrications(r);
      return '<div class="recette">' +
        '<div class="recette-nom">' + esc(r.nom) + '</div>' +
        '<div class="recette-formule">' + texteLignes(r.entrees) + ' <span class="recette-fleche">→</span> <strong>' + texteLignes(r.sorties) + '</strong></div>' +
        '<div class="recette-actions"><span class="note">Possible : ' + max + ' fois</span>' +
        '<input type="number" min="1" step="1" value="1" data-fois="' + r.id + '">' +
        '<button class="btn petit primaire" data-act="fabriquer" data-id="' + r.id + '"' + (max < 1 ? ' disabled title="Stock insuffisant"' : '') + '>Fabriquer</button>' +
        (gerer ? '<button class="btn petit" data-act="rec-modif" data-id="' + r.id + '">Modifier</button>' +
          '<button class="btn petit danger" data-act="rec-suppr" data-id="' + r.id + '">Supprimer</button>' : '') +
        '</div></div>';
    }).join('');
    return '<div class="carte"><div class="titre-ligne"><h2>Fabrication</h2>' +
      (gerer && !S.recetteEdit ? '<button class="btn" data-act="rec-nouvelle">+ Nouvelle recette</button>' : '') + '</div>' +
      '<p class="note" style="margin-bottom:12px">Transforme des produits en stock : les ingrédients sont retirés et les produits obtenus ajoutés automatiquement.</p>' +
      (S.recetteEdit && gerer ? formRecette() : '') +
      (cartes ? '<div class="recettes">' + cartes + '</div>' : '<p class="vide">Aucune recette pour l\'instant.' + (gerer ? ' Crée la première avec « + Nouvelle recette ».' : '') + '</p>') +
      '</div>';
  }

  /* ---------- Trésorerie : bilan, coffres, rapport PDF ---------- */
  function lignesBilan(r) {
    var l = [{ lib: 'Gains (ventes)', val: r.ca, signe: '+' }];
    l.push({ lib: 'Loyer', val: r.loyer, signe: '−' });
    Object.keys(r.parCategorie || {}).sort().forEach(function (c) {
      if (c !== 'Loyer' && c !== 'Salaire') l.push({ lib: 'Dépenses : ' + c, val: r.parCategorie[c], signe: '−' });
    });
    l.push({ lib: 'Salaires', val: r.salaires, signe: '−' });
    l.push({ lib: 'Bénéfice net', val: r.benefice, total: true });
    l.push({ lib: 'Taxe sur le bénéfice net (' + qte(r.taux) + ' %)', val: r.taxe, signe: '−' });
    l.push({ lib: 'Bénéfice après taxe', val: r.net, total: true });
    return l;
  }
  function montantBilan(l) {
    if (l.total || !l.val) return argent(l.val);
    return l.signe + ' ' + argent(Math.abs(l.val));
  }
  function vueCoffres(r) {
    var e = S.etat, t = e.tresorerie;
    var h = '<div class="carte"><h2>Coffres de la Thanerie</h2><div class="kpis" style="margin-bottom:14px">' +
      '<div class="kpi vedette"><div class="lib">Solde des coffres</div><div class="val ' + signe(t.solde) + '">' + argent(t.solde) + '</div></div>' +
      '<div class="kpi"><div class="lib">Raccourcis (semaine affichée)</div><div class="groupe-btn" style="margin-top:6px">' +
      '<button class="btn petit" data-act="verser-benefice">Verser le bénéfice après taxe</button>' +
      '<button class="btn petit" data-act="payer-taxe"' + (r.taxe > 0 ? '' : ' disabled') + '>Payer la taxe</button></div></div></div>' +
      '<form id="f-treso" class="form-ligne">' +
      '<label>Date<input name="date" type="date" value="' + e.aujourdhui + '" required></label>' +
      '<label>Libellé<input name="libelle" required placeholder="Ex. : bénéfice semaine du …"></label>' +
      '<label>Sens<select name="sens"><option value="ajout">Ajout</option><option value="retrait">Retrait</option></select></label>' +
      '<label>Montant (' + esc(e.devise) + ')<input name="montant" type="number" step="any" min="0" required></label>' +
      '<button class="btn primaire">Enregistrer</button></form>';
    var lignes = t.lignes.map(function (x) {
      return '<tr><td>' + dateFr(x.date) + '</td><td>' + esc(x.libelle) + '</td><td class="num ' + signe(x.montant) + '">' + (x.montant > 0 ? '+' : '') + argent(x.montant) + '</td><td>' + esc(x.par) + '</td>' +
        '<td class="num"><button class="btn petit danger" data-act="treso-suppr" data-id="' + x.id + '">Supprimer</button></td></tr>';
    });
    return h + '<h3 style="margin-top:16px">Mouvements des coffres</h3><p class="note" style="margin-bottom:10px">Les coffres ne sont jamais remis à zéro.</p>' +
      tableau(['Date', 'Libellé', '#Montant', 'Saisi par', '#'], lignes, 'Aucune opération.') + '</div>';
  }
  function chargerSemaineTreso(debut) {
    S.semaineTreso = debut;
    if (!debut) return rendre();
    if (S.archiveTreso && S.archiveTreso.rapport.debut === debut) return rendre();
    rendre();
    $('#vue').classList.add('chargement');
    google.script.run.withSuccessHandler(function (r) {
      $('#vue').classList.remove('chargement');
      if (!r.ok) { if (r.session) return deconnecter(r.erreur); S.semaineTreso = ''; rendre(); return toast(r.erreur, true); }
      S.archiveTreso = r.data; rendre();
    }).withFailureHandler(function (err) { $('#vue').classList.remove('chargement'); S.semaineTreso = ''; rendre(); toast(String(err), true); })
      .detailSemaine(S.jeton, debut);
  }

  /** Rapport de trésorerie dessiné page par page (A4, 1240 × 1754). Renvoie le nombre de pages. */
  function dessinerRapport(x, r, blasonImg, sceauImg, totalPages) {
    var e = S.etat, W = 1240, PH = 1754, page = 0, y = 0;
    var police = '"STIX Two Text", "Times New Roman", serif';
    function texte(t, px, py, taille, couleur, align, gras) {
      x.font = 'italic ' + (gras ? 700 : 500) + ' ' + taille + 'px ' + police;
      x.fillStyle = couleur; x.textAlign = align || 'left'; x.fillText(t, px, py);
    }
    function decor(p) {
      var top = p * PH;
      var g = x.createLinearGradient(0, top, 0, top + PH); g.addColorStop(0, '#fdf7e8'); g.addColorStop(1, '#f6e8c6');
      x.fillStyle = g; x.fillRect(0, top, W, PH);
      x.strokeStyle = 'rgba(201,154,58,.10)'; x.lineWidth = 1.5;
      for (var hy = 0; hy < PH + 60; hy += 84) for (var hx = 0; hx < W + 60; hx += 97) { hexa(x, hx + ((hy / 84) % 2 ? 48 : 0), top + hy, 48); x.stroke(); }
      x.strokeStyle = '#d99a1e'; x.lineWidth = 4; x.strokeRect(28, top + 28, W - 56, PH - 56);
      x.strokeStyle = 'rgba(168,108,12,.5)'; x.lineWidth = 1.5; x.strokeRect(42, top + 42, W - 84, PH - 84);
      if (p > 0) {
        texte(S.etat.app + ' — Trésorerie, semaine du ' + dateFr(r.debut) + ' (suite)', 90, top + 100, 24, '#a86c0c');
        x.fillStyle = '#d99a1e'; x.fillRect(80, top + 116, W - 160, 2);
      }
      if (totalPages) texte('Page ' + (p + 1) + ' / ' + totalPages, W - 90, top + PH - 64, 20, '#7a6347', 'right');
    }
    function place(hauteur, marge) {
      if (y + hauteur > page * PH + PH - (marge === undefined ? 95 : marge)) { page++; decor(page); y = page * PH + 150; }
      var y0 = y; y += hauteur; return y0;
    }
    function titre(t) {
      var y0 = place(70) + 46;
      hexa(x, 100, y0 - 9, 9); x.fillStyle = '#d99a1e'; x.fill();
      texte(t, 122, y0, 32, '#3a2614', 'left', true);
    }
    function entete(cols) {
      var y0 = place(44) + 30;
      cols.forEach(function (c) { texte(c[0].toUpperCase(), c[1], y0, 19, '#a86c0c', c[2], true); });
      x.fillStyle = '#d99a1e'; x.fillRect(80, y0 + 10, W - 160, 3);
    }
    function ligne(cols, i, opt) {
      opt = opt || {};
      var y0 = place(47);
      if (opt.total) { x.fillStyle = 'rgba(243,199,90,.35)'; x.fillRect(80, y0 + 3, W - 160, 44); }
      else if (i % 2) { x.fillStyle = 'rgba(243,199,90,.14)'; x.fillRect(80, y0 + 3, W - 160, 44); }
      cols.forEach(function (c) {
        x.font = 'italic ' + (opt.total || c[4] ? 700 : 500) + ' 26px ' + police;
        texte(couper(x, c[0], c[3] || 600), c[1], y0 + 34, 26, c[5] || '#2b1d0e', c[2], opt.total || c[4]);
      });
      x.fillStyle = 'rgba(227,209,168,.9)'; x.fillRect(80, y0 + 47, W - 160, 1);
    }

    // Page 1 : bandeau
    decor(0);
    var b = x.createLinearGradient(0, 42, 0, 272); b.addColorStop(0, '#3a2614'); b.addColorStop(1, '#24170b');
    x.fillStyle = b; x.fillRect(42, 42, W - 84, 230);
    x.fillStyle = '#d99a1e'; x.fillRect(42, 272, W - 84, 6);
    if (blasonImg) {
      var bz = 190, br = Math.min(bz / blasonImg.width, bz / blasonImg.height);
      x.save(); x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 12;
      x.drawImage(blasonImg, 150 - blasonImg.width * br / 2, 157 - blasonImg.height * br / 2, blasonImg.width * br, blasonImg.height * br);
      x.restore();
    } else {
      hexa(x, 150, 157, 78); x.fillStyle = '#2b1d0e'; x.fill(); x.strokeStyle = '#d99a1e'; x.lineWidth = 5; x.stroke();
      var m = x.createLinearGradient(0, 100, 0, 215); m.addColorStop(0, '#f7d377'); m.addColorStop(.6, '#d99a1e'); m.addColorStop(1, '#a86c0c');
      hexa(x, 150, 157, 56); x.fillStyle = m; x.fill();
    }
    texte(S.etat.app, 258, 150, 52, '#f3e3bf', 'left', true);
    if ('letterSpacing' in x) x.letterSpacing = '6px';
    texte('DOMAINE APICOLE · BORDECIEL', 260, 198, 22, '#f3c75a');
    if ('letterSpacing' in x) x.letterSpacing = '0px';
    texte('TRÉSORERIE', W - 84, 150, 54, '#f3c75a', 'right', true);
    texte('Rapport hebdomadaire', W - 84, 198, 24, '#e9d4a6', 'right');
    y = 300;
    var yi = place(110);
    texte('SEMAINE', 90, yi + 40, 19, '#a86c0c', 'left', true);
    texte('Du ' + dateFr(r.debut) + (r.enCours ? ' à aujourd\'hui (en cours)' : ' au ' + dateFr(r.fin)), 90, yi + 80, 32, '#2b1d0e', 'left', true);
    texte('ÉTABLI LE', 850, yi + 40, 19, '#a86c0c', 'left', true);
    texte(dateFr(e.aujourdhui), 850, yi + 80, 32, '#2b1d0e', 'left', true);

    // Indicateurs
    var yk = place(150) + 20, kw = (W - 160 - 3 * 20) / 4;
    [['Gains totaux', r.ca], ['Dépenses totales', r.loyer + r.autres + r.salaires], ['Bénéfice net', r.benefice], ['Après taxe', r.net]].forEach(function (k, i) {
      var kx = 80 + i * (kw + 20), vedette = i >= 2;
      if (vedette) { var gk = x.createLinearGradient(0, yk, 0, yk + 110); gk.addColorStop(0, '#fde7a6'); gk.addColorStop(1, '#e8b445'); x.fillStyle = gk; }
      else x.fillStyle = 'rgba(255,250,240,.95)';
      x.fillRect(kx, yk, kw, 110);
      x.strokeStyle = vedette ? '#a86c0c' : '#e3d1a8'; x.lineWidth = 2; x.strokeRect(kx, yk, kw, 110);
      texte(k[0].toUpperCase(), kx + 18, yk + 36, 18, vedette ? '#3a2614' : '#7a6347', 'left', true);
      var taille = 34;
      do { x.font = 'italic 700 ' + taille + 'px ' + police; taille -= 2; } while (taille > 18 && x.measureText(argent(k[1])).width > kw - 36);
      texte(argent(k[1]), kx + 18, yk + 84, taille + 2, k[1] < 0 ? '#8a2a16' : '#2b1d0e', 'left', true);
    });

    // Bilan
    titre('Bilan de la semaine');
    entete([['Poste', 90, 'left'], ['Montant', 1150, 'right']]);
    lignesBilan(r).forEach(function (l, i) {
      ligne([[l.lib, 90, 'left', 800], [montantBilan(l), 1150, 'right', 400, false, l.total && l.val < 0 ? '#8a2a16' : null]], i, { total: l.total });
    });

    // Gains par produit
    titre('Gains par produit');
    entete([['Produit', 90, 'left'], ['Quantité', 820, 'right'], ['Montant', 1150, 'right']]);
    if (!r.compteurs || !r.compteurs.length) ligne([['Aucune vente cette semaine.', 90, 'left']], 0);
    (r.compteurs || []).forEach(function (c, i) { ligne([[c.produit, 90, 'left', 600], [qte(c.quantite), 820, 'right'], [argent(c.montant), 1150, 'right']], i); });

    // Dépenses
    titre('Dépenses de la semaine');
    entete([['Date', 90, 'left'], ['Catégorie', 270, 'left'], ['Libellé', 470, 'left'], ['Montant', 1150, 'right']]);
    var dl = r.depensesListe || [];
    if (!dl.length) ligne([['Aucune dépense enregistrée.', 90, 'left']], 0);
    dl.forEach(function (d, i) { ligne([[dateFr(d.date), 90, 'left'], [d.categorie, 270, 'left', 190], [d.libelle, 470, 'left', 480], [argent(d.montant), 1150, 'right']], i); });

    // Signature
    var ys = place(sceauImg ? 200 : 100, 40);
    if (sceauImg) {
      var sw = 170, sh = sw * sceauImg.height / sceauImg.width;
      x.save(); x.translate(180, ys + 95); x.rotate(-0.08);
      x.shadowColor = 'rgba(60,20,0,.25)'; x.shadowBlur = 10; x.shadowOffsetY = 4;
      x.drawImage(sceauImg, -sw / 2, -sh / 2, sw, sh); x.restore();
    }
    texte('Rapport établi par ' + (e.moi.nom === e.moi.roleLabel ? 'le ' + e.moi.roleLabel : e.moi.nom + ', ' + e.moi.roleLabel) + ' — ' + S.etat.app, sceauImg ? 300 : 90, ys + (sceauImg ? 90 : 50), 24, '#3a2614');
    texte('Montants exprimés en Septimes.', sceauImg ? 300 : 90, ys + (sceauImg ? 126 : 86), 22, '#7a6347');
    return page + 1;
  }

  /** Assemble des pages JPEG dans un PDF (une image pleine page A4 par page). */
  function pdfDepuisJpegs(jpegs, wpx, hpx) {
    var W = 595.28, H = 841.89, parts = [], len = 0, offs = [];
    var enc = function (s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
    var add = function (v) { var b = typeof v === 'string' ? enc(v) : v; parts.push(b); len += b.length; };
    var obj = function (n, morceaux) { offs[n] = len; add(n + ' 0 obj\n'); morceaux.forEach(add); add('\nendobj\n'); };
    add('%PDF-1.4\n%âãÏÓ\n');
    var n = jpegs.length, kids = [];
    for (var i = 0; i < n; i++) kids.push((3 + 3 * i) + ' 0 R');
    obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    obj(2, ['<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>']);
    jpegs.forEach(function (url, i) {
      var bin = atob(url.split(',')[1]), bytes = new Uint8Array(bin.length);
      for (var k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      var p = 3 + 3 * i, im = p + 1, c = p + 2, flux = 'q ' + W + ' 0 0 ' + H + ' 0 0 cm /Im0 Do Q';
      obj(p, ['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + c + ' 0 R >>']);
      obj(im, ['<< /Type /XObject /Subtype /Image /Width ' + wpx + ' /Height ' + hpx + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + bytes.length + ' >>\nstream\n', bytes, '\nendstream']);
      obj(c, ['<< /Length ' + flux.length + ' >>\nstream\n' + flux + '\nendstream']);
    });
    var total = 2 + 3 * n, xref = len, pad = function (v) { return ('0000000000' + v).slice(-10); };
    add('xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n');
    for (var j = 1; j <= total; j++) add(pad(offs[j]) + ' 00000 n \n');
    add('trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var tout = new Uint8Array(len), o = 0;
    parts.forEach(function (b) { tout.set(b, o); o += b.length; });
    var s = '';
    for (var q = 0; q < tout.length; q += 32768) s += String.fromCharCode.apply(null, tout.subarray(q, q + 32768));
    return 'data:application/pdf;base64,' + btoa(s);
  }

  function exporterRapportPdf(r) {
    toast('Préparation du PDF…');
    var polices = document.fonts ? Promise.all([
      document.fonts.load('italic 500 20px "STIX Two Text"'), document.fonts.load('italic 700 20px "STIX Two Text"')
    ]).catch(function () {}) : Promise.resolve();
    Promise.all([polices, chargerImage('blason'), chargerImage('sceau')]).then(function (res) {
      var W = 1240, PH = 1754;
      var essai = document.createElement('canvas'); essai.width = W; essai.height = 1;
      var nb = dessinerRapport(essai.getContext('2d'), r, res[1], res[2], 0);
      var grand = document.createElement('canvas'); grand.width = W; grand.height = PH * nb;
      dessinerRapport(grand.getContext('2d'), r, res[1], res[2], nb);
      var pages = [];
      for (var i = 0; i < nb; i++) {
        var pc = document.createElement('canvas'); pc.width = W; pc.height = PH;
        pc.getContext('2d').drawImage(grand, 0, -i * PH);
        pages.push(pc.toDataURL('image/jpeg', 0.9));
      }
      var pdf = pdfDepuisJpegs(pages, W, PH);
      var nom = 'Tresorerie-Lumidor-semaine-du-' + r.debut + '.pdf';
      var d = $('#modale');
      d.classList.add('large');
      modale('Rapport de trésorerie — semaine du ' + dateFr(r.debut), [
        { type: 'brut', value: '<img class="apercu-doc" src="' + pages[0] + '" alt="">' },
        { type: 'info', value: nb + ' page' + (nb > 1 ? 's' : '') + ' · format A4' },
        { type: 'brut', value: '<a class="btn primaire" style="text-align:center;text-decoration:none" href="' + pdf + '" download="' + esc(nom) + '">Télécharger le PDF</a>' }
      ], function (v, fin) { fin({ ok: true }); });
      $('#modale-ok').textContent = 'Fermer';
      $('#modale-annuler').classList.add('cache');
      d.addEventListener('close', function rz() {
        d.classList.remove('large'); $('#modale-ok').textContent = 'Enregistrer'; $('#modale-annuler').classList.remove('cache');
        d.removeEventListener('close', rz);
      });
    }).catch(function (err) { toast('Impossible de créer le PDF : ' + (err && err.message || err), true); });
  }

  /* ---------- Carte des produits (PDF A4, une ou plusieurs pages) ---------- */
  function produitsCarte() {
    return (S.etat ? S.etat.catalogue.filter(function (p) { return p.actif; }) : S.carte.produits.slice())
      .sort(function (x, y) { return String(x.nom).localeCompare(String(y.nom), 'fr'); });
  }
  function dessinerCarte(produits, blasonImg) {
    var e = S.etat || S.carte, W = 1240, H = 1754, parPage = 16, rowH = 70, pages = [];
    var nbPages = Math.max(1, Math.ceil(produits.length / parPage));
    var serif = '"STIX Two Text", "Times New Roman", serif';
    for (var pg = 0; pg < nbPages; pg++) {
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var x = cv.getContext('2d');
      // Fond parchemin et alvéoles
      var g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#fdf7e8'); g.addColorStop(1, '#f6e8c6');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      x.strokeStyle = 'rgba(201,154,58,.10)'; x.lineWidth = 1.5;
      for (var hy = 0; hy < H + 60; hy += 84) for (var hx = 0; hx < W + 60; hx += 97) { hexa(x, hx + ((hy / 84) % 2 ? 48 : 0), hy, 48); x.stroke(); }
      // Cadre
      x.strokeStyle = '#d99a1e'; x.lineWidth = 4; x.strokeRect(28, 28, W - 56, H - 56);
      x.strokeStyle = 'rgba(168,108,12,.5)'; x.lineWidth = 1.5; x.strokeRect(42, 42, W - 84, H - 84);
      // Bandeau
      var b = x.createLinearGradient(0, 42, 0, 272); b.addColorStop(0, '#3a2614'); b.addColorStop(1, '#24170b');
      x.fillStyle = b; x.fillRect(42, 42, W - 84, 230);
      x.fillStyle = '#d99a1e'; x.fillRect(42, 272, W - 84, 6);
      if (blasonImg) {
        var bz = 190, br = Math.min(bz / blasonImg.width, bz / blasonImg.height);
        x.save(); x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 12;
        x.drawImage(blasonImg, 150 - blasonImg.width * br / 2, 157 - blasonImg.height * br / 2, blasonImg.width * br, blasonImg.height * br);
        x.restore();
      } else {
        hexa(x, 150, 157, 78); x.fillStyle = '#2b1d0e'; x.fill(); x.strokeStyle = '#d99a1e'; x.lineWidth = 5; x.stroke();
        var m = x.createLinearGradient(0, 100, 0, 215); m.addColorStop(0, '#f7d377'); m.addColorStop(.6, '#d99a1e'); m.addColorStop(1, '#a86c0c');
        hexa(x, 150, 157, 56); x.fillStyle = m; x.fill();
        x.beginPath(); x.moveTo(150, 120); x.bezierCurveTo(165, 142, 175, 156, 175, 168); x.arc(150, 168, 25, 0, Math.PI); x.bezierCurveTo(125, 156, 135, 142, 150, 120);
        x.fillStyle = 'rgba(255,246,216,.9)'; x.fill();
      }
      x.font = 'italic 700 52px ' + serif; x.fillStyle = '#f3e3bf'; x.textAlign = 'left';
      x.fillText(couper(x, e.app, 640), 258, 150);
      if ('letterSpacing' in x) x.letterSpacing = '6px';
      x.font = 'italic 500 22px ' + serif; x.fillStyle = '#f3c75a'; x.fillText('DOMAINE APICOLE · BORDECIEL', 260, 198);
      if ('letterSpacing' in x) x.letterSpacing = '0px';
      x.font = 'italic 700 64px ' + serif; x.fillStyle = '#f3c75a'; x.textAlign = 'right'; x.fillText('CARTE', W - 84, 150);
      x.font = 'italic 500 24px ' + serif; x.fillStyle = '#e9d4a6';
      x.fillText(nbPages > 1 ? 'Page ' + (pg + 1) + ' / ' + nbPages : 'Nos produits', W - 84, 198);
      // En-têtes des colonnes
      var y0 = 360, cNom = 100, cBreche = 900, cHors = W - 100;
      x.textAlign = 'left'; x.font = 'italic 700 20px ' + serif; x.fillStyle = '#a86c0c';
      x.fillText('PRODUIT', cNom, y0);
      x.textAlign = 'right'; x.fillText('PRIX BRÈCHE', cBreche, y0); x.fillText('HORS BRÈCHE', cHors, y0);
      x.fillStyle = '#d99a1e'; x.fillRect(80, y0 + 18, W - 160, 2);
      // Lignes
      var lot = produits.slice(pg * parPage, (pg + 1) * parPage);
      lot.forEach(function (p, i) {
        var y = y0 + 80 + i * rowH;
        if (i % 2 === 0) { x.fillStyle = 'rgba(217,154,30,.08)'; x.fillRect(80, y - 46, W - 160, rowH); }
        hexa(x, cNom - 2, y - 11, 9); x.fillStyle = '#d99a1e'; x.fill();
        x.textAlign = 'left'; x.font = 'italic 700 32px ' + serif; x.fillStyle = '#2b1d0e';
        x.fillText(couper(x, p.nom, 600), cNom + 22, y);
        x.textAlign = 'right'; x.font = 'italic 700 30px ' + serif; x.fillStyle = '#3a2614';
        x.fillText(argent(p.prix), cBreche, y);
        x.fillText(argent(p.prixHors || p.prix), cHors, y);
      });
      if (!lot.length) { x.textAlign = 'center'; x.font = 'italic 500 28px ' + serif; x.fillStyle = '#7a6347'; x.fillText('Aucun produit à la carte pour le moment.', W / 2, y0 + 100); }
      // Pied de page
      var py = H - 180;
      x.fillStyle = '#d99a1e'; x.fillRect(80, py, W - 160, 2);
      x.textAlign = 'center'; x.font = 'italic 500 28px ' + serif; x.fillStyle = '#3a2614';
      x.fillText('Au plaisir de vous servir.', W / 2, py + 52);
      x.font = 'italic 500 22px ' + serif; x.fillStyle = '#7a6347';
      x.fillText('Prix en ' + e.devise + ' · carte du ' + dateFr(e.aujourdhui), W / 2, py + 92);
      for (var k = 0; k < 5; k++) { hexa(x, W / 2 - 80 + k * 40, py + 130, 12); x.fillStyle = k === 2 ? '#d99a1e' : 'rgba(217,154,30,.45)'; x.fill(); }
      pages.push(cv.toDataURL('image/jpeg', 0.92));
    }
    return pages;
  }
  function exporterCartePdf() {
    toast('Préparation de la carte…');
    var polices = document.fonts ? Promise.all([
      document.fonts.load('italic 500 20px "STIX Two Text"'), document.fonts.load('italic 700 20px "STIX Two Text"')
    ]).catch(function () {}) : Promise.resolve();
    Promise.all([polices, chargerImage('blason')]).then(function (res) {
      var pages = dessinerCarte(produitsCarte(), res[1]);
      var pdf = pdfDepuisJpegs(pages, 1240, 1754);
      var nom = 'Carte-' + String((S.etat || S.carte).app).replace(/[^A-Za-z0-9À-ÿ]+/g, '-').replace(/^-|-$/g, '') + '.pdf';
      var d = $('#modale');
      d.classList.add('large');
      modale('Carte des produits', [
        { type: 'brut', value: '<img class="apercu-doc" src="' + pages[0] + '" alt="">' },
        { type: 'info', value: pages.length + ' page' + (pages.length > 1 ? 's' : '') + ' · format A4' },
        { type: 'brut', value: '<a class="btn primaire" style="text-align:center;text-decoration:none" href="' + pdf + '" download="' + esc(nom) + '">Télécharger le PDF</a>' }
      ], function (v, fin) { fin({ ok: true }); });
      $('#modale-ok').textContent = 'Fermer';
      $('#modale-annuler').classList.add('cache');
      d.addEventListener('close', function rz() {
        d.classList.remove('large'); $('#modale-ok').textContent = 'Enregistrer'; $('#modale-annuler').classList.remove('cache');
        d.removeEventListener('close', rz);
      });
    }).catch(function (err) { toast('Impossible de créer la carte : ' + (err && err.message || err), true); });
  }

  /* ---------- Commandes : lignes de produits ---------- */
  function ligneCommandeHtml() {
    var produits = S.etat.catalogue.filter(function (p) { return p.actif; });
    return '<div class="ligne-cmd">' +
      '<select data-l="produit" required>' + opts(produits.map(function (p) { return { id: p.id, label: libPrix(p) }; }), '', 'Choisir un produit…') + '</select>' +
      '<input data-l="quantite" type="number" step="any" min="0" placeholder="Qté" required>' +
      '<input data-l="prix" type="number" step="any" min="0" placeholder="Auto">' +
      '<button type="button" class="btn petit danger" data-act="cmd-ligne-moins" title="Retirer ce produit">✕</button></div>';
  }
  function lireLignesCommande() {
    return Array.prototype.map.call(document.querySelectorAll('#lignes-cmd .ligne-cmd'), function (l) {
      return {
        produitId: l.querySelector('[data-l=produit]').value,
        quantite: l.querySelector('[data-l=quantite]').value,
        prix: l.querySelector('[data-l=prix]').value
      };
    });
  }
  function majTotalCommande() {
    var t = 0, zc = document.querySelector('#f-commande [name=zone]'), z = zc ? zc.value : '';
    lireLignesCommande().forEach(function (l) {
      var p = trouver(S.etat.catalogue, l.produitId);
      var q = Number(String(l.quantite).replace(',', '.')) || 0;
      var x = String(l.prix).trim() === '' ? (p ? prixZone(p, z) * q : 0) : Number(String(l.prix).replace(',', '.')) || 0;
      t += x;
    });
    var el = $('#total-cmd'); if (el) el.textContent = argent(Math.round(t * 100) / 100);
  }
  function ajouterJours(iso, n) {
    var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  /**
   * Estime quand chaque commande en attente sera prête, dans l'ordre d'arrivée :
   * le stock actuel sert d'abord les plus anciennes, puis la production journalière comble le manque.
   * « extra » : lignes d'une commande en cours de saisie, placée après toutes les autres.
   */
  function planLivraisons(enCours, extra) {
    var cat = S.etat.catalogue, dispo = {}, besoin = {}, auj = S.etat.aujourdhui;
    // La réserve n'est jamais promise : si le stock est sous la réserve, la production la reconstitue d'abord.
    cat.forEach(function (p) { dispo[p.id] = Math.max(0, Number(p.stock) || 0) - (Number(p.reserve) || 0); });
    function estimer(lignes) {
      var jours = 0, bloque = [], utile = false;
      (lignes || []).forEach(function (l) {
        var p = trouver(cat, l.produitId), q = Number(String(l.quantite).replace(',', '.')) || 0;
        if (!p || q <= 0) return;
        utile = true;
        besoin[p.id] = (besoin[p.id] || 0) + q;
        var manque = besoin[p.id] - dispo[p.id];
        if (manque <= 0) return;
        if (!(p.prodJour > 0)) { if (bloque.indexOf(p.nom) < 0) bloque.push(p.nom); return; }
        jours = Math.max(jours, Math.ceil(manque / p.prodJour - 1e-9));
      });
      return { jours: jours, date: ajouterJours(auj, jours), bloque: bloque, utile: utile };
    }
    var res = {};
    enCours.forEach(function (c) { res[c.id] = estimer(c.lignes); });
    if (extra) res._nouvelle = estimer(extra);
    return res;
  }
  function celluleEstimation(est) {
    if (est.bloque.length) return '<span class="badge retard">Stock insuffisant</span><div class="note">sans production : ' + esc(est.bloque.join(', ')) + '</div>';
    return '<strong>' + dateFr(est.date) + '</strong> ' + (est.jours === 0 ? '<span class="badge jour">En stock</span>' : '<span class="note">(dans ' + est.jours + ' j)</span>');
  }
  function majEstimationCommande() {
    var f = $('#f-commande'), el = $('#estim-cmd');
    if (!f || !el) return;
    var enCours = S.etat.commandes.filter(function (c) { return c.statut === 'En attente'; });
    var est = planLivraisons(enCours, lireLignesCommande())._nouvelle;
    if (!est.utile) { el.innerHTML = 'La date « À livrer pour » se remplit seule d\'après le stock (hors réserve) et la production ; tu peux la changer.'; return; }
    if (est.bloque.length) {
      el.innerHTML = '<span class="neg">Stock insuffisant pour ' + esc(est.bloque.join(', ')) + ', et aucune production journalière n\'est renseignée : choisis la date à la main.</span>';
      return;
    }
    var champ = f.querySelector('[name=livrerPour]');
    if (champ.getAttribute('data-manuel') !== '1') champ.value = est.date;
    el.innerHTML = 'Estimation : prête le <strong>' + dateFr(est.date) + '</strong>' +
      (est.jours === 0 ? ' (tout est en stock, après les commandes déjà en attente).' : ' (dans ' + est.jours + ' jour(s), en passant après les ' + enCours.length + ' commande(s) en attente).') +
      (champ.getAttribute('data-manuel') === '1' ? ' <button type="button" class="btn petit" data-act="cmd-date-auto">Reprendre l\'estimation</button>' : '');
  }
  function majCommande() { majTotalCommande(); majEstimationCommande(); }
  function vueControleVente() {
    var e = S.etat, edit = a('stock.definir');
    var suivis = e.catalogue.filter(function (p) { return p.ctrlVente && p.maxVente; });
    var h = '<div class="carte"><h3>Contrôle de la quantité vendue</h3>' +
      '<p class="note" style="margin-bottom:10px">Au-delà du maximum, la vente affiche « ⚠ Attention : maximum de vente dépassé ». Ça ne concerne que la vente en cours (un maximum par client) et ça n\'empêche pas la vente.</p>';
    if (edit) {
      h += '<form id="f-ctrl-vente" class="form-ligne" style="margin-bottom:12px">' +
        '<label>Produit<select name="id" required>' + opts(e.catalogue.map(function (p) { return { id: p.id, label: p.nom }; }), '', 'Choisir…') + '</select></label>' +
        '<label style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="ctrlVente" style="width:auto"> Contrôler la quantité vendue</label>' +
        '<label>Maximum par vente<input name="maxVente" type="number" step="any" min="0" placeholder="Ex. : 10"></label>' +
        '<button class="btn primaire">Enregistrer</button></form>';
    }
    h += tableau(['Produit', '#Maximum par vente'].concat(edit ? ['#'] : []), suivis.map(function (p) {
      return '<tr><td>' + esc(p.nom) + '</td><td class="num"><strong>' + qte(p.maxVente) + '</strong></td>' +
        (edit ? '<td class="num"><button class="btn petit" data-act="ctrl-vente-off" data-id="' + p.id + '">Retirer le contrôle</button></td>' : '') + '</tr>';
    }), 'Aucun produit sous contrôle pour le moment.') + '</div>';
    return h;
  }
  function vueProduction() {
    var e = S.etat, edit = a('stock.definir');
    var produits = e.catalogue.filter(function (p) { return p.actif && (edit || p.prodJour > 0 || p.reserve > 0); });
    var champ = function (attr, v, id) { return '<input type="number" min="0" step="any" value="' + esc(v || 0) + '" ' + attr + '="' + id + '" style="width:100px">'; };
    var lignes = produits.map(function (p) {
      var libre = Math.max(0, Number(p.stock) || 0) - (p.reserve || 0);
      return '<tr><td>' + esc(p.nom) + '</td><td class="num">' + qte(p.stock) + '</td>' +
        '<td class="num">' + (edit ? champ('data-reserve', p.reserve, p.id) : qte(p.reserve)) + '</td>' +
        '<td class="num ' + (libre < 0 ? 'neg' : '') + '">' + qte(libre) + '</td>' +
        '<td class="num">' + (edit ? champ('data-prodjour', p.prodJour, p.id) : qte(p.prodJour)) + '</td>' +
        (edit ? '<td class="num"><button class="btn petit" data-act="prod-jour" data-id="' + p.id + '">Enregistrer</button></td>' : '') + '</tr>';
    });
    var ent = ['Produit', '#En stock', '#Réserve', '#Libre pour commandes', '#Production / jour'];
    if (edit) ent.push('#');
    return '<div class="carte"><h3>Production et réserve</h3><p class="note" style="margin-bottom:10px">La réserve reste toujours dans le stock : elle n\'est jamais promise aux commandes. La production journalière sert à estimer les dates de livraison (elle reconstitue d\'abord la réserve si le stock est en dessous).' +
      (edit ? ' Mets 0 pour un produit sans réserve ou qui n\'est pas produit.' : ' Modifiable par l\'Intendant.') + '</p>' +
      tableau(ent, lignes, 'Aucune production ni réserve renseignée.') + '</div>';
  }
  function detailLignes(c) {
    return (c.lignes || []).map(function (l) { return qte(l.quantite) + ' × ' + esc(l.produit); }).join('<br>');
  }

  /* ---------- Devis et factures (image .jpeg) ---------- */
  function hexa(ctx, cx, cy, r) {
    ctx.beginPath();
    for (var i = 0; i < 6; i++) {
      var a = Math.PI / 180 * (60 * i - 90);
      ctx[i ? 'lineTo' : 'moveTo'](cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
    ctx.closePath();
  }
  function couper(ctx, texte, largeur) {
    texte = String(texte || '');
    if (ctx.measureText(texte).width <= largeur) return texte;
    while (texte.length > 1 && ctx.measureText(texte + '…').width > largeur) texte = texte.slice(0, -1);
    return texte + '…';
  }
  function dessinerDocument(type, c, sceauImg, blasonImg) {
    var e = S.etat, facture = type === 'facture';
    var lignes = c.lignes || [], rowH = 60;
    var W = 1240, H = Math.max(1100, 1080 + lignes.length * rowH);
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var x = cv.getContext('2d');
    var serif = '"STIX Two Text", "Times New Roman", serif', sans = serif;
    function texte(t, px, py, police, couleur, align) {
      x.font = /italic/.test(police) ? police : 'italic ' + police; x.fillStyle = couleur; x.textAlign = align || 'left'; x.fillText(t, px, py);
    }
    // Fond parchemin et alvéoles
    var g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#fdf7e8'); g.addColorStop(1, '#f6e8c6');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(201,154,58,.10)'; x.lineWidth = 1.5;
    for (var hy = 0; hy < H + 60; hy += 84) for (var hx = 0; hx < W + 60; hx += 97) {
      hexa(x, hx + ((hy / 84) % 2 ? 48 : 0), hy, 48); x.stroke();
    }
    // Cadre
    x.strokeStyle = '#d99a1e'; x.lineWidth = 4; x.strokeRect(28, 28, W - 56, H - 56);
    x.strokeStyle = 'rgba(168,108,12,.5)'; x.lineWidth = 1.5; x.strokeRect(42, 42, W - 84, H - 84);
    // Bandeau
    var b = x.createLinearGradient(0, 42, 0, 272); b.addColorStop(0, '#3a2614'); b.addColorStop(1, '#24170b');
    x.fillStyle = b; x.fillRect(42, 42, W - 84, 230);
    x.fillStyle = '#d99a1e'; x.fillRect(42, 272, W - 84, 6);
    // Blason : image enregistrée, ou alvéole dorée par défaut
    if (blasonImg) {
      var bz = 190, br = Math.min(bz / blasonImg.width, bz / blasonImg.height);
      var bw = blasonImg.width * br, bh = blasonImg.height * br;
      x.save(); x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 12;
      x.drawImage(blasonImg, 150 - bw / 2, 157 - bh / 2, bw, bh);
      x.restore();
    } else {
    hexa(x, 150, 157, 78); x.fillStyle = '#2b1d0e'; x.fill(); x.strokeStyle = '#d99a1e'; x.lineWidth = 5; x.stroke();
    var m = x.createLinearGradient(0, 100, 0, 215); m.addColorStop(0, '#f7d377'); m.addColorStop(.6, '#d99a1e'); m.addColorStop(1, '#a86c0c');
    hexa(x, 150, 157, 56); x.fillStyle = m; x.fill();
    x.beginPath(); x.moveTo(150, 120); x.bezierCurveTo(165, 142, 175, 156, 175, 168); x.arc(150, 168, 25, 0, Math.PI); x.bezierCurveTo(125, 156, 135, 142, 150, 120);
    x.fillStyle = 'rgba(255,246,216,.9)'; x.fill();
    }
    texte(S.etat.app, 258, 150, '700 52px ' + serif, '#f3e3bf');
    if ('letterSpacing' in x) x.letterSpacing = '6px';
    texte('DOMAINE APICOLE · BORDECIEL', 260, 198, '500 22px ' + serif, '#f3c75a');
    if ('letterSpacing' in x) x.letterSpacing = '0px';
    texte(facture ? 'FACTURE' : 'DEVIS', W - 84, 150, '700 64px ' + serif, '#f3c75a', 'right');
    texte('N° ' + (facture ? 'F-' : 'D-') + c.id, W - 84, 198, '500 24px ' + serif, '#e9d4a6', 'right');
    // Informations
    function info(lib, val, px, py) {
      texte(lib.toUpperCase(), px, py, '700 19px ' + sans, '#a86c0c');
      x.font = 'italic 700 32px ' + sans;
      texte(couper(x, val || '—', 470), px, py + 40, '700 32px ' + sans, '#2b1d0e');
    }
    info('Client', c.client, 90, 350);
    if (ZONES_LIB[c.zone]) info('Tarif', ZONES_LIB[c.zone], 950, 350);
    info('Lieu de vie / de travail', c.lieu, 90, 450);
    info(facture ? 'Date de facture' : 'Date du devis', dateFr(facture ? (c.livreLe || e.aujourdhui) : e.aujourdhui), 700, 350);
    info('Commandé le', dateFr(c.date), 700, 450);
    info(facture ? 'Livré le' : 'À livrer pour', dateFr(facture ? (c.livreLe || c.livrerPour) : c.livrerPour), 950, 450);
    // Tableau
    var y = 600;
    texte('PRODUIT', 90, y, '700 21px ' + serif, '#a86c0c');
    texte('QTÉ', 720, y, '700 21px ' + serif, '#a86c0c', 'right');
    texte('PRIX UNIT.', 930, y, '700 21px ' + serif, '#a86c0c', 'right');
    texte('TOTAL', 1150, y, '700 21px ' + serif, '#a86c0c', 'right');
    x.fillStyle = '#d99a1e'; x.fillRect(80, y + 16, W - 160, 3);
    y += 22;
    lignes.forEach(function (l, i) {
      if (i % 2) { x.fillStyle = 'rgba(243,199,90,.16)'; x.fillRect(80, y, W - 160, rowH); }
      var bas = y + rowH / 2 + 10;
      x.font = 'italic 500 28px ' + sans;
      texte(couper(x, l.produit, 560), 90, bas, '500 28px ' + sans, '#2b1d0e');
      texte(qte(l.quantite), 720, bas, '500 28px ' + sans, '#2b1d0e', 'right');
      texte(argent(l.quantite ? l.prix / l.quantite : 0), 930, bas, '500 28px ' + sans, '#7a6347', 'right');
      texte(argent(l.prix), 1150, bas, '700 28px ' + sans, '#2b1d0e', 'right');
      x.fillStyle = 'rgba(227,209,168,.9)'; x.fillRect(80, y + rowH - 1, W - 160, 1);
      y += rowH;
    });
    // Total
    y += 34;
    var t = x.createLinearGradient(0, y, 0, y + 96); t.addColorStop(0, '#f7d377'); t.addColorStop(1, '#d99a1e');
    x.fillStyle = t; x.fillRect(700, y, 460, 96);
    x.strokeStyle = '#a86c0c'; x.lineWidth = 2; x.strokeRect(700, y, 460, 96);
    texte('TOTAL', 730, y + 60, '700 28px ' + serif, '#24170b');
    var taille = 44;
    do { x.font = 'italic 700 ' + taille + 'px ' + serif; taille -= 2; } while (taille > 20 && x.measureText(argent(c.prix)).width > 265);
    texte(argent(c.prix), 1130, y + 64, x.font, '#24170b', 'right');
    // Sceau (s'il a été enregistré) ou tampon par défaut
    if (sceauImg) {
      var sw = 210, sh = sw * sceauImg.height / sceauImg.width;
      x.save(); x.translate(195, y + 82); x.rotate(-0.08);
      x.shadowColor = 'rgba(60,20,0,.25)'; x.shadowBlur = 10; x.shadowOffsetY = 4;
      x.drawImage(sceauImg, -sw / 2, -sh / 2, sw, sh);
      x.restore();
      if (facture) {
        texte('Acquitté le ' + dateFr(c.livreLe || e.aujourdhui), 330, y + 44, '700 26px ' + serif, '#8a2a16');
        texte('Paiement reçu à la livraison.', 330, y + 80, 'italic 500 24px ' + sans, '#7a6347');
      } else {
        texte('Valable jusqu\'au ' + dateFr(c.livrerPour) + '.', 330, y + 44, 'italic 500 24px ' + sans, '#7a6347');
        texte('Paiement à la livraison.', 330, y + 80, 'italic 500 24px ' + sans, '#7a6347');
      }
    } else if (facture) {
      x.save(); x.translate(300, y + 60); x.rotate(-0.18);
      x.strokeStyle = 'rgba(163,54,31,.8)'; x.lineWidth = 6;
      x.beginPath(); x.arc(0, 0, 92, 0, Math.PI * 2); x.stroke();
      x.lineWidth = 2; x.beginPath(); x.arc(0, 0, 78, 0, Math.PI * 2); x.stroke();
      texte('ACQUITTÉ', 0, 10, '700 32px ' + serif, 'rgba(163,54,31,.85)', 'center');
      texte(dateFr(c.livreLe || e.aujourdhui), 0, 46, '700 20px ' + sans, 'rgba(163,54,31,.85)', 'center');
      x.restore();
    } else {
      texte('Devis valable jusqu\'au ' + dateFr(c.livrerPour) + '.', 90, y + 40, 'italic 500 24px ' + sans, '#7a6347');
      texte('Le paiement se fait à la livraison.', 90, y + 76, 'italic 500 24px ' + sans, '#7a6347');
    }
    // Pied de page
    var py = H - 180;
    x.fillStyle = '#d99a1e'; x.fillRect(80, py, W - 160, 2);
    texte((facture ? 'Merci de votre confiance.' : 'Au plaisir de vous servir.'), W / 2, py + 52, 'italic 500 28px ' + sans, '#3a2614', 'center');
    texte(e.moi.nom === e.moi.roleLabel ? 'Établi par le ' + e.moi.roleLabel + ' — ' + S.etat.app : 'Établi par ' + e.moi.nom + ' · ' + e.moi.roleLabel + ' — ' + S.etat.app, W / 2, py + 92, '500 22px ' + sans, '#7a6347', 'center');
    for (var k = 0; k < 5; k++) { hexa(x, W / 2 - 80 + k * 40, py + 130, 12); x.fillStyle = k === 2 ? '#d99a1e' : 'rgba(217,154,30,.45)'; x.fill(); }
    return cv.toDataURL('image/jpeg', 0.92);
  }
  /* ---------- Images des documents (sceau, blason) : chargement et préparation ---------- */
  var IMAGES = {};
  function chargerImage(nom) {
    if (!S.etat && nom !== 'blason') return Promise.resolve(null);
    var v = (S.etat || S.carte || {})[nom + 'Version'] || '';
    if (!v) return Promise.resolve(null);
    if (IMAGES[nom] && IMAGES[nom].version === v) return Promise.resolve(IMAGES[nom].img);
    return new Promise(function (ok) {
      google.script.run.withSuccessHandler(function (r) {
        if (!r || !r.ok || !r.image) return ok(null);
        var im = new Image();
        im.onload = function () { IMAGES[nom] = { version: v, img: im }; ok(im); };
        im.onerror = function () { ok(null); };
        im.src = r.image;
      }).withFailureHandler(function () { ok(null); })[S.etat ? 'imageDoc' : 'blasonPublic'](S.jeton, nom);
    });
  }
  function chargerSceau() { return chargerImage('sceau'); }
  /**
   * Prépare l'image choisie : si elle a déjà un fond transparent, on le garde ;
   * sinon on retire le fond blanc. Puis on recadre et on réduit.
   */
  function preparerImage(fichier, largeurMax) {
    return new Promise(function (ok, ko) {
      var lecteur = new FileReader();
      lecteur.onerror = function () { ko(new Error('Lecture du fichier impossible.')); };
      lecteur.onload = function () {
        var im = new Image();
        im.onerror = function () { ko(new Error('Ce fichier n\'est pas une image lisible.')); };
        im.onload = function () {
          var cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
          var x = cv.getContext('2d'); x.drawImage(im, 0, 0);
          var d = x.getImageData(0, 0, cv.width, cv.height), p = d.data, i;
          var transparente = false;
          for (i = 3; i < p.length; i += 4) { if (p[i] < 250) { transparente = true; break; } }
          var minX = cv.width, minY = cv.height, maxX = -1, maxY = -1;
          for (i = 0; i < p.length; i += 4) {
            if (!transparente) {
              var ecart = 255 - Math.min(p[i], p[i + 1], p[i + 2]);
              p[i + 3] = Math.min(p[i + 3], Math.max(0, Math.min(1, (ecart - 18) / 60)) * 255);
            }
            if (p[i + 3] > 20) {
              var k = i / 4, px = k % cv.width, py = Math.floor(k / cv.width);
              if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py;
            }
          }
          if (maxX < 0) return ko(new Error('L\'image semble vide.'));
          x.putImageData(d, 0, 0);
          var w = maxX - minX + 1, h = maxY - minY + 1, larg = Math.min(largeurMax, w);
          var out = document.createElement('canvas'); out.width = larg; out.height = Math.round(h * larg / w);
          var ox = out.getContext('2d'); ox.imageSmoothingQuality = 'high';
          ox.drawImage(cv, minX, minY, w, h, 0, 0, out.width, out.height);
          var url = out.toDataURL('image/webp', 0.9);
          if (url.indexOf('data:image/webp') !== 0) url = out.toDataURL('image/png');
          ok(url);
        };
        im.src = lecteur.result;
      };
      lecteur.readAsDataURL(fichier);
    });
  }
  function carteImagesDocuments() {
    var e = S.etat;
    var bloc = function (nom, titre, explication, vide) {
      var v = e[nom + 'Version'];
      return '<div class="sceau-reglage" style="margin-bottom:14px">' +
        '<div class="sceau-apercu' + (nom === 'blason' ? ' sombre' : '') + '" id="apercu-' + nom + '">' + (v ? '<span class="note">Chargement…</span>' : '<span class="note">' + vide + '</span>') + '</div>' +
        '<div><h3 style="margin-bottom:6px">' + titre + '</h3><p class="note" style="margin-bottom:10px">' + explication + '</p>' +
        '<label class="btn" style="display:inline-block;text-transform:none;letter-spacing:0;font-size:1rem;color:var(--cire)">Choisir une image…' +
        '<input type="file" data-image-fichier="' + nom + '" accept="image/*" style="display:none"></label> ' +
        (v ? '<button class="btn danger" data-act="image-retirer" data-nom="' + nom + '">Retirer</button>' : '') + '</div></div>';
    };
    return '<div class="carte"><h2>Nom de l\'appli</h2>' +
      '<form id="f-app-nom" class="form-ligne" style="max-width:520px"><label>Nom affiché en haut à gauche' +
      '<input name="nom" maxlength="60" value="' + esc(e.app) + '" required></label>' +
      '<button class="btn">Enregistrer</button></form>' +
      '<p class="note">Utilisé aussi sur l\'écran de connexion, l\'onglet du navigateur, les documents PDF et les messages Discord.</p></div>' +
      '<div class="carte"><h2>Images des devis et factures</h2>' +
      bloc('blason', 'Blason (en haut à gauche)', 'Remplace l\'alvéole dorée du bandeau. Un fond transparent est conservé tel quel.', 'Alvéole par défaut') +
      bloc('sceau', 'Sceau (en bas)', 'Apposé à côté du total. Un fond blanc est retiré automatiquement.', 'Tampon par défaut') +
      '</div>';
  }

  /** Image .jpeg (data URL) d'un devis ou d'une facture, une fois polices et sceau chargés. */
  function imageDocument(type, c) {
    var polices = document.fonts ? Promise.all([
      document.fonts.load('italic 400 20px "STIX Two Text"'), document.fonts.load('italic 500 20px "STIX Two Text"'),
      document.fonts.load('italic 700 20px "STIX Two Text"')
    ]).catch(function () {}) : Promise.resolve();
    return Promise.all([polices, chargerImage('sceau'), chargerImage('blason')]).then(function (res) { return dessinerDocument(type, c, res[1], res[2]); });
  }
  /** Après l'enregistrement d'une commande : envoie son devis en image sur Discord. */
  function envoyerDevisDiscord(id) {
    var c = trouver(S.etat.commandes, id);
    var envoyer = function (image) { appeler('commande.devisDiscord', { id: id, image: image || '' }); };
    if (!c) return envoyer('');
    imageDocument('devis', c).then(envoyer, function () { envoyer(''); });
  }

  function genererDocument(type, c) {
    imageDocument(type, c).then(function (url) {
      var nom = (type === 'facture' ? 'Facture' : 'Devis') + '-' + c.id + '-' + String(c.client).replace(/[^\wÀ-ſ-]+/g, '_') + '.jpg';
      var d = $('#modale');
      d.classList.add('large');
      modale((type === 'facture' ? 'Facture' : 'Devis') + ' — ' + c.client, [
        { type: 'brut', value: '<img class="apercu-doc" src="' + url + '" alt="">' },
        { type: 'brut', value: '<a class="btn primaire" style="text-align:center;text-decoration:none" href="' + url + '" download="' + esc(nom) + '">Télécharger le .jpeg</a>' },
        { type: 'info', value: 'Si le téléchargement ne démarre pas : clic droit (ou appui long) sur l\'image, puis « Enregistrer l\'image ».' }
      ], function (v, fin) { fin({ ok: true }); });
      $('#modale-ok').textContent = 'Fermer';
      $('#modale-annuler').classList.add('cache');
      d.addEventListener('close', function rz() {
        d.classList.remove('large'); $('#modale-ok').textContent = 'Enregistrer'; $('#modale-annuler').classList.remove('cache');
        d.removeEventListener('close', rz);
      });
    });
  }

  /** Un non-Thane ne peut ni toucher au Thane ni à son propre compte. */
  function protege(c) {
    var m = S.etat.moi.role;
    if (m === 'proprio') return false;
    if (m === 'thane') return c.role === 'proprio';
    return c.role === 'thane' || c.role === 'proprio' || c.identifiant === S.etat.moi.identifiant;
  }
  function rolesPermis() {
    var m = S.etat.moi.role;
    return S.etat.roles.filter(function (r) { return m === 'proprio' || (r.id !== 'proprio' && (m === 'thane' || r.id !== 'thane')); });
  }

  function vueGrades() {
    var e = S.etat;
    var grades = e.roles.filter(function (r) { return r.id !== 'thane' && r.id !== 'proprio'; });
    var labels = {}; e.roles.forEach(function (r) { labels[r.id] = r.label; });
    var lignes = e.comptes.filter(function (c) { return c.actif; }).map(function (c) {
      var fixe = c.role === 'thane' || c.role === 'proprio' || c.identifiant === e.moi.identifiant;
      return '<tr><td>' + esc(c.nom) + '</td><td>' + (fixe ? esc(labels[c.role] || c.role) + (c.identifiant === e.moi.identifiant ? ' <span class="note">(toi)</span>' : '')
        : '<select data-grade="' + c.id + '" style="max-width:200px">' + opts(grades, c.role) + '</select>') + '</td></tr>';
    });
    return '<div class="carte"><h2>Grades des membres</h2><p class="note" style="margin-bottom:10px">Choisis un nouveau grade dans la liste : il s\'applique tout de suite. <strong>Intendant</strong> : chiffres, dépenses, effectifs, historique et grades · <strong>Vendeur</strong> : catalogue, stock, ventes et commandes.</p>' +
      tableau(['Membre', 'Grade'], lignes, 'Aucun membre.') + '</div>';
  }

  function tableJournal() {
    var f = S.filtreJournal, t = f.texte.trim().toLowerCase();
    var suppr = a('journal.suppr');
    var lignes = (S.etat.journal || []).map(function (x, i) { return { x: x, i: i }; }).filter(function (o) {
      var x = o.x;
      return (!f.par || x.par === f.par) && (!f.action || x.action === f.action) &&
        (!t || (x.par + ' ' + x.action + ' ' + x.details).toLowerCase().indexOf(t) >= 0);
    }).map(function (o) {
      var x = o.x, q = String(x.quand).split(' à ');
      return '<tr><td style="white-space:nowrap">' + dateFr(q[0]) + ' <span class="note">' + esc((q[1] || '').slice(0, 5)) + '</span></td>' +
        '<td>' + esc(x.par) + '</td><td><strong>' + esc(x.action) + '</strong></td><td>' + esc(x.details) + '</td>' +
        (suppr ? '<td class="num"><button class="btn petit danger" data-act="journal-suppr" data-i="' + o.i + '" title="Supprimer cette ligne">✕</button></td>' : '') + '</tr>';
    });
    return tableau(suppr ? ['Date', 'Membre', 'Action', 'Détails', '#'] : ['Date', 'Membre', 'Action', 'Détails'], lignes, 'Aucune action ne correspond.');
  }

  /* ---------- Interactions ---------- */
  function trouver(liste, id) { return (liste || []).filter(function (x) { return x.id === id; })[0]; }
  function soumettre(id, action, apres) {
    var f = $(id);
    if (!f) return;
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var btn = f.querySelector('button'); btn.disabled = true;
      appeler(action, lireForm(f), function (r) { btn.disabled = false; if (r.ok && apres) apres(); });
    });
  }

  function brancher() {
    soumettre('#f-produit', 'catalogue.ajouter');
    var fcv = $('#f-ctrl-vente');
    if (fcv) {
      var selP = fcv.querySelector('[name=id]'), caseC = fcv.querySelector('[name=ctrlVente]'), champM = fcv.querySelector('[name=maxVente]');
      selP.addEventListener('change', function () {
        var p = trouver(S.etat.catalogue, selP.value);
        caseC.checked = !!(p && p.ctrlVente); champM.value = p && p.maxVente ? p.maxVente : '';
      });
      fcv.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var v = lireForm(fcv);
        if (v.ctrlVente && !(Number(v.maxVente) > 0)) { toast('Indique le maximum par vente.', true); return; }
        appeler('produit.controleVente', { id: v.id, ctrlVente: v.ctrlVente, maxVente: v.maxVente });
      });
    }
    var fv = $('#f-vente');
    if (fv) {
      var depasse = function () {
        var v = lireForm(fv), p = trouver(S.etat.catalogue, v.produitId), q = Number(String(v.quantite).replace(',', '.'));
        return p && p.ctrlVente && p.maxVente > 0 && q > p.maxVente ? { p: p, q: q } : null;
      };
      var majAlerte = function () {
        var d = depasse(), el = $('#alerte-max-vente');
        if (!el) return;
        if (d) { el.textContent = '⚠ Attention : maximum de vente dépassé — ' + qte(d.q) + ' × ' + d.p.nom + ' pour un maximum de ' + qte(d.p.maxVente) + ' par client.'; el.classList.remove('cache'); }
        else el.classList.add('cache');
      };
      fv.addEventListener('input', majAlerte);
      fv.addEventListener('change', majAlerte);
      fv.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var v = lireForm(fv), d = depasse(), btn = fv.querySelector('button.primaire');
        var envoyer = function (fin) { btn.disabled = true; appeler('vente.ajouter', v, function (r) { btn.disabled = false; if (fin) fin(r); }); };
        if (!d) return envoyer();
        modale('⚠ Attention : maximum de vente dépassé', [
          { type: 'info', classe: 'erreur', value: qte(d.q) + ' × ' + d.p.nom + ' pour ' + (v.acheteur || 'ce client') + ', alors que le maximum est de ' + qte(d.p.maxVente) + ' par vente.' },
          { type: 'info', value: 'Tu peux quand même enregistrer la vente.' }
        ], function (x, fin) { envoyer(fin); });
        $('#modale-ok').textContent = 'Enregistrer quand même';
        $('#modale').addEventListener('close', function rz() { $('#modale-ok').textContent = 'Enregistrer'; $('#modale').removeEventListener('close', rz); });
      });
    }
    var fc = $('#f-commande');
    if (fc) {
      fc.addEventListener('input', majCommande);
      fc.addEventListener('change', majCommande);
      var champLivr = fc.querySelector('[name=livrerPour]');
      champLivr.addEventListener('input', function () { champLivr.setAttribute('data-manuel', '1'); });
      fc.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var v = lireForm(fc);
        v.lignes = lireLignesCommande();
        var btn = fc.querySelector('button.primaire'); btn.disabled = true;
        if (!v.livraisonOuverte && !v.livreurId) { toast('Choisis qui fait la livraison, ou coche « Qui peut faire la livraison ? ».', true); return; }
        appeler('commande.ajouter', { date: v.date, client: v.client, lieu: v.lieu, zone: v.zone, livrerPour: v.livrerPour, heureLivraison: v.heureLivraison, livreurId: v.livreurId, livraisonOuverte: v.livraisonOuverte, lignes: v.lignes, devisSuivra: true }, function (r) {
          btn.disabled = false;
          if (r.ok && r.discord && r.id) envoyerDevisDiscord(r.id);
        });
      });
    }
    soumettre('#f-depense', 'depense.ajouter');
    soumettre('#f-treso', 'tresorerie.ajouter');
    soumettre('#f-effectif', 'effectif.ajouter');
    soumettre('#f-compte', 'compte.ajouter');
    soumettre('#f-discord', 'discord.definir');
    soumettre('#f-discord-recolte', 'discord.recolte.definir');
    Array.prototype.forEach.call(document.querySelectorAll('[data-grade]'), function (sel) {
      sel.addEventListener('change', function () { appeler('compte.grade', { id: sel.getAttribute('data-grade'), role: sel.value }); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-filtre]'), function (el) {
      el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', function () {
        S.filtreJournal[el.getAttribute('data-filtre')] = el.value;
        var t = $('#table-journal'); if (t) t.innerHTML = tableJournal();
      });
    });
    var cs = $('#choix-semaine-treso');
    if (cs) cs.addEventListener('change', function () { chargerSemaineTreso(cs.value); });
    soumettre('#f-taxe', 'taxe.definir');
    soumettre('#f-recolte', 'recolte.ajouter', function () { S.recoltePre = null; });
    soumettre('#f-app-nom', 'app.nom');
    var fr = $('#f-recette');
    if (fr) {
      fr.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var nouvelle = S.recetteEdit === 'nouvelle';
        var v = { nom: fr.nom.value, entrees: lireLignesRecette('entrees'), sorties: lireLignesRecette('sorties') };
        if (!nouvelle) v.id = S.recetteEdit;
        var btn = fr.querySelector('button.primaire'); btn.disabled = true;
        appeler(nouvelle ? 'recette.ajouter' : 'recette.modifier', v, function (r) {
          btn.disabled = false;
          if (r.ok) { S.recetteEdit = null; rendre(); }
        });
      });
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-image-fichier]'), function (inp) {
      var nom = inp.getAttribute('data-image-fichier');
      inp.addEventListener('change', function () {
        if (!inp.files || !inp.files[0]) return;
        toast('Préparation de l\'image…');
        preparerImage(inp.files[0], nom === 'blason' ? 360 : 320).then(function (url) { appeler('image.definir', { nom: nom, image: url }); })
          .catch(function (err) { toast(err.message, true); });
      });
      chargerImage(nom).then(function (im) {
        var ap = $('#apercu-' + nom);
        if (ap && im) ap.innerHTML = '<img src="' + im.src + '" alt="">';
      });
    });
    var cat = $('#dep-cat');
    if (cat) {
      var maj = function () { $('#dep-employe').classList.toggle('cache', cat.value !== 'Salaire'); };
      cat.addEventListener('change', maj); maj();
    }
  }

  $('#vue').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act'), id = b.getAttribute('data-id'), e = S.etat;
    var saisie = function () {
      var inp = $('[data-qte="' + id + '"]');
      var v = inp && inp.value.trim();
      if (!v) { toast('Indique une quantité.', true); return null; }
      return v;
    };
    switch (act) {
      case 'cloturer':
        return confirmer('Clôturer la semaine ? Elle sera archivée, les ventes et dépenses repartiront à zéro ; le stock est conservé.', 'semaine.cloturer', {});
      case 'ctrl-vente-off':
        return confirmer('Retirer le contrôle de la quantité vendue pour « ' + trouver(e.catalogue, id).nom + ' » ?', 'produit.controleVente', { id: id, ctrlVente: false });
      case 'prod-modif':
        var p = trouver(e.catalogue, id);
        return modale('Modifier le produit', [
          { name: 'nom', label: 'Nom', value: p.nom },
          { name: 'prix', label: 'Prix Brèche (' + e.devise + ')', type: 'number', value: p.prix },
          { name: 'prixHors', label: 'Prix hors Brèche (' + e.devise + ')', type: 'number', value: p.prixHors || p.prix },
          { name: 'actif', label: 'Disponible à la vente', type: 'checkbox', value: p.actif }
        ], function (v, fin) { v.id = id; appeler('catalogue.modifier', v, fin); });
      case 'prod-suppr':
        return confirmer('Supprimer « ' + trouver(e.catalogue, id).nom + ' » du catalogue ?', 'catalogue.supprimer', { id: id });
      case 'stock-plus':
      case 'stock-moins':
        var q = saisie(); if (q === null) return;
        return appeler('stock.ajuster', { produitId: id, delta: act === 'stock-plus' ? q : '-' + q });
      case 'stock-definir':
        var q2 = saisie(); if (q2 === null) return;
        return appeler('stock.definir', { produitId: id, quantite: q2 });
      case 'vente-suppr':
        return confirmer('Supprimer cette vente ?' + (true ? ' La quantité sera remise en stock.' : ''), 'vente.supprimer', { id: id });
      case 'cmd-livrer':
        var cl = trouver(e.commandes, id);
        return confirmer('Livrer la commande de ' + cl.client + ' (' + cl.lignes.map(function (l) { return qte(l.quantite) + ' × ' + l.produit; }).join(', ') + ' — ' + argent(cl.prix) + ') ? Les ventes seront enregistrées.', 'commande.livrer', { id: id });
      case 'cmd-prendre':
        return appeler('commande.prendreLivraison', { id: id });
      case 'cmd-lacher':
        return confirmer('Te retirer de cette livraison ? Elle redeviendra « Qui peut livrer ? ».', 'commande.lacherLivraison', { id: id });
      case 'cmd-ligne-plus':
        $('#lignes-cmd').insertAdjacentHTML('beforeend', ligneCommandeHtml());
        return;
      case 'cmd-ligne-moins':
        if (document.querySelectorAll('#lignes-cmd .ligne-cmd').length > 1) b.closest('.ligne-cmd').remove();
        else toast('Une commande doit contenir au moins un produit.', true);
        return majCommande();
      case 'cmd-date-auto':
        $('#f-commande [name=livrerPour]').removeAttribute('data-manuel');
        return majEstimationCommande();
      case 'prod-jour':
        var champPj = document.querySelector('[data-prodjour="' + id + '"]'), champRs = document.querySelector('[data-reserve="' + id + '"]');
        return appeler('production.definir', { produitId: id, quantite: champPj ? champPj.value : '', reserve: champRs ? champRs.value : '' });
      case 'discord-tester':
        return appeler('discord.tester', {});
      case 'discord-devis-test':
        var dj = new Date(e.aujourdhui + 'T12:00:00'); dj.setDate(dj.getDate() + 3);
        var exemple = {
          id: 'C8F2A91B0', date: e.aujourdhui, client: 'Gilfanion Orofin', lieu: 'Dent de Faldar', zone: '', prix: 980,
          livrerPour: dj.getFullYear() + '-' + ('0' + (dj.getMonth() + 1)).slice(-2) + '-' + ('0' + dj.getDate()).slice(-2),
          lignes: [
            { produit: 'Pot de miel Commerces Extérieurs', quantite: 200, prix: 400 },
            { produit: 'Rayon de miel Sauvages', quantite: 30, prix: 180 },
            { produit: 'Sucrelune', quantite: 16, prix: 400 }
          ]
        };
        toast('Préparation du devis d\'exemple…');
        return imageDocument('devis', exemple).then(function (image) { appeler('discord.testerDevis', { image: image }); },
          function () { toast('Impossible de générer l\'image du devis.', true); });
      case 'discord-recolte-tester':
        return appeler('discord.recolte.tester', {});
      case 'discord-recolte-retirer':
        return confirmer('Désactiver les annonces de la récolte sur Discord ?', 'discord.recolte.retirer', {});
      case 'discord-retirer':
        return confirmer('Désactiver les notifications Discord ?', 'discord.retirer', {});
      case 'image-retirer':
        var nomImg = b.getAttribute('data-nom');
        return confirmer('Retirer le ' + (nomImg === 'blason' ? 'blason' : 'sceau') + ' ? Les documents reprendront l\'image par défaut.', 'image.retirer', { nom: nomImg });
      case 'sceau-retirer':
        return confirmer('Retirer le sceau ? Les documents utiliseront le tampon par défaut.', 'sceau.retirer', {});
      case 'journal-suppr':
        var ent = (e.journal || [])[Number(b.getAttribute('data-i'))];
        if (!ent) return;
        return confirmer('Supprimer du journal « ' + ent.action + ' » de ' + ent.par + ' (' + String(ent.quand).replace(' à ', ' ') + ') ?', 'journal.supprimer',
          { quand: ent.quand, par: ent.par, action: ent.action, details: ent.details });
      case 'rec-nouvelle':
        S.recetteEdit = 'nouvelle'; return rendre();
      case 'rec-modif':
        S.recetteEdit = id; return rendre();
      case 'rec-annuler':
        S.recetteEdit = null; return rendre();
      case 'rec-ligne-plus':
        $('#rec-' + b.getAttribute('data-cible')).insertAdjacentHTML('beforeend', ligneRecetteHtml());
        return;
      case 'rec-ligne-moins':
        var bloc = b.closest('#rec-entrees, #rec-sorties');
        if (bloc.querySelectorAll('.ligne-rec').length > 1) b.closest('.ligne-rec').remove();
        else toast('Il faut au moins un produit de chaque côté.', true);
        return;
      case 'rec-suppr':
        return confirmer('Supprimer la recette « ' + trouver(e.recettes, id).nom + ' » ?', 'recette.supprimer', { id: id });
      case 'fabriquer':
        var rc = trouver(e.recettes, id);
        var nf = parseInt(($('[data-fois="' + id + '"]') || {}).value, 10) || 1;
        var plat = function (l) { return l.map(function (x) { return qte(x.quantite * nf) + ' × ' + nomProduit(x.produitId); }).join(', '); };
        return confirmer('Fabriquer ' + (nf > 1 ? nf + ' × ' : '') + rc.nom + ' ? Retire : ' + plat(rc.entrees) + ' — Ajoute : ' + plat(rc.sorties) + '.', 'fabrication.lancer', { recetteId: id, fois: nf });
      case 'cmd-devis':
        return genererDocument('devis', trouver(e.commandes, id));
      case 'cmd-facture':
        return genererDocument('facture', trouver(e.commandes, id));
      case 'cmd-annuler':
        return confirmer('Annuler la commande de ' + trouver(e.commandes, id).client + ' ?', 'commande.annuler', { id: id });
      case 'cmd-suppr':
        return confirmer('Supprimer définitivement cette commande de la liste ?', 'commande.supprimer', { id: id });
      case 'dep-suppr':
        return confirmer('Supprimer cette dépense ?', 'depense.supprimer', { id: id });
      case 'treso-suppr':
        return confirmer('Supprimer cette opération de trésorerie ?', 'tresorerie.supprimer', { id: id });
      case 'verser-benefice':
      case 'payer-taxe':
        var f = $('#f-treso'), ra = S.rapportAffiche;
        if (!f || !ra) return;
        if (act === 'payer-taxe') {
          f.libelle.value = 'Taxe ' + qte(ra.taux) + ' % — semaine du ' + dateFr(ra.debut);
          f.sens.value = 'retrait'; f.montant.value = ra.taxe;
        } else {
          f.libelle.value = 'Bénéfice après taxe — semaine du ' + dateFr(ra.debut);
          f.sens.value = ra.net < 0 ? 'retrait' : 'ajout'; f.montant.value = Math.abs(ra.net);
        }
        f.montant.focus(); f.scrollIntoView({ block: 'center' });
        return;
      case 'recolte-sem':
        var dir = Number(id);
        S.semRecolte = dir === 0 ? 0 : Math.max(-1, Math.min(6, (S.semRecolte || 0) + dir)); S.recoltePre = null;
        return rendre();
      case 'recolte-case':
        var pc = String(id).split('|');
        S.recoltePre = { date: pc[0], m: Number(pc[1]) }; rendre();
        var frc = $('#f-recolte'); if (frc) frc.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      case 'recolte-suppr':
        return confirmer('Retirer ce créneau de récolte ?', 'recolte.supprimer', { id: id });
      case 'carte-pdf':
        return exporterCartePdf();
      case 'aller-treso':
        S.onglet = 'tresorerie';
        try { sessionStorage.setItem('lumidor_onglet', S.onglet); } catch (er) {}
        return rendre();
      case 'treso-pdf':
        return exporterRapportPdf(S.rapportAffiche);
      case 'eff-modif':
        var x = trouver(e.effectifs, id);
        return modale('Modifier l\'employé', [
          { name: 'nom', label: 'Nom', value: x.nom },
          { name: 'poste', label: 'Poste', value: x.poste },
          { name: 'salaire', label: 'Salaire / semaine (' + e.devise + ')', type: 'number', value: x.salaire },
          { name: 'actif', label: 'Actif (compté dans les salaires)', type: 'checkbox', value: x.actif }
        ], function (v, fin) { v.id = id; appeler('effectif.modifier', v, fin); });
      case 'eff-payer':
        var ep = trouver(e.effectifs, id);
        return confirmer('Valider le paiement du salaire de ' + ep.nom + ' : ' + argent(Math.max(0, ep.salaire - ep.payeSemaine)) + ' ? Une dépense « Salaire » sera ajoutée.', 'effectif.payer', { id: id });
      case 'eff-annuler-paie':
        var ea = trouver(e.effectifs, id);
        return confirmer('Annuler le paiement de ' + ea.nom + ' cette semaine (' + argent(ea.payeSemaine) + ') ? Sa dépense « Salaire » sera retirée.', 'effectif.annulerPaiement', { id: id });
      case 'eff-suppr':
        return confirmer('Retirer ' + trouver(e.effectifs, id).nom + ' des effectifs ?', 'effectif.supprimer', { id: id });
      case 'compte-modif':
        var c = trouver(e.comptes, id);
        return modale('Modifier le compte « ' + c.identifiant + ' »', [
          { name: 'nom', label: 'Nom affiché', value: c.nom },
          { name: 'role', label: 'Rôle', type: 'select', options: rolesPermis(), value: c.role },
          { name: 'mdp', label: 'Nouveau mot de passe (laisser vide pour ne pas changer)', type: 'password' },
          { name: 'actif', label: 'Compte actif', type: 'checkbox', value: c.actif }
        ], function (v, fin) { v.id = id; appeler('compte.modifier', v, fin); });
      case 'compte-code':
        var cc = trouver(e.comptes, id);
        modale('Générer un nouveau code pour ' + cc.nom + ' ?', [
          { name: 'x', type: 'info', value: 'L\'ancien code ne fonctionnera plus. Le nouveau code ne sera affiché qu\'une seule fois.' }
        ], function (v, fin) {
          appeler('compte.nouveauCode', { id: id }, function (r) {
            fin(r);
            if (r.ok && r.code) setTimeout(function () { afficherCode(cc.nom, r.code); }, 60);
          });
        });
        $('#modale-ok').textContent = 'Générer';
        $('#modale').addEventListener('close', function rz() { $('#modale-ok').textContent = 'Enregistrer'; $('#modale').removeEventListener('close', rz); });
        return;
      case 'compte-suppr':
        return confirmer('Supprimer le compte « ' + trouver(e.comptes, id).identifiant + ' » ?', 'compte.supprimer', { id: id });
    }
  });

  /* ---------- Carte des produits publique (sans connexion) ---------- */
  function ouvrirCartePublique() {
    $('#ecran-connexion').classList.add('cache');
    $('#ecran-carte').classList.remove('cache');
    google.script.run.withSuccessHandler(function (r) {
      S.carte = r;
      $('#carte-titre').textContent = r.app;
      $('#carte-liste').innerHTML = tableau(['Produit', '#Prix Brèche', '#Prix hors Brèche', 'Disponibilité'], r.produits.map(function (p) {
        return '<tr><td>' + esc(p.nom) + '</td><td class="num">' + argent(p.prix) + '</td><td class="num">' + argent(p.prixHors || p.prix) + '</td><td>' +
          (p.dispo ? 'Disponible' : '<span class="note">Épuisé</span>') + '</td></tr>';
      }), 'Aucun produit à la carte pour le moment.');
    }).withFailureHandler(function () {
      $('#carte-liste').innerHTML = '<p class="erreur">Impossible de charger la carte.</p>';
    }).cartePublique();
  }
  $('#btn-carte-publique').addEventListener('click', ouvrirCartePublique);
  $('#btn-carte-pdf').addEventListener('click', function () { if (S.carte) exporterCartePdf(); else toast('La carte est encore en chargement…'); });
  $('#btn-carte-retour').addEventListener('click', function () {
    if (S.jeton) return demarrer();
    $('#ecran-carte').classList.add('cache');
    $('#ecran-connexion').classList.remove('cache');
  });

  /* ---------- Démarrage ---------- */
  if (S.jeton) demarrer(); else chargerComptes();
  // Lien direct vers la carte : …/exec?page=carte
  try {
    google.script.url.getLocation(function (loc) {
      if (loc && loc.parameter && loc.parameter.page === 'carte' && !S.jeton) ouvrirCartePublique();
    });
  } catch (e) {}
})();
