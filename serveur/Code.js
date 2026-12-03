/**
 * LE DOMAINE LUMIDOR — Application de gestion (Google Apps Script)
 * ------------------------------------------------------------------
 * Onglets hebdomadaires (remis à zéro chaque lundi, archivés dans l'historique) :
 *   Ventes · Dépenses (le stock, lui, continue d'une semaine à l'autre)
 * Onglets fixes : Trésorerie générale · Effectifs & salaires
 * Administration : Comptes (rôles) · Historique des semaines
 *
 * Première utilisation : exécuter la fonction installer() depuis l'éditeur,
 * puis lire le journal d'exécution pour l'identifiant et le mot de passe du Thane.
 * Ensuite : Déployer > Nouveau déploiement > Application Web,
 *   « Exécuter en tant que : Moi » et « Accès : Tout le monde ».
 */

const APP_NAME = 'Le Domaine Lumidor'; // nom par défaut ; modifiable dans l'onglet Comptes
/** Nom de l'appli affiché partout (paramètre « appNom », sinon le nom par défaut). */
function nomApp_() {
  try { const v = String(getParam_('appNom') || '').trim(); return v || APP_NAME; } catch (e) { return APP_NAME; }
}
const FUSEAU = 'Europe/Paris';
const DEVISE = 'Septimes';
/** Une vente retire automatiquement la quantité vendue du stock. */
const STOCK_AUTO = true;
const CATEGORIES_DEPENSES = ['Salaire', 'Loyer', 'Achat', 'Autre'];
const DUREE_SESSION_S = 6 * 60 * 60;
/** Longueur minimale des mots de passe (4 = code à 4 chiffres). */
const MDP_MIN = 4;
/** Taux de taxe sur le bénéfice net par défaut (%), modifiable dans l'onglet Trésorerie. */
const TAUX_TAXE_DEFAUT = 35;

/**
 * Rôles et droits. Pour changer qui voit quoi, ajoute ou retire des droits ici.
 *  finances  : voir chiffre d'affaires, dépenses, bénéfice
 *  catalogue : modifier les produits et les prix
 *  stock / ventes / depenses / tresorerie / effectifs / comptes / historique : accès à l'onglet
 *  commandes : voir, créer et livrer les commandes
 *  grades : changer le grade (Vendeur / Intendant) des membres, sans toucher au Thane
 *  (un non-Thane qui gère les comptes ne peut jamais toucher au Thane ni à son propre compte)
 *  stock.definir : fixer directement la quantité en stock (les autres ne font qu'ajouter / retirer) et la production journalière
 *  recettes : créer, modifier, supprimer les recettes de fabrication (tout le monde peut fabriquer)
 *  journal.suppr : supprimer une ligne du journal des actions (la suppression est elle-même notée)
 *  taxe : modifier le taux de la taxe sur le bénéfice net (onglet Trésorerie)
 *  ventes.suppr : supprimer une vente
 *  cloture : clôturer la semaine à la main
 */
const ROLES = {
  // rôle suprême : tous les droits, au-dessus du Thane (personne d'autre ne peut toucher à ce compte)
  proprio:   { label: 'C\'est mon registre je vous emerde', droits: ['finances', 'catalogue', 'stock', 'ventes', 'commandes', 'ventes.suppr', 'depenses', 'tresorerie', 'effectifs', 'comptes', 'grades', 'historique', 'cloture', 'stock.definir', 'recettes', 'journal.suppr', 'taxe'] },
  thane:     { label: 'Thane',     droits: ['finances', 'catalogue', 'stock', 'ventes', 'commandes', 'ventes.suppr', 'depenses', 'tresorerie', 'effectifs', 'comptes', 'historique', 'cloture', 'stock.definir', 'recettes', 'journal.suppr', 'taxe'] },
  intendant: { label: 'Intendant', droits: ['finances', 'catalogue', 'stock', 'ventes', 'commandes', 'ventes.suppr', 'depenses', 'effectifs', 'historique', 'comptes', 'grades', 'stock.definir', 'recettes', 'journal.suppr', 'taxe'] },
  vendeur:   { label: 'Vendeur',   droits: ['stock', 'ventes', 'commandes'] }
};

/* ================================================================
 * WEB APP
 * ================================================================ */

/*
 * Le site est hébergé sur GitHub Pages (dossier docs/) ; il appelle ce serveur par doPost.
 * Seules les fonctions listées ici peuvent être appelées depuis le site : les fonctions de
 * maintenance (installer, réinitialisations, clôture…) ne se lancent que depuis l'éditeur.
 */
function fonctionsPubliques_() {
  return {
    infoPublique: infoPublique, connexion: connexion, deconnexion: deconnexion, listeComptes: listeComptes,
    cartePublique: cartePublique, blasonPublic: blasonPublic, api: api, imageDoc: imageDoc, sceau: sceau, detailSemaine: detailSemaine
  };
}
function doPost(e) {
  let reponse;
  try {
    const q = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const fn = fonctionsPubliques_()[q.fn];
    if (!fn) throw new Error('Fonction inconnue : ' + q.fn);
    reponse = { ok: true, data: fn.apply(null, Array.isArray(q.args) ? q.args : []) };
  } catch (err) {
    reponse = { ok: false, erreur: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(reponse)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, data: nomApp_() + ' — serveur en ligne' })).setMimeType(ContentService.MimeType.JSON);
}
/** Nom de l'appli pour l'écran de connexion. */
function infoPublique() { return { app: nomApp_() }; }

/* ================================================================
 * INSTALLATION
 * ================================================================ */

function installer() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('SPREADSHEET_ID_V2');
  let ss;
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create(APP_NAME + ' — Données');
    props.setProperty('SPREADSHEET_ID_V2', ss.getId());
  }

  Object.keys(SCHEMA).forEach(function (nom) {
    let sh = ss.getSheetByName(nom);
    if (!sh) sh = ss.insertSheet(nom);
    const cols = SCHEMA[nom];
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  const defaut = ss.getSheetByName('Feuille 1') || ss.getSheetByName('Sheet1');
  if (defaut && ss.getSheets().length > 1) ss.deleteSheet(defaut);
  // Identifiants en texte brut (évite les conversions automatiques).
  ss.getSheetByName('Comptes').getRange('A:G').setNumberFormat('@');

  if (!getParam_('debutSemaine')) setParam_('debutSemaine', aujourdhui_());

  if (lire_('Comptes').length === 0) {
    const mdp = motDePasseAleatoire_();
    creerCompte_('thane', 'Thane', 'thane', mdp);
    Logger.log('Compte créé — identifiant : thane — mot de passe : ' + mdp + '  (change-le dans l\'onglet Comptes)');
  }

  installerDeclencheur_();
  Logger.log('Classeur de données : ' + ss.getUrl());
}

function installerDeclencheur_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'clotureAutomatique') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('clotureAutomatique').timeBased()
    .onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(0).inTimezone(FUSEAU).create();
}

/** Dépannage : génère un nouveau mot de passe pour le compte « thane » (voir le journal). */
function reinitialiserMotDePasseThane() {
  const c = lire_('Comptes').filter(function (x) { return x.identifiant === 'thane'; })[0];
  const mdp = motDePasseAleatoire_();
  if (c) {
    const sel = Utilities.getUuid();
    modifier_('Comptes', c.id, { sel: sel, hash: hacher_(sel, mdp), actif: true, role: 'thane' });
  } else {
    creerCompte_('thane', 'Thane', 'thane', mdp);
  }
  Logger.log('Nouveau mot de passe du compte « thane » : ' + mdp);
}

/* ================================================================
 * CONNEXION ET SESSIONS
 * ================================================================ */

function hacher_(sel, mdp) {
  let h = sel + '|' + mdp;
  for (let i = 0; i < 50; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8));
  }
  return h;
}

/**
 * SECOURS — à lancer depuis l'éditeur (bouton « Exécuter ») si le compte « sakere » ne peut plus se connecter.
 * Génère un code provisoire aléatoire, l'affiche dans le journal d'exécution, puis change-le dans l'appli (« Mot de passe »).
 * À supprimer une fois utilisée.
 */
function reinitialiserSakere() {
  const c = lire_('Comptes').filter(function (x) { return String(x.identifiant).toLowerCase() === 'sakere'; })[0];
  if (!c) throw new Error('Compte « sakere » introuvable.');
  const code = motDePasseAleatoire_();
  const sel = Utilities.getUuid();
  modifier_('Comptes', c.id, { sel: sel, hash: hacher_(sel, code), actif: true });
  CacheService.getScriptCache().remove('essais_sakere');
  Logger.log('Code provisoire pour ' + c.nom + ' (identifiant « sakere ») : ' + code);
  Logger.log('Connecte-toi avec ce code, puis change-le avec le bouton « Mot de passe » de l\'appli.');
}

function motDePasseAleatoire_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 10);
}

function creerCompte_(identifiant, nom, role, mdp) {
  const sel = Utilities.getUuid();
  return ajouter_('Comptes', {
    id: nouvelId_('U'), identifiant: identifiant, nom: nom, role: role,
    sel: sel, hash: hacher_(sel, mdp), actif: true
  });
}

function connexion(identifiant, mdp) {
  identifiant = String(identifiant || '').trim().toLowerCase();
  const cache = CacheService.getScriptCache();
  const cleEssais = 'essais_' + identifiant;
  const essais = Number(cache.get(cleEssais) || 0);
  if (essais >= 5) return { ok: false, erreur: 'Trop de tentatives. Réessaie dans 10 minutes.' };

  const c = lire_('Comptes').filter(function (x) { return x.identifiant.toLowerCase() === identifiant; })[0];
  if (!c || !c.actif || hacher_(c.sel, String(mdp || '')) !== c.hash) {
    cache.put(cleEssais, String(essais + 1), 600);
    journal_(c ? c.nom : identifiant, 'Échec de connexion', 'identifiant ou code incorrect');
    return { ok: false, erreur: 'Identifiant ou mot de passe incorrect.' };
  }
  cache.remove(cleEssais);
  journal_(c.nom, 'Connexion', '');
  const jeton = Utilities.getUuid();
  cache.put('s_' + jeton, JSON.stringify({ id: c.id }), DUREE_SESSION_S);
  return { ok: true, jeton: jeton };
}

/** Liste des comptes actifs pour le menu de la page de connexion (noms seulement). */
/** Carte des produits publique (sans connexion) : produits actifs, prix et disponibilité, sans les quantités. */
function cartePublique() {
  const produits = lire_('Catalogue').filter(function (p) { return p.actif && String(p.actif).toUpperCase() !== 'FALSE'; }).map(function (p) {
    return { nom: String(p.nom), prix: Number(p.prix) || 0, prixHors: Number(p.prixHors) || Number(p.prix) || 0, dispo: Number(p.stock) > 0 };
  }).sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); });
  return { app: nomApp_(), devise: DEVISE, aujourdhui: aujourdhui_(), blasonVersion: String(getParam_('blasonVersion') || ''), produits: produits };
}
/** Blason pour la carte publique. */
function blasonPublic() {
  try { return { ok: true, image: getParam_('blasonVersion') ? lireRessource_('blason') : '' }; } catch (e) { return { ok: false }; }
}

function listeComptes() {
  return lire_('Comptes')
    .filter(function (c) { return c.actif; })
    .map(function (c) { return { identifiant: c.identifiant, nom: c.nom }; })
    .sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); });
}

function deconnexion(jeton) {
  CacheService.getScriptCache().remove('s_' + jeton);
  return { ok: true };
}

/** Retrouve l'utilisateur d'un jeton ; relit le compte pour tenir compte des changements de rôle. */
function session_(jeton) {
  const cache = CacheService.getScriptCache();
  const brut = jeton && cache.get('s_' + jeton);
  if (!brut) throw new Error('SESSION');
  const s = JSON.parse(brut);
  const c = lire_('Comptes').filter(function (x) { return x.id === s.id; })[0];
  if (!c || !c.actif || !ROLES[c.role]) { cache.remove('s_' + jeton); throw new Error('SESSION'); }
  cache.put('s_' + jeton, brut, DUREE_SESSION_S);
  return { id: c.id, nom: c.nom, identifiant: c.identifiant, role: c.role, droits: ROLES[c.role].droits };
}

/** Garde-fous pour un gestionnaire de comptes qui n'est pas Thane. */
function protegerThane_(moi, cible, nouveauRole) {
  if (moi.role === 'proprio') return;
  if (nouveauRole === 'proprio') throw new Error('Ce rôle ne peut pas être attribué.');
  if (cible && cible.role === 'proprio') throw new Error('Ce compte ne peut pas être modifié.');
  if (moi.role === 'thane') return;
  if (nouveauRole === 'thane') throw new Error('Seul le Thane peut nommer un Thane.');
  if (cible && cible.role === 'thane') throw new Error('Le compte du Thane ne peut pas être modifié.');
  if (cible && cible.id === moi.id) throw new Error('Tu ne peux pas modifier ou supprimer ton propre compte (utilise « Mot de passe » pour ton code).');
}

function exiger_(moi, droit) {
  if (moi.droits.indexOf(droit) < 0) throw new Error("Ton rôle ne permet pas cette action.");
}

/* ================================================================
 * API — point d'entrée unique appelé par l'interface
 * ================================================================ */

function api(jeton, action, p) {
  try {
    const moi = session_(jeton);
    p = p || {};
    if (action === 'etat') return { ok: true, data: etat_(moi) };

    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    oublierTout_(); // relit les données : une autre personne a pu écrire pendant l'attente du verrou
    try {
      const fn = ACTIONS[action];
      if (!fn) throw new Error('Action inconnue : ' + action);
      let desc;
      try { desc = decrireAction_(action, p); } catch (e) { desc = [action, '']; }
      const res = fn(moi, p);
      journal_(moi.nom, desc[0], desc[1]);
      const extra = res && typeof res === 'object' ? res : { message: res };
      return { ok: true, message: extra.message || '', code: extra.code, id: extra.id, discord: extra.discord, data: etat_(moi) };
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    const msg = String(e && e.message || e);
    if (msg === 'SESSION') return { ok: false, session: true, erreur: 'Session expirée, reconnecte-toi.' };
    return { ok: false, erreur: msg };
  }
}

function texte_(v, nomChamp, max) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (!s) throw new Error('Champ obligatoire : ' + nomChamp + '.');
  return s.slice(0, max || 120);
}
function nombre_(v, nomChamp, min) {
  const n = Number(String(v).replace(',', '.'));
  if (!isFinite(n) || String(v).trim() === '') throw new Error(nomChamp + ' doit être un nombre.');
  if (min !== undefined && n < min) throw new Error(nomChamp + ' doit être au moins ' + min + '.');
  return Math.round(n * 100) / 100;
}
function date_(v) {
  const s = String(v || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : aujourdhui_();
}
/** « 14:30 » → 870 minutes (null si invalide). */
function minutes_(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  if (!m) return null;
  const h = Number(m[1]), mn = Number(m[2]);
  return h > 23 || mn > 59 ? null : h * 60 + mn;
}
/** 870 → « 14h30 ». */
function heureTxt_(m) { m = Number(m) || 0; const h = Math.floor(m / 60), mn = m % 60; return (h < 10 ? '0' : '') + h + 'h' + (mn < 10 ? '0' : '') + mn; }
function maintenantTxt_() { return "'" + Utilities.formatDate(new Date(), FUSEAU, 'dd/MM/yyyy HH:mm'); }
function aujourdhui_() {
  return Utilities.formatDate(new Date(), FUSEAU, 'yyyy-MM-dd');
}
function produit_(id) {
  const p = lire_('Catalogue').filter(function (x) { return x.id === id; })[0];
  if (!p) throw new Error('Produit introuvable.');
  return p;
}
function bougerStock_(moi, produit, delta, motif) {
  modifier_('Catalogue', produit.id, { stock: produit.stock + delta });
  ajouter_('Mouvements', {
    id: nouvelId_('M'), date: aujourdhui_(), produitId: produit.id, produit: produit.nom,
    delta: delta, motif: motif, par: moi.nom
  });
}

const ACTIONS = {
  /* --- Catalogue --- */
  'catalogue.ajouter': function (moi, p) {
    exiger_(moi, 'catalogue');
    const prix = nombre_(p.prix, 'Prix Brèche', 0);
    const prixHors = String(p.prixHors === undefined ? '' : p.prixHors).trim() === '' ? prix : nombre_(p.prixHors, 'Prix hors Brèche', 0);
    ajouter_('Catalogue', { id: nouvelId_('P'), nom: texte_(p.nom, 'Nom'), prix: prix, stock: 0, actif: true, prixHors: prixHors });
    return 'Produit ajouté.';
  },
  'catalogue.modifier': function (moi, p) {
    exiger_(moi, 'catalogue');
    produit_(p.id);
    const prix = nombre_(p.prix, 'Prix Brèche', 0);
    const prixHors = String(p.prixHors === undefined ? '' : p.prixHors).trim() === '' ? prix : nombre_(p.prixHors, 'Prix hors Brèche', 0);
    modifier_('Catalogue', p.id, { nom: texte_(p.nom, 'Nom'), prix: prix, prixHors: prixHors, actif: p.actif !== false });
    return 'Produit modifié.';
  },
  /** Contrôle de la quantité vendue (onglet Stock) : alerte au-delà d'un maximum par vente, sans bloquer la vente. */
  'produit.controleVente': function (moi, p) {
    exiger_(moi, 'stock.definir');
    produit_(p.id);
    const ctrl = p.ctrlVente === true;
    const max = ctrl ? nombre_(p.maxVente, 'Quantité maximum par vente', 0.01) : 0;
    modifier_('Catalogue', p.id, { ctrlVente: ctrl, maxVente: max });
    return ctrl ? 'Contrôle activé : alerte au-delà de ' + max + ' par vente.' : 'Contrôle de la quantité vendue désactivé.';
  },
  'catalogue.supprimer': function (moi, p) {
    exiger_(moi, 'catalogue');
    produit_(p.id);
    supprimer_('Catalogue', p.id);
    return 'Produit supprimé.';
  },

  /* --- Stock --- */
  'stock.ajuster': function (moi, p) {
    exiger_(moi, 'stock');
    const pr = produit_(p.produitId);
    const delta = nombre_(p.delta, 'Quantité');
    if (delta === 0) throw new Error('La quantité ne peut pas être 0.');
    bougerStock_(moi, pr, delta, String(p.motif || (delta > 0 ? 'Ajout' : 'Retrait')).slice(0, 80));
    return 'Stock mis à jour.';
  },
  'stock.definir': function (moi, p) {
    exiger_(moi, 'stock.definir');
    const pr = produit_(p.produitId);
    const q = nombre_(p.quantite, 'Quantité', 0);
    if (q === pr.stock) return 'Aucun changement.';
    bougerStock_(moi, pr, q - pr.stock, 'Inventaire');
    return 'Stock mis à jour.';
  },
  /**
   * Production journalière et réserve d'un produit (servent à estimer les dates de livraison des commandes) :
   * la réserve reste en stock et n'est jamais promise aux commandes.
   */
  'production.definir': function (moi, p) {
    exiger_(moi, 'stock.definir');
    const pr = produit_(p.produitId);
    const q = nombre_(p.quantite, 'Production par jour', 0);
    const vide = p.reserve === undefined || String(p.reserve).trim() === '';
    const r = vide ? (Number(pr.reserve) || 0) : nombre_(p.reserve, 'Réserve', 0);
    modifier_('Catalogue', pr.id, { prodJour: q, reserve: r });
    return 'Production et réserve mises à jour.';
  },

  /* --- Fabrication --- */
  'recette.ajouter': function (moi, p) {
    exiger_(moi, 'recettes');
    const r = validerRecette_(p);
    r.id = nouvelId_('R');
    ajouter_('Recettes', r);
    return 'Recette « ' + r.nom + ' » ajoutée.';
  },
  'recette.modifier': function (moi, p) {
    exiger_(moi, 'recettes');
    if (trouverLigne_('Recettes', p.id) < 0) throw new Error('Recette introuvable.');
    const r = validerRecette_(p);
    modifier_('Recettes', p.id, { nom: r.nom, entrees: r.entrees, sorties: r.sorties });
    return 'Recette « ' + r.nom + ' » modifiée.';
  },
  'recette.supprimer': function (moi, p) {
    exiger_(moi, 'recettes');
    supprimer_('Recettes', p.id);
    return 'Recette supprimée.';
  },
  'fabrication.lancer': function (moi, p) {
    exiger_(moi, 'stock');
    const r = lireRecettes_().filter(function (x) { return x.id === p.recetteId; })[0];
    if (!r) throw new Error('Recette introuvable.');
    const fois = nombre_(p.fois, 'Nombre de fabrications', 1);
    if (Math.floor(fois) !== fois) throw new Error('Le nombre de fabrications doit être un nombre entier.');
    const catalogue = lire_('Catalogue');
    const parId = {};
    catalogue.forEach(function (x) { parId[x.id] = x; });
    // Bilan net par produit (un même produit peut être ingrédient et résultat).
    const delta = {};
    r.entrees.forEach(function (l) { delta[l.produitId] = (delta[l.produitId] || 0) - l.quantite * fois; });
    r.sorties.forEach(function (l) { delta[l.produitId] = (delta[l.produitId] || 0) + l.quantite * fois; });
    const manque = [];
    Object.keys(delta).forEach(function (id) {
      if (!parId[id]) throw new Error('Un produit de la recette n\'existe plus dans le catalogue.');
      const reste = arrondi_(parId[id].stock + delta[id]);
      if (delta[id] < 0 && reste < 0) manque.push(parId[id].nom + ' (il en manque ' + qteTxt_(-reste) + ')');
    });
    if (manque.length) throw new Error('Stock insuffisant : ' + manque.join(', ') + '.');
    const motif = 'Fabrication : ' + r.nom + (fois > 1 ? ' ×' + fois : '');
    Object.keys(delta).forEach(function (id) {
      if (delta[id] !== 0) bougerStock_(moi, parId[id], arrondi_(delta[id]), motif);
    });
    return r.nom + (fois > 1 ? ' ×' + fois : '') + ' : fabrication terminée, stock mis à jour.';
  },

  /* --- Ventes --- */
  'vente.ajouter': function (moi, p) {
    exiger_(moi, 'ventes');
    const pr = produit_(p.produitId);
    const q = nombre_(p.quantite, 'Quantité', 0.01);
    const zone = zone_(p.zone);
    const montant = String(p.montant === undefined || p.montant === null ? '' : p.montant).trim() === '' ? arrondi_(prixPour_(pr, zone) * q) : nombre_(p.montant, 'Montant', 0);
    const v = {
      id: nouvelId_('V'), date: date_(p.date), produitId: pr.id, produit: pr.nom, quantite: q,
      montant: montant, acheteur: texte_(p.acheteur, 'Acheteur', 80), par: moi.nom, zone: zone
    };
    ajouter_('Ventes', v);
    if (STOCK_AUTO) bougerStock_(moi, pr, -q, 'Vente à ' + v.acheteur);
    if (pr.ctrlVente === true && Number(pr.maxVente) > 0 && q > Number(pr.maxVente))
      return 'Vente enregistrée — attention : maximum de vente dépassé (' + q + ' pour un maximum de ' + pr.maxVente + ').';
    return 'Vente enregistrée.';
  },
  'vente.supprimer': function (moi, p) {
    exiger_(moi, 'ventes.suppr');
    const v = lire_('Ventes').filter(function (x) { return x.id === p.id; })[0];
    if (!v) throw new Error('Vente introuvable.');
    supprimer_('Ventes', v.id);
    if (STOCK_AUTO) {
      const pr = lire_('Catalogue').filter(function (x) { return x.id === v.produitId; })[0];
      if (pr) bougerStock_(moi, pr, v.quantite, 'Annulation vente');
    }
    return 'Vente supprimée.';
  },

  /* --- Commandes --- */
  'commande.ajouter': function (moi, p) {
    exiger_(moi, 'commandes');
    const brutes = Array.isArray(p.lignes) && p.lignes.length ? p.lignes
      : [{ produitId: p.produitId, quantite: p.quantite, prix: p.prix }];
    if (brutes.length > 30) throw new Error('30 produits maximum par commande.');
    const zone = zone_(p.zone);
    const catalogue = lire_('Catalogue');
    const lignes = brutes.map(function (l, i) {
      const pr = catalogue.filter(function (x) { return x.id === l.produitId; })[0];
      if (!pr) throw new Error('Choisis le produit de la ligne ' + (i + 1) + '.');
      const q = nombre_(l.quantite, 'Quantité (ligne ' + (i + 1) + ')', 0.01);
      const prix = String(l.prix === undefined || l.prix === null ? '' : l.prix).trim() === ''
        ? arrondi_(prixPour_(pr, zone) * q) : nombre_(l.prix, 'Prix (ligne ' + (i + 1) + ')', 0);
      return { produitId: pr.id, produit: pr.nom, quantite: q, prix: prix };
    });
    const livrer = String(p.livrerPour || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(livrer)) throw new Error('Indique la date « À livrer pour ».');
    const heure = String(p.heureLivraison || '').trim();
    if (heure && !/^\d{2}:\d{2}$/.test(heure)) throw new Error('Heure de livraison invalide.');
    let livreurId = '', livreur = '';
    if (!p.livraisonOuverte) {
      const lv = lire_('Comptes').filter(function (x) { return x.id === p.livreurId && x.actif; })[0];
      if (!lv) throw new Error('Choisis qui fait la livraison, ou coche « Qui peut faire la livraison ? ».');
      livreurId = lv.id; livreur = lv.nom;
    }
    const commande = {
      id: nouvelId_('C'), date: date_(p.date), client: texte_(p.client, 'Nom du client', 80),
      lieu: String(p.lieu || '').trim().slice(0, 100),
      produitId: lignes.length === 1 ? lignes[0].produitId : '',
      produit: resumeLignes_(lignes),
      quantite: arrondi_(lignes.reduce(function (s, l) { return s + l.quantite; }, 0)),
      prix: arrondi_(lignes.reduce(function (s, l) { return s + l.prix; }, 0)),
      livrerPour: livrer, statut: 'En attente', par: moi.nom, venteId: '',
      lignes: JSON.stringify(lignes), livreLe: '', zone: zone,
      heureLivraison: heure ? "'" + heure : '', livreurId: livreurId, livreur: livreur
    };
    ajouter_('Commandes', commande);
    // Avec Discord : l'interface génère le devis en image puis l'envoie (commande.devisDiscord).
    if (p.devisSuivra && discordActif_()) return { message: 'Commande enregistrée.', id: commande.id, discord: true };
    const envoye = notifierCommandeDiscord_(commande, lignes, moi);
    return 'Commande enregistrée.' + (envoye === false ? ' (Le message Discord n\'a pas pu être envoyé.)' : '');
  },
  /** Envoie le devis (image .jpeg) d'une commande sur Discord ; sans image valide, envoie le message texte. */
  'commande.devisDiscord': function (moi, p) {
    exiger_(moi, 'commandes');
    const c = lire_('Commandes').filter(function (x) { return x.id === p.id; })[0];
    if (!c) throw new Error('Commande introuvable.');
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+\/=]+)$/.exec(String(p.image || ''));
    let r;
    if (m && m[1].length < 7000000) {
      const fr = function (d) { const x = String(d).split('-'); return x.length === 3 ? x[2] + '/' + x[1] + '/' + x[0] : d; };
      const nom = 'Devis-' + c.id + '.jpg';
      r = envoyerDiscordFichier_({ content: '📦 **Nouvelle commande** — ' + String(c.client).replace(/([*_~`|>\\])/g, '\\$1') +
        ' · à livrer pour le ' + fr(c.livrerPour) + ' · ' + c.prix + ' ' + DEVISE }, nom, m[1]);
    if (r !== true) {
      journal_(moi.nom, 'Échec envoi image Discord', String(r));
      const r2 = notifierCommandeDiscord_(c, lignesCommande_(c), moi);
      r = r2 === true ? true : r + ' / texte : ' + r2;
    }
    } else {
      r = notifierCommandeDiscord_(c, lignesCommande_(c), moi) === true ? true : 'message non envoyé';
    if (r !== true) journal_(moi.nom, 'Échec envoi Discord', String(r));
    }
    return r === true ? 'Devis envoyé sur Discord.' : 'Commande enregistrée, mais l\'envoi sur Discord a échoué (' + r + ').';
  },
  'commande.livrer': function (moi, p) {
    exiger_(moi, 'commandes');
    const c = lire_('Commandes').filter(function (x) { return x.id === p.id; })[0];
    if (!c) throw new Error('Commande introuvable.');
    if (c.statut !== 'En attente') throw new Error('Cette commande est déjà ' + c.statut.toLowerCase() + '.');
    const lignes = lignesCommande_(c);
    const ids = lignes.map(function (l) {
      const v = {
        id: nouvelId_('V'), date: aujourdhui_(), produitId: l.produitId, produit: l.produit, quantite: l.quantite,
        montant: l.prix, acheteur: c.client, par: moi.nom, zone: c.zone
      };
      ajouter_('Ventes', v);
      if (STOCK_AUTO) {
        const pr = lire_('Catalogue').filter(function (x) { return x.id === l.produitId; })[0];
        if (pr) bougerStock_(moi, pr, -l.quantite, 'Commande livrée à ' + c.client);
      }
      return v.id;
    });
    modifier_('Commandes', c.id, { statut: 'Livrée', venteId: ids.join(','), livreLe: aujourdhui_() });
    return lignes.length > 1 ? 'Commande livrée : ' + lignes.length + ' ventes ajoutées.' : 'Commande livrée : la vente a été ajoutée.';
  },
  /** « Je m'occupe de la livraison » : n'importe quel membre connecté peut se proposer sur une commande sans livreur. */
  'commande.prendreLivraison': function (moi, p) {
    const c = lire_('Commandes').filter(function (x) { return x.id === p.id; })[0];
    if (!c) throw new Error('Commande introuvable.');
    if (c.statut !== 'En attente') throw new Error('Cette commande est déjà ' + c.statut.toLowerCase() + '.');
    if (c.livreurId && c.livreurId !== moi.id) throw new Error(c.livreur + ' s\'occupe déjà de cette livraison.');
    modifier_('Commandes', c.id, { livreurId: moi.id, livreur: moi.nom });
    return 'C\'est noté : tu t\'occupes de la livraison pour ' + c.client + '.';
  },
  /** Le livreur (ou un gestionnaire des commandes) remet la livraison « à prendre ». */
  'commande.lacherLivraison': function (moi, p) {
    const c = lire_('Commandes').filter(function (x) { return x.id === p.id; })[0];
    if (!c) throw new Error('Commande introuvable.');
    if (c.livreurId !== moi.id && moi.droits.indexOf('commandes') < 0) throw new Error('Seul le livreur peut se retirer.');
    modifier_('Commandes', c.id, { livreurId: '', livreur: '' });
    return 'La livraison pour ' + c.client + ' est de nouveau à prendre.';
  },
  'commande.annuler': function (moi, p) {
    exiger_(moi, 'commandes');
    const c = lire_('Commandes').filter(function (x) { return x.id === p.id; })[0];
    if (!c) throw new Error('Commande introuvable.');
    if (c.statut !== 'En attente') throw new Error('Seule une commande en attente peut être annulée.');
    modifier_('Commandes', c.id, { statut: 'Annulée' });
    return 'Commande annulée.';
  },
  'commande.supprimer': function (moi, p) {
    exiger_(moi, 'commandes');
    supprimer_('Commandes', p.id);
    return 'Commande supprimée.';
  },

  /* --- Dépenses --- */
  'depense.ajouter': function (moi, p) {
    exiger_(moi, 'depenses');
    const cat = CATEGORIES_DEPENSES.indexOf(p.categorie) >= 0 ? p.categorie : 'Autre';
    let employeId = '';
    let libelle = String(p.libelle || '').trim().slice(0, 120);
    if (cat === 'Salaire' && p.employeId) {
      const e = lire_('Effectifs').filter(function (x) { return x.id === p.employeId; })[0];
      if (!e) throw new Error('Employé introuvable.');
      employeId = e.id;
      if (!libelle) libelle = 'Salaire — ' + e.nom;
    }
    if (!libelle) libelle = cat;
    ajouter_('Depenses', {
      id: nouvelId_('D'), date: date_(p.date), categorie: cat, libelle: libelle,
      employeId: employeId, montant: nombre_(p.montant, 'Montant', 0.01), par: moi.nom
    });
    return 'Dépense enregistrée.';
  },
  'depense.supprimer': function (moi, p) {
    exiger_(moi, 'depenses');
    supprimer_('Depenses', p.id);
    return 'Dépense supprimée.';
  },

  /* --- Effectifs --- */
  'effectif.ajouter': function (moi, p) {
    exiger_(moi, 'effectifs');
    ajouter_('Effectifs', { id: nouvelId_('E'), nom: texte_(p.nom, 'Nom'), poste: String(p.poste || '').trim().slice(0, 60), salaire: nombre_(p.salaire, 'Salaire', 0), actif: true });
    return 'Employé ajouté.';
  },
  'effectif.modifier': function (moi, p) {
    exiger_(moi, 'effectifs');
    modifier_('Effectifs', p.id, { nom: texte_(p.nom, 'Nom'), poste: String(p.poste || '').trim().slice(0, 60), salaire: nombre_(p.salaire, 'Salaire', 0), actif: p.actif !== false });
    return 'Employé modifié.';
  },
  'effectif.supprimer': function (moi, p) {
    exiger_(moi, 'effectifs');
    supprimer_('Effectifs', p.id);
    return 'Employé retiré.';
  },
  /** Valide le paiement du salaire de la semaine : ajoute une dépense « Salaire » pour le reste à payer. */
  'effectif.payer': function (moi, p) {
    exiger_(moi, 'effectifs'); exiger_(moi, 'depenses');
    const e = lire_('Effectifs').filter(function (x) { return x.id === p.id; })[0];
    if (!e) throw new Error('Employé introuvable.');
    if (!e.actif) throw new Error(e.nom + ' n\'est pas actif.');
    const reste = resteAPayer_(e);
    if (reste <= 0) throw new Error('Le salaire de ' + e.nom + ' est déjà payé cette semaine.');
    ajouter_('Depenses', {
      id: nouvelId_('D'), date: aujourdhui_(), categorie: 'Salaire', libelle: 'Salaire — ' + e.nom,
      employeId: e.id, montant: reste, par: moi.nom
    });
    return 'Salaire de ' + e.nom + ' payé (' + reste + ' ' + DEVISE + ').';
  },
  /** Annule les paiements de salaire de la semaine pour un employé (retire ses dépenses « Salaire »). */
  'effectif.annulerPaiement': function (moi, p) {
    exiger_(moi, 'effectifs'); exiger_(moi, 'depenses');
    const lignes = lire_('Depenses').filter(function (d) { return d.categorie === 'Salaire' && d.employeId === p.id; });
    if (!lignes.length) throw new Error('Aucun paiement à annuler cette semaine.');
    lignes.forEach(function (d) { supprimer_('Depenses', d.id); });
    return 'Paiement annulé.';
  },

  /* --- Récolte : créneaux de présence par pas de 10 minutes (une seule personne par créneau) --- */
  'recolte.ajouter': function (moi, p) {
    const date = String(p.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Choisis un jour.');
    const debut = minutes_(p.debut), fin0 = minutes_(p.fin);
    const fin = fin0 === 0 ? 1440 : fin0; // 00:00 en fin = minuit
    if (debut === null || fin0 === null) throw new Error('Heures invalides.');
    if (debut % 10 || fin % 10) throw new Error('Les créneaux se font par tranches de 10 minutes (ex. 14:10, 14:20…).');
    if (fin <= debut) throw new Error('L\'heure de fin doit être après l\'heure de début.');
    if (date < aujourdhui_()) throw new Error('Ce jour est déjà passé.');
    const pris = lire_('Recoltes').filter(function (r) { return r.date === date && Number(r.debut) < fin && Number(r.fin) > debut; })[0];
    if (pris) throw new Error('Créneau déjà pris par ' + pris.nom + ' (' + heureTxt_(pris.debut) + ' → ' + heureTxt_(pris.fin) + '). Une seule personne par créneau.');
    ajouter_('Recoltes', { id: nouvelId_('R'), date: date, debut: debut, fin: fin, compteId: moi.id, nom: moi.nom, cree: maintenantTxt_() });
    // Message sur Discord (même webhook que les commandes) ; un échec n'empêche pas l'inscription
    let discordKo = false;
    if (discordRecolteActif_()) {
      const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
      const jour = JOURS[new Date(date + 'T12:00:00Z').getUTCDay()];
      const nomD = String(moi.nom).replace(/([*_~`|>\\])/g, '\\$1');
      const r = envoyerDiscord_({ embeds: [{
        title: '🌾 Récolte : nouvelle présence',
        description: '**' + nomD + '** sera présent(e) à la récolte le **' + jour + ' ' + date.split('-').reverse().join('/') + '**, de **' + heureTxt_(debut) + '** à **' + heureTxt_(fin) + '**.',
        color: 0x3F9B4F
      }] }, 'DISCORD_WEBHOOK_RECOLTE');
      if (r !== true) { discordKo = true; journal_(moi.nom, 'Échec envoi Discord (récolte)', String(r)); }
    }
    return 'Présence enregistrée : ' + date.split('-').reverse().join('/') + ', ' + heureTxt_(debut) + ' → ' + heureTxt_(fin) + '.' + (discordKo ? ' (Le message Discord n\'a pas pu être envoyé.)' : '');
  },
  'recolte.supprimer': function (moi, p) {
    const r = lire_('Recoltes').filter(function (x) { return x.id === p.id; })[0];
    if (!r) throw new Error('Créneau introuvable.');
    if (r.compteId !== moi.id && moi.droits.indexOf('comptes') < 0) throw new Error('Tu ne peux retirer que tes propres créneaux.');
    supprimer_('Recoltes', r.id);
    return 'Créneau retiré.';
  },

  /* --- Trésorerie --- */
  'taxe.definir': function (moi, p) {
    exiger_(moi, 'taxe');
    const t = nombre_(p.taux, 'Taux de taxe', 0);
    if (t > 100) throw new Error('Le taux de taxe ne peut pas dépasser 100 %.');
    setParam_('tauxTaxe', String(t));
    return 'Taux de taxe fixé à ' + qteTxt_(t) + ' % pour la semaine en cours.';
  },
  'tresorerie.ajouter': function (moi, p) {
    exiger_(moi, 'tresorerie');
    let m = nombre_(p.montant, 'Montant', 0.01);
    if (p.sens === 'retrait') m = -m;
    ajouter_('Tresorerie', { id: nouvelId_('T'), date: date_(p.date), libelle: texte_(p.libelle, 'Libellé'), montant: m, par: moi.nom });
    return 'Opération enregistrée.';
  },
  'tresorerie.supprimer': function (moi, p) {
    exiger_(moi, 'tresorerie');
    supprimer_('Tresorerie', p.id);
    return 'Opération supprimée.';
  },

  /* --- Comptes --- */
  'compte.ajouter': function (moi, p) {
    exiger_(moi, 'comptes');
    const ident = texte_(p.identifiant, 'Identifiant', 40).toLowerCase();
    if (!/^[a-z0-9._-]+$/.test(ident)) throw new Error("L'identifiant ne peut contenir que des lettres, chiffres, points, tirets.");
    if (lire_('Comptes').some(function (x) { return x.identifiant.toLowerCase() === ident; })) throw new Error('Cet identifiant existe déjà.');
    if (!ROLES[p.role]) throw new Error('Rôle inconnu.');
    protegerThane_(moi, null, p.role);
    const mdp = String(p.mdp || '');
    if (mdp.length < MDP_MIN) throw new Error('Le mot de passe doit faire au moins ' + MDP_MIN + ' caractères.');
    creerCompte_(ident, texte_(p.nom, 'Nom', 60), p.role, mdp);
    return 'Compte créé.';
  },
  'compte.modifier': function (moi, p) {
    exiger_(moi, 'comptes');
    const comptes = lire_('Comptes');
    const c = comptes.filter(function (x) { return x.id === p.id; })[0];
    if (!c) throw new Error('Compte introuvable.');
    if (!ROLES[p.role]) throw new Error('Rôle inconnu.');
    protegerThane_(moi, c, p.role);
    const actif = p.actif !== false;
    if (c.id === moi.id && (!actif || p.role !== c.role)) throw new Error('Tu ne peux pas retirer ton propre accès.');
    const champs = { nom: texte_(p.nom, 'Nom', 60), role: p.role, actif: actif };
    if (p.mdp) {
      if (String(p.mdp).length < MDP_MIN) throw new Error('Le mot de passe doit faire au moins ' + MDP_MIN + ' caractères.');
      champs.sel = Utilities.getUuid();
      champs.hash = hacher_(champs.sel, String(p.mdp));
    }
    modifier_('Comptes', c.id, champs);
    return 'Compte modifié.';
  },
  'compte.supprimer': function (moi, p) {
    exiger_(moi, 'comptes');
    if (p.id === moi.id) throw new Error('Tu ne peux pas supprimer ton propre compte.');
    const cible = lire_('Comptes').filter(function (x) { return x.id === p.id; })[0];
    if (!cible) throw new Error('Compte introuvable.');
    protegerThane_(moi, cible, null);
    supprimer_('Comptes', p.id);
    return 'Compte supprimé.';
  },
  'compte.grade': function (moi, p) {
    exiger_(moi, 'grades');
    const c = lire_('Comptes').filter(function (x) { return x.id === p.id; })[0];
    if (!c) throw new Error('Compte introuvable.');
    if (c.role === 'thane' || c.role === 'proprio') throw new Error('Le grade de ce compte ne peut pas être modifié.');
    if (c.id === moi.id) throw new Error('Tu ne peux pas changer ton propre grade.');
    if (!ROLES[p.role] || p.role === 'thane' || p.role === 'proprio') throw new Error('Grade non autorisé.');
    modifier_('Comptes', c.id, { role: p.role });
    return c.nom + ' est maintenant ' + ROLES[p.role].label + '.';
  },
  /** Génère un code à 4 chiffres, l'enregistre et le renvoie une seule fois. */
  'compte.nouveauCode': function (moi, p) {
    exiger_(moi, 'comptes');
    const c = lire_('Comptes').filter(function (x) { return x.id === p.id; })[0];
    if (!c) throw new Error('Compte introuvable.');
    protegerThane_(moi, c, null);
    const code = ('000' + Math.floor(Math.random() * 10000)).slice(-4);
    const sel = Utilities.getUuid();
    modifier_('Comptes', c.id, { sel: sel, hash: hacher_(sel, code) });
    CacheService.getScriptCache().remove('essais_' + c.identifiant.toLowerCase());
    return { message: 'Nouveau code créé pour ' + c.nom + '.', code: code };
  },
  /* --- Images des documents : sceau (bas de page) et blason (en-tête), stockées en morceaux dans Ressources --- */
  'image.definir': function (moi, p) {
    exiger_(moi, 'comptes');
    const nom = nomImage_(p.nom);
    const img = String(p.image || '');
    if (!/^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(img)) throw new Error('Image invalide.');
    if (img.length > 900000) throw new Error('Image trop lourde.');
    effacerRessource_(nom);
    const morceaux = [];
    for (let i = 0; i * 45000 < img.length; i++) morceaux.push({ cle: nom + '#' + i, valeur: 'x' + img.slice(i * 45000, (i + 1) * 45000) }); // « x » : évite qu'un morceau soit lu comme formule
    onglet_('Ressources').getRange('B:B').setNumberFormat('@');
    ajouterPlusieurs_('Ressources', morceaux);
    setParam_(nom + 'Version', String(new Date().getTime()));
    return IMAGES_DOC[nom] + ' enregistré : il apparaîtra sur les devis et les factures.';
  },
  /* --- Nom de l'appli (en haut à gauche, écran de connexion, documents, Discord) --- */
  'app.nom': function (moi, p) {
    exiger_(moi, 'comptes');
    const nom = texte_(p.nom, 'Nom de l\'appli', 60);
    setParam_('appNom', nom);
    return 'Nom de l\'appli changé : ' + nom + '.';
  },
  'image.retirer': function (moi, p) {
    exiger_(moi, 'comptes');
    const nom = nomImage_(p.nom);
    effacerRessource_(nom);
    setParam_(nom + 'Version', '');
    return IMAGES_DOC[nom] + ' retiré.';
  },
  // Anciennes actions, gardées pour les pages déjà ouvertes.
  'sceau.definir': function (moi, p) { return ACTIONS['image.definir'](moi, { nom: 'sceau', image: p.image }); },
  'sceau.retirer': function (moi, p) { return ACTIONS['image.retirer'](moi, { nom: 'sceau' }); },
  /* --- Notifications Discord (adresse du webhook gardée dans les propriétés du script) --- */
  'discord.definir': function (moi, p) {
    exiger_(moi, 'comptes');
    const url = String(p.url || '').trim();
    if (!/^https:\/\/(?:canary\.|ptb\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url)) {
      throw new Error('Adresse de webhook Discord invalide.');
    }
    PropertiesService.getScriptProperties().setProperty('DISCORD_WEBHOOK', url);
    return 'Webhook Discord enregistré.';
  },
  'discord.retirer': function (moi, p) {
    exiger_(moi, 'comptes');
    PropertiesService.getScriptProperties().deleteProperty('DISCORD_WEBHOOK');
    return 'Notifications Discord désactivées.';
  },
  /* --- Webhook Discord dédié à la récolte --- */
  'discord.recolte.definir': function (moi, p) {
    exiger_(moi, 'comptes');
    const url = String(p.url || '').trim();
    if (!/^https:\/\/(?:canary\.|ptb\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url)) {
      throw new Error('Adresse de webhook Discord invalide.');
    }
    PropertiesService.getScriptProperties().setProperty('DISCORD_WEBHOOK_RECOLTE', url);
    return 'Webhook Discord de la récolte enregistré.';
  },
  'discord.recolte.retirer': function (moi, p) {
    exiger_(moi, 'comptes');
    PropertiesService.getScriptProperties().deleteProperty('DISCORD_WEBHOOK_RECOLTE');
    return 'Annonces de la récolte sur Discord désactivées.';
  },
  'discord.recolte.tester': function (moi, p) {
    exiger_(moi, 'comptes');
    const r = envoyerDiscord_({ embeds: [{ title: '🌾 Test des annonces de récolte', description: 'Les inscriptions aux créneaux de récolte arriveront ici.', color: 0x3F9B4F, footer: { text: 'Envoyé par ' + moi.nom } }] }, 'DISCORD_WEBHOOK_RECOLTE');
    if (r !== true) throw new Error('Échec de l\'envoi : ' + r);
    return 'Message de test envoyé sur le salon de la récolte.';
  },
  'discord.tester': function (moi, p) {
    exiger_(moi, 'comptes');
    const r = envoyerDiscord_({ embeds: [{ title: '🐝 Test des notifications', description: 'Les nouvelles commandes du Domaine Lumidor arriveront ici.', color: 0xD99A1E, footer: { text: 'Envoyé par ' + moi.nom } }] });
    if (r !== true) throw new Error('Échec de l\'envoi : ' + r);
    return 'Message de test envoyé sur Discord.';
  },
  /** Test : envoie sur Discord un devis d'exemple généré par l'interface. */
  'discord.testerDevis': function (moi, p) {
    exiger_(moi, 'comptes');
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+\/=]+)$/.exec(String(p.image || ''));
    if (!m || m[1].length > 7000000) throw new Error('Image du devis invalide.');
    const r = envoyerDiscordFichier_({ content: '🐝 **Test** — devis d\'exemple envoyé par ' + moi.nom }, 'Devis-exemple.jpg', m[1]);
    if (r !== true) throw new Error('Échec de l\'envoi : ' + r);
    return 'Devis d\'exemple envoyé sur Discord.';
  },
  /** Supprime une ligne du journal (repérée par son contenu exact ; la plus récente si doublon). */
  'journal.supprimer': function (moi, p) {
    exiger_(moi, 'journal.suppr');
    const sh = onglet_('Journal');
    const n = sh.getLastRow() - 1;
    if (n < 1) throw new Error('Le journal est vide.');
    const cible = [p.quand, p.par, p.action, p.details].map(function (v) { return String(v === undefined ? '' : v); }).join('\u0001');
    const lignes = sh.getRange(2, 1, n, 4).getValues();
    for (let i = lignes.length - 1; i >= 0; i--) {
      if (lignes[i].map(String).join('\u0001') === cible) { sh.deleteRow(i + 2); return 'Ligne supprimée du journal.'; }
    }
    throw new Error('Cette ligne n\'existe plus dans le journal.');
  },
  'motdepasse.changer': function (moi, p) {
    const c = lire_('Comptes').filter(function (x) { return x.id === moi.id; })[0];
    if (hacher_(c.sel, String(p.ancien || '')) !== c.hash) throw new Error('Ancien mot de passe incorrect.');
    if (String(p.nouveau || '').length < MDP_MIN) throw new Error('Le nouveau mot de passe doit faire au moins ' + MDP_MIN + ' caractères.');
    const sel = Utilities.getUuid();
    modifier_('Comptes', c.id, { sel: sel, hash: hacher_(sel, String(p.nouveau)) });
    return 'Mot de passe changé.';
  },

  /* --- Semaine --- */
  'semaine.cloturer': function (moi, p) {
    exiger_(moi, 'cloture');
    cloturer_(moi.nom);
    return 'Semaine clôturée et archivée. Les onglets repartent à zéro.';
  }
};

/* ================================================================
 * CALCULS
 * ================================================================ */

function arrondi_(n) { return Math.round(n * 100) / 100; }
function qteTxt_(n) { return String(arrondi_(n)).replace('.', ','); }

/* --- Recettes de fabrication : ingrédients (entrées) → produits obtenus (sorties) --- */
function lignesRecette_(brutes, quoi, catalogue) {
  if (!Array.isArray(brutes) || !brutes.length) throw new Error('Ajoute au moins un produit dans « ' + quoi + ' ».');
  if (brutes.length > 20) throw new Error('20 produits maximum dans « ' + quoi + ' ».');
  const vus = {};
  return brutes.map(function (l, i) {
    const pr = catalogue.filter(function (x) { return x.id === l.produitId; })[0];
    if (!pr) throw new Error('Choisis le produit de la ligne ' + (i + 1) + ' dans « ' + quoi + ' ».');
    if (vus[pr.id]) throw new Error(pr.nom + ' apparaît deux fois dans « ' + quoi + ' ».');
    vus[pr.id] = true;
    return { produitId: pr.id, quantite: nombre_(l.quantite, 'Quantité de ' + pr.nom, 0.01) };
  });
}
function validerRecette_(p) {
  const catalogue = lire_('Catalogue');
  return {
    nom: texte_(p.nom, 'Nom de la recette', 80),
    entrees: JSON.stringify(lignesRecette_(p.entrees, 'Ingrédients', catalogue)),
    sorties: JSON.stringify(lignesRecette_(p.sorties, 'Produits obtenus', catalogue))
  };
}
function lireRecettes_() {
  const lit = function (t) { try { const l = JSON.parse(t); return Array.isArray(l) ? l : []; } catch (e) { return []; } };
  return lire_('Recettes').map(function (r) {
    return { id: r.id, nom: r.nom, entrees: lit(r.entrees), sorties: lit(r.sorties) };
  }).sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); });
}

/** Tarif : « breche » (La Brèche) ou « hors » (hors Brèche). */
const ZONES = { breche: 'La Brèche', hors: 'Hors Brèche' };
function zone_(v) {
  if (v === undefined || v === null || v === '') return ''; // sans tarif précisé : prix Brèche
  if (!ZONES[v]) throw new Error('Tarif inconnu : choisis La Brèche ou Hors Brèche.');
  return v;
}
function prixPour_(produit, zone) {
  return zone === 'hors' ? (produit.prixHors || produit.prix) : produit.prix;
}

/** Lignes d'une commande ; les anciennes commandes à un seul produit sont converties. */
function lignesCommande_(c) {
  if (c.lignes) {
    try { const l = JSON.parse(c.lignes); if (Array.isArray(l) && l.length) return l; } catch (e) {}
  }
  return [{ produitId: c.produitId, produit: c.produit, quantite: c.quantite, prix: c.prix }];
}

function resumeLignes_(lignes) {
  return lignes.map(function (l) { return l.quantite + ' × ' + l.produit; }).join(', ').slice(0, 300);
}

/** Bilan de la semaine en cours. Les salaires comptent pour max(salaire prévu, salaire payé) par employé. */
/** Ce qu'il reste à payer à un employé pour la semaine en cours. */
function resteAPayer_(e) {
  const deja = lire_('Depenses').filter(function (d) { return d.categorie === 'Salaire' && d.employeId === e.id; })
    .reduce(function (s, d) { return s + d.montant; }, 0);
  return arrondi_(Math.max(0, e.salaire - deja));
}

function bilan_(ventes, depenses, effectifs) {
  const ca = ventes.reduce(function (s, v) { return s + v.montant; }, 0);
  const horsSalaire = depenses.filter(function (d) { return d.categorie !== 'Salaire'; })
    .reduce(function (s, d) { return s + d.montant; }, 0);
  const payes = {};
  let salairesLibres = 0;
  const actifs = effectifs.filter(function (e) { return e.actif; });
  const idsActifs = actifs.map(function (e) { return e.id; });
  depenses.filter(function (d) { return d.categorie === 'Salaire'; }).forEach(function (d) {
    if (d.employeId && idsActifs.indexOf(d.employeId) >= 0) payes[d.employeId] = (payes[d.employeId] || 0) + d.montant;
    else salairesLibres += d.montant;
  });
  const salaires = actifs.reduce(function (s, e) { return s + Math.max(e.salaire, payes[e.id] || 0); }, 0) + salairesLibres;
  return {
    ca: arrondi_(ca),
    depenses: arrondi_(horsSalaire),
    salaires: arrondi_(salaires),
    benefice: arrondi_(ca - horsSalaire - salaires),
    nbVentes: ventes.length,
    payes: payes
  };
}

function tauxTaxe_() {
  const v = String(getParam_('tauxTaxe'));
  return v === '' ? TAUX_TAXE_DEFAUT : Number(v);
}

/**
 * Rapport financier d'une semaine : gains, loyer, autres dépenses, salaires, bénéfice net, taxe.
 * o = { debut, fin, enCours, ca, nbVentes, salaires, depenses (liste), compteurs, taux }
 */
function rapport_(o) {
  const parCategorie = {};
  o.depenses.forEach(function (d) { parCategorie[d.categorie] = arrondi_((parCategorie[d.categorie] || 0) + d.montant); });
  const loyer = arrondi_(parCategorie.Loyer || 0);
  const horsSalaire = arrondi_(o.depenses.filter(function (d) { return d.categorie !== 'Salaire'; })
    .reduce(function (s, d) { return s + d.montant; }, 0));
  const autres = arrondi_(horsSalaire - loyer);
  const benefice = arrondi_(o.ca - horsSalaire - o.salaires);
  const taxe = benefice > 0 ? arrondi_(benefice * o.taux / 100) : 0;
  return {
    debut: o.debut, fin: o.fin, enCours: !!o.enCours,
    ca: arrondi_(o.ca), nbVentes: o.nbVentes, loyer: loyer, autres: autres, salaires: arrondi_(o.salaires),
    depensesTotal: arrondi_(horsSalaire + o.salaires), benefice: benefice,
    taux: o.taux, taxe: taxe, net: arrondi_(benefice - taxe),
    parCategorie: parCategorie, compteurs: o.compteurs
  };
}

function compteurs_(ventes) {
  const m = {};
  ventes.forEach(function (v) {
    if (!m[v.produitId]) m[v.produitId] = { produitId: v.produitId, produit: v.produit, quantite: 0, montant: 0 };
    m[v.produitId].quantite += v.quantite;
    m[v.produitId].montant += v.montant;
  });
  return Object.keys(m).map(function (k) { return m[k]; })
    .sort(function (a, b) { return b.quantite - a.quantite; });
}

function etat_(moi) {
  const a = function (d) { return moi.droits.indexOf(d) >= 0; };
  const catalogue = lire_('Catalogue');
  const ventes = lire_('Ventes');
  const depenses = lire_('Depenses');
  const effectifs = lire_('Effectifs');
  const b = bilan_(ventes, depenses, effectifs);
  const tri = function (l) { return l.slice().sort(function (x, y) { return x.date < y.date ? 1 : x.date > y.date ? -1 : 0; }); };

  const etat = {
    app: nomApp_(), devise: DEVISE, aujourdhui: aujourdhui_(),
    moi: { id: moi.id, nom: moi.nom, identifiant: moi.identifiant, role: moi.role, roleLabel: ROLES[moi.role].label, droits: moi.droits },
    semaine: { debut: getParam_('debutSemaine') },
    sceauVersion: getParam_('sceauVersion'),
    blasonVersion: getParam_('blasonVersion'),
    discordActif: moi.droits.indexOf('comptes') >= 0 ? discordActif_() : undefined,
    discordRecolteActif: moi.droits.indexOf('comptes') >= 0 ? discordRecolteActif_() : undefined,
    catalogue: catalogue.map(function (p) {
      const o = { id: p.id, nom: p.nom, prix: p.prix, prixHors: p.prixHors || p.prix, actif: p.actif, prodJour: Number(p.prodJour) || 0, reserve: Number(p.reserve) || 0, ctrlVente: p.ctrlVente === true, maxVente: Number(p.maxVente) || 0 };
      if (a('stock')) o.stock = p.stock;
      return o;
    }),
    categories: CATEGORIES_DEPENSES,
    roles: Object.keys(ROLES).map(function (k) { return { id: k, label: ROLES[k].label }; })
  };
  if (a('ventes') || a('finances')) etat.compteurs = compteurs_(ventes);
  if (a('ventes')) etat.ventes = tri(ventes);
  // Récolte : créneaux de présence (2 semaines en arrière, 7 semaines devant), visibles par tous
  const jourRel_ = function (n) { const d = new Date(); d.setDate(d.getDate() + n); return Utilities.formatDate(d, FUSEAU, 'yyyy-MM-dd'); };
  const rDeb = jourRel_(-14), rFin = jourRel_(56);
  etat.recoltes = lire_('Recoltes').filter(function (r) { return r.date >= rDeb && r.date <= rFin; }).map(function (r) {
    return { id: r.id, date: r.date, debut: Number(r.debut) || 0, fin: Number(r.fin) || 0, compteId: r.compteId, nom: r.nom };
  });
  if (a('commandes')) {
    // Ordre d'arrivée : date de la commande, puis ordre d'enregistrement (ordre des lignes de la feuille).
    etat.commandes = lire_('Commandes').map(function (c, i) { c.lignes = lignesCommande_(c); c.rang = i; c.heureLivraison = String(c.heureLivraison || '').replace(/^'/, ''); return c; })
      .sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : x.rang - y.rang; });
    etat.membres = lire_('Comptes').filter(function (x) { return x.actif; }).map(function (x) { return { id: x.id, nom: x.nom }; })
      .sort(function (x, y) { return x.nom.localeCompare(y.nom, 'fr'); });
  }
  if (a('stock')) etat.recettes = lireRecettes_();
  if (a('stock')) etat.mouvements = tri(lire_('Mouvements')).slice(0, 50);
  if (a('finances')) {
    etat.bilan = { ca: b.ca, depenses: b.depenses, salaires: b.salaires, benefice: b.benefice, nbVentes: b.nbVentes };
    etat.rapport = rapport_({
      debut: getParam_('debutSemaine'), fin: aujourdhui_(), enCours: true, ca: b.ca, nbVentes: b.nbVentes,
      salaires: b.salaires, depenses: depenses, compteurs: compteurs_(ventes), taux: tauxTaxe_()
    });
    etat.rapport.depensesListe = depenses;
  }
  if (a('depenses')) {
    etat.depenses = tri(depenses);
    etat.employes = effectifs.filter(function (e) { return e.actif; }).map(function (e) { return { id: e.id, nom: e.nom }; });
  }
  if (a('effectifs')) {
    etat.effectifs = effectifs.map(function (e) {
      return { id: e.id, nom: e.nom, poste: e.poste, salaire: e.salaire, actif: e.actif, payeSemaine: arrondi_(b.payes[e.id] || 0) };
    });
  }
  if (a('tresorerie')) {
    const t = tri(lire_('Tresorerie'));
    etat.tresorerie = { lignes: t, solde: arrondi_(t.reduce(function (s, x) { return s + x.montant; }, 0)) };
  }
  if (a('comptes') || a('grades')) {
    etat.comptes = lire_('Comptes').map(function (c) { return { id: c.id, identifiant: c.identifiant, nom: c.nom, role: c.role, actif: c.actif }; });
  }
  if (a('historique')) etat.journal = lireJournal_(JOURNAL_MAX_AFFICHE);
  if (a('finances')) {
    etat.historique = lire_('HistBilans').sort(function (x, y) { return x.debut < y.debut ? 1 : -1; });
  }
  return etat;
}

/* ================================================================
 * CLÔTURE HEBDOMADAIRE
 * ================================================================ */

/** Appelée automatiquement chaque lundi vers minuit (heure de Paris). */
function clotureAutomatique() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (getParam_('debutSemaine') === aujourdhui_()) return; // déjà clôturée aujourd'hui
    cloturer_('Automatique');
    journal_('Automatique', 'Semaine clôturée', 'clôture automatique du lundi');
  } finally {
    lock.releaseLock();
  }
}

function cloturer_(par) {
  const debut = getParam_('debutSemaine') || aujourdhui_();
  const fin = aujourdhui_();
  const ventes = lire_('Ventes');
  const depenses = lire_('Depenses');
  const catalogue = lire_('Catalogue');
  const b = bilan_(ventes, depenses, lire_('Effectifs'));
  const r = rapport_({ debut: debut, fin: fin, ca: b.ca, nbVentes: b.nbVentes, salaires: b.salaires, depenses: depenses, compteurs: [], taux: tauxTaxe_() });

  ajouter_('HistBilans', {
    id: nouvelId_('S'), debut: debut, fin: fin, ca: b.ca, depenses: b.depenses, salaires: b.salaires,
    benefice: b.benefice, nbVentes: b.nbVentes, cloturePar: par,
    clotureLe: Utilities.formatDate(new Date(), FUSEAU, 'yyyy-MM-dd HH:mm'),
    loyer: r.loyer, tauxTaxe: String(r.taux), taxe: r.taxe
  });
  ajouterPlusieurs_('HistVentes', ventes.map(function (v) { v.semaine = debut; return v; }));
  ajouterPlusieurs_('HistDepenses', depenses.map(function (d) { d.semaine = debut; return d; }));
  ajouterPlusieurs_('HistStock', catalogue.map(function (p) { return { semaine: debut, produitId: p.id, produit: p.nom, stockFinal: p.stock }; }));

  // Le stock n'est pas remis à zéro : il continue d'une semaine à l'autre (une photo est archivée dans HistStock).
  ONGLETS_HEBDO.forEach(vider_);
  setParam_('debutSemaine', fin);
  purger_();
}

/** Ménage à la clôture : créneaux de récolte de plus de 30 jours, journal limité aux 5 000 dernières lignes. */
function purger_() {
  try {
    const limite = Utilities.formatDate(new Date(Date.now() - 30 * 86400000), FUSEAU, 'yyyy-MM-dd');
    const toutes = lire_('Recoltes'), gardees = toutes.filter(function (r) { return r.date >= limite; });
    if (gardees.length < toutes.length) { vider_('Recoltes'); ajouterPlusieurs_('Recoltes', gardees); }
    const j = onglet_('Journal'), trop = j.getLastRow() - 1 - JOURNAL_MAX_LIGNES;
    if (trop > 0) j.deleteRows(2, trop);
  } catch (e) {}
}
const JOURNAL_MAX_LIGNES = 5000;

/* ================================================================
 * DISCORD
 * ================================================================ */

/** Envoie un message au webhook ; renvoie true, ou le texte de l'erreur. */
function envoyerDiscord_(message, cle) {
  const url = PropertiesService.getScriptProperties().getProperty(cle || 'DISCORD_WEBHOOK');
  if (!url) return 'aucun webhook configuré';
  message.allowed_mentions = { parse: [] }; // jamais de @everyone / @here
  message.username = nomApp_();
  try {
    const rep = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(message), muteHttpExceptions: true
    });
    const code = rep.getResponseCode();
    return code >= 200 && code < 300 ? true : 'Discord a répondu ' + code;
  } catch (e) {
    return String(e && e.message || e);
  }
}

/** Envoie un message avec un fichier joint (multipart). */
function envoyerDiscordFichier_(message, nomFichier, base64) {
  const url = PropertiesService.getScriptProperties().getProperty('DISCORD_WEBHOOK');
  if (!url) return 'aucun webhook configuré';
  message.allowed_mentions = { parse: [] };
  message.username = nomApp_();
  message.attachments = [{ id: 0, filename: nomFichier }];
  try {
    // Corps multipart construit à la main (UTF-8) : l'encodage automatique d'UrlFetchApp n'est pas fiable avec Discord.
    const limite = '----Lumidor' + Utilities.getUuid().replace(/-/g, '');
    const debut = '--' + limite + '\r\n' +
      'Content-Disposition: form-data; name="payload_json"\r\n' +
      'Content-Type: application/json; charset=utf-8\r\n\r\n' +
      JSON.stringify(message) + '\r\n' +
      '--' + limite + '\r\n' +
      'Content-Disposition: form-data; name="files[0]"; filename="' + nomFichier + '"\r\n' +
      'Content-Type: image/jpeg\r\n\r\n';
    const fin = '\r\n--' + limite + '--\r\n';
    const octets = Utilities.newBlob(debut).getBytes()
      .concat(Utilities.base64Decode(base64))
      .concat(Utilities.newBlob(fin).getBytes());
    const rep = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'multipart/form-data; boundary=' + limite, payload: octets, muteHttpExceptions: true
    });
    const code = rep.getResponseCode();
    return code >= 200 && code < 300 ? true : 'Discord a répondu ' + code + ' : ' + rep.getContentText().slice(0, 200);
  } catch (e) {
    return String(e && e.message || e);
  }
}

/** Webhook séparé pour les annonces de la récolte. */
function discordRecolteActif_() {
  return !!PropertiesService.getScriptProperties().getProperty('DISCORD_WEBHOOK_RECOLTE');
}
function discordActif_() {
  return !!PropertiesService.getScriptProperties().getProperty('DISCORD_WEBHOOK');
}

/** Message envoyé quand une commande est enregistrée. Renvoie null si Discord n'est pas configuré. */
function notifierCommandeDiscord_(c, lignes, moi) {
  if (!discordActif_()) return null;
  const fr = function (d) { const p = String(d).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : d; };
  const net = function (t) { return String(t || '—').replace(/([*_~`|>\\])/g, '\\$1'); };
  const produits = lignes.map(function (l) {
    return '• **' + l.quantite + ' ×** ' + net(l.produit) + ' — ' + l.prix + ' ' + DEVISE;
  }).join('\n').slice(0, 1024);
  const r = envoyerDiscord_({
    embeds: [{
      title: '📦 Nouvelle commande — ' + net(c.client).slice(0, 200),
      color: 0xD99A1E,
      fields: [
        { name: 'Date de la commande', value: fr(c.date), inline: true },
        { name: 'Nom du client', value: net(c.client).slice(0, 1024), inline: true },
        { name: 'Lieu de vie / de travail', value: net(c.lieu).slice(0, 1024), inline: true },
        { name: 'Tarif', value: ZONES[c.zone] || '—', inline: true },
        { name: 'Quantité et produit commandé', value: produits || '—', inline: false },
        { name: 'Prix', value: '**' + c.prix + ' ' + DEVISE + '**', inline: true },
        { name: 'À livrer pour', value: fr(c.livrerPour), inline: true }
      ],
      footer: { text: 'Enregistrée par ' + moi.nom + ' · N° ' + c.id },
      timestamp: new Date().toISOString()
    }]
  });
  return r === true;
}

/** À lancer une fois depuis l'éditeur pour autoriser l'envoi vers Discord. */
function autoriserDiscord() {
  UrlFetchApp.fetch('https://discord.com/api/v10/gateway', { muteHttpExceptions: true });
  Logger.log('Autorisation accordée : l\'app peut envoyer des messages sur Discord.');
}

/** Image du sceau pour les devis et factures (chargée seulement quand on génère un document). */
const IMAGES_DOC = { sceau: 'Sceau', blason: 'Blason' };
function nomImage_(n) {
  if (!IMAGES_DOC[n]) throw new Error('Image inconnue.');
  return n;
}
/** Image d'un document (sceau ou blason), chargée seulement quand on génère un devis ou une facture. */
function imageDoc(jeton, nom) {
  try {
    session_(jeton);
    return { ok: true, image: lireRessource_(nomImage_(nom)) };
  } catch (e) {
    return { ok: false, erreur: String(e && e.message || e) };
  }
}
function sceau(jeton) {
  try {
    session_(jeton);
    return { ok: true, image: lireRessource_('sceau') };
  } catch (e) {
    return { ok: false, erreur: String(e && e.message || e) };
  }
}

function lireRessource_(nom) {
  return lire_('Ressources')
    .filter(function (r) { return r.cle.indexOf(nom + '#') === 0; })
    .sort(function (a, b) { return Number(a.cle.split('#')[1]) - Number(b.cle.split('#')[1]); })
    .map(function (r) { return r.valeur.slice(1); }).join('');
}

function effacerRessource_(nom) {
  const sh = onglet_('Ressources');
  const n = sh.getLastRow() - 1;
  if (n < 1) return;
  const cles = sh.getRange(2, 1, n, 1).getValues();
  for (let i = cles.length - 1; i >= 0; i--) {
    if (String(cles[i][0]).indexOf(nom + '#') === 0) sh.deleteRow(i + 2);
  }
  oublier_('Ressources');
}

/** Détail d'une semaine archivée (appelé depuis l'onglet Historique). */
function detailSemaine(jeton, semaine) {
  try {
    const moi = session_(jeton);
    exiger_(moi, 'finances');
    const f = function (l) { return l.filter(function (x) { return x.semaine === semaine; }); };
    const ventes = f(lire_('HistVentes')), depenses = f(lire_('HistDepenses'));
    const bil = lire_('HistBilans').filter(function (x) { return x.debut === semaine; })[0];
    if (!bil) throw new Error('Semaine introuvable.');
    const t = String(bil.tauxTaxe);
    const rapport = rapport_({
      debut: bil.debut, fin: bil.fin, ca: bil.ca, nbVentes: bil.nbVentes, salaires: bil.salaires,
      depenses: depenses, compteurs: compteurs_(ventes), taux: t === '' ? tauxTaxe_() : Number(t)
    });
    rapport.cloturePar = bil.cloturePar;
    rapport.depensesListe = depenses;
    return {
      ok: true,
      data: { rapport: rapport, ventes: ventes, depenses: depenses, stock: f(lire_('HistStock')), compteurs: rapport.compteurs }
    };
  } catch (e) {
    const msg = String(e && e.message || e);
    return msg === 'SESSION' ? { ok: false, session: true, erreur: 'Session expirée.' } : { ok: false, erreur: msg };
  }
}

/* ================================================================
 * JOURNAL DES ACTIONS (onglet Historique)
 * ================================================================ */

const JOURNAL_MAX_AFFICHE = 400;

/** Ajoute une ligne au journal. Ne bloque jamais l'action en cas d'erreur. */
function journal_(par, action, details) {
  try {
    ajouter_('Journal', {
      quand: Utilities.formatDate(new Date(), FUSEAU, "yyyy-MM-dd 'à' HH:mm:ss"),
      par: par, action: action, details: String(details || '').slice(0, 300)
    });
  } catch (e) {}
}

/** Dernières lignes du journal (les plus récentes d'abord), sans tout relire. */
function lireJournal_(n) {
  const sh = onglet_('Journal');
  const der = sh.getLastRow();
  if (der < 2) return [];
  const debut = Math.max(2, der - n + 1);
  const cols = SCHEMA.Journal;
  return sh.getRange(debut, 1, der - debut + 1, cols.length).getValues()
    .filter(function (r) { return r[0] !== ''; })
    .map(function (r) { const o = {}; cols.forEach(function (c, i) { o[c] = String(r[i]); }); return o; })
    .reverse();
}

/**
 * Décrit une action AVANT qu'elle s'exécute (pour connaître encore le nom de ce qu'on supprime).
 * Ne contient jamais de mot de passe, de code, d'adresse de webhook ni d'image.
 */
function decrireAction_(action, p) {
  const trouve = function (onglet, id) { try { return lire_(onglet).filter(function (x) { return x.id === id; })[0] || {}; } catch (e) { return {}; } };
  const nomP = function (id) { return trouve('Catalogue', id).nom || '?'; };
  const z = function (v) { return ZONES[v] ? ' (' + ZONES[v] + ')' : ''; };
  const m = function (v) { return v === '' || v === undefined ? 'prix auto' : v + ' ' + DEVISE; };
  const lignes = function (l) { return (l || []).map(function (x) { return x.quantite + ' × ' + nomP(x.produitId); }).join(', '); };
  const frD = function (d) { const x = String(d || '').split('-'); return x.length === 3 ? x[2] + '/' + x[1] + '/' + x[0] : d; };
  let c, v;
  switch (action) {
    case 'catalogue.ajouter': return ['Produit ajouté', p.nom + ' — Brèche ' + p.prix + ' ' + DEVISE + ', hors Brèche ' + (p.prixHors === '' || p.prixHors === undefined ? p.prix : p.prixHors) + ' ' + DEVISE];
    case 'catalogue.modifier': return ['Produit modifié', p.nom + ' — Brèche ' + p.prix + ' ' + DEVISE + ', hors Brèche ' + p.prixHors + ' ' + DEVISE + (p.actif === false ? ', retiré de la vente' : '')];
    case 'catalogue.supprimer': return ['Produit supprimé', nomP(p.id)];
    case 'produit.controleVente': return [p.ctrlVente === true ? 'Contrôle de vente activé' : 'Contrôle de vente désactivé', nomP(p.id) + (p.ctrlVente === true ? ' — max ' + p.maxVente + ' par vente' : '')];
    case 'stock.ajuster': return [Number(String(p.delta).replace(',', '.')) < 0 ? 'Stock retiré' : 'Stock ajouté', String(p.delta).replace(/^-/, '') + ' × ' + nomP(p.produitId)];
    case 'stock.definir': return ['Stock fixé', nomP(p.produitId) + ' → ' + p.quantite];
    case 'production.definir': return ['Production et réserve', nomP(p.produitId) + ' → ' + p.quantite + ' par jour' + (p.reserve === undefined || String(p.reserve).trim() === '' ? '' : ', réserve ' + p.reserve)];
    case 'vente.ajouter': var pv = trouve('Catalogue', p.produitId); return ['Vente', p.quantite + ' × ' + nomP(p.produitId) + ' à ' + p.acheteur + ' — ' + m(p.montant) + z(p.zone) + (pv.ctrlVente === true && Number(pv.maxVente) > 0 && Number(p.quantite) > Number(pv.maxVente) ? ' ⚠ maximum de vente dépassé (max ' + pv.maxVente + ')' : '')];
    case 'vente.supprimer': v = trouve('Ventes', p.id); return ['Vente supprimée', v.quantite + ' × ' + v.produit + ' à ' + v.acheteur + ' — ' + v.montant + ' ' + DEVISE];
    case 'commande.ajouter': return ['Commande enregistrée', p.client + (p.lieu ? ' (' + p.lieu + ')' : '') + ' : ' + lignes(p.lignes) + z(p.zone) + ' — à livrer pour le ' + frD(p.livrerPour)];
    case 'commande.devisDiscord': c = trouve('Commandes', p.id); return ['Devis envoyé sur Discord', c.client || ''];
    case 'commande.livrer': c = trouve('Commandes', p.id); return ['Commande livrée', c.client + ' — ' + c.prix + ' ' + DEVISE];
    case 'commande.prendreLivraison': c = trouve('Commandes', p.id); return ['Prend en charge une livraison', c.client || ''];
    case 'commande.lacherLivraison': c = trouve('Commandes', p.id); return ['Livraison remise à prendre', c.client || ''];
    case 'commande.annuler': c = trouve('Commandes', p.id); return ['Commande annulée', c.client + ' — ' + c.prix + ' ' + DEVISE];
    case 'commande.supprimer': c = trouve('Commandes', p.id); return ['Commande supprimée', c.client + ' — ' + c.prix + ' ' + DEVISE];
    case 'depense.ajouter': return ['Dépense', p.categorie + (p.libelle ? ' : ' + p.libelle : '') + ' — ' + p.montant + ' ' + DEVISE];
    case 'depense.supprimer': v = trouve('Depenses', p.id); return ['Dépense supprimée', v.categorie + ' : ' + v.libelle + ' — ' + v.montant + ' ' + DEVISE];
    case 'effectif.ajouter': return ['Employé ajouté', p.nom + (p.poste ? ' (' + p.poste + ')' : '') + ' — ' + p.salaire + ' ' + DEVISE + ' / semaine'];
    case 'effectif.modifier': return ['Employé modifié', p.nom + (p.poste ? ' (' + p.poste + ')' : '') + ' — ' + p.salaire + ' ' + DEVISE + ' / semaine' + (p.actif === false ? ', inactif' : '')];
    case 'effectif.supprimer': return ['Employé retiré', trouve('Effectifs', p.id).nom || '?'];
    case 'effectif.payer': v = trouve('Effectifs', p.id); return ['Salaire payé', (v.nom || '?') + (v.id ? ' — ' + resteAPayer_(v) + ' ' + DEVISE : '')];
    case 'effectif.annulerPaiement': return ['Paiement de salaire annulé', trouve('Effectifs', p.id).nom || '?'];
    case 'tresorerie.ajouter': return [p.sens === 'retrait' ? 'Trésorerie : retrait' : 'Trésorerie : ajout', p.montant + ' ' + DEVISE + ' — ' + p.libelle];
    case 'tresorerie.supprimer': v = trouve('Tresorerie', p.id); return ['Opération de trésorerie supprimée', v.libelle + ' — ' + v.montant + ' ' + DEVISE];
    case 'compte.ajouter': return ['Compte créé', p.nom + ' (' + p.identifiant + ') — ' + ((ROLES[p.role] || {}).label || p.role)];
    case 'compte.modifier': v = trouve('Comptes', p.id); return ['Compte modifié', (v.nom || p.nom) + ' — ' + ((ROLES[p.role] || {}).label || p.role) + (p.actif === false ? ', désactivé' : '') + (p.mdp ? ', mot de passe changé' : '')];
    case 'compte.supprimer': v = trouve('Comptes', p.id); return ['Compte supprimé', (v.nom || '?') + ' (' + (v.identifiant || '?') + ')'];
    case 'compte.nouveauCode': return ['Nouveau code généré', trouve('Comptes', p.id).nom || '?'];
    case 'compte.grade': return ['Grade modifié', (trouve('Comptes', p.id).nom || '?') + ' → ' + ((ROLES[p.role] || {}).label || p.role)];
    case 'motdepasse.changer': return ['Mot de passe changé', 'son propre compte'];
    case 'semaine.cloturer': return ['Semaine clôturée', 'archivée et remise à zéro'];
    case 'image.definir': case 'sceau.definir': return [(p.nom === 'blason' ? 'Blason' : 'Sceau') + ' des documents changé', ''];
    case 'image.retirer': case 'sceau.retirer': return [(p.nom === 'blason' ? 'Blason' : 'Sceau') + ' des documents retiré', ''];
    case 'app.nom': return ['Nom de l\'appli changé', String(p.nom || '')];
    case 'discord.definir': return ['Webhook Discord modifié', ''];
    case 'discord.retirer': return ['Notifications Discord désactivées', ''];
    case 'discord.tester': return ['Test Discord', 'message de test'];
    case 'discord.recolte.definir': return ['Webhook Discord récolte modifié', ''];
    case 'discord.recolte.retirer': return ['Annonces récolte Discord désactivées', ''];
    case 'discord.recolte.tester': return ['Test Discord récolte', 'message de test'];
    case 'discord.testerDevis': return ['Test Discord', 'devis d\'exemple'];
    case 'recette.ajouter': return ['Recette créée', p.nom + ' : ' + lignes(p.entrees) + ' → ' + lignes(p.sorties)];
    case 'recette.modifier': return ['Recette modifiée', p.nom + ' : ' + lignes(p.entrees) + ' → ' + lignes(p.sorties)];
    case 'recette.supprimer': return ['Recette supprimée', trouve('Recettes', p.id).nom || '?'];
    case 'journal.supprimer': return ['Entrée du journal supprimée', '« ' + p.action + ' » de ' + p.par + ' (' + String(p.quand).replace(' à ', ' ') + ')'];
    case 'taxe.definir': return ['Taux de taxe modifié', p.taux + ' % du bénéfice net'];
    case 'fabrication.lancer': return ['Fabrication', p.fois + ' × ' + (trouve('Recettes', p.recetteId).nom || '?')];
    case 'recolte.ajouter': return ['Présence récolte', String(p.date || '').split('-').reverse().join('/') + ' ' + p.debut + ' → ' + p.fin];
    case 'recolte.supprimer': v = trouve('Recoltes', p.id); return ['Créneau récolte retiré', (v.nom || '?') + ' — ' + String(v.date || '').split('-').reverse().join('/') + ' ' + heureTxt_(v.debut) + ' → ' + heureTxt_(v.fin)];
    default: return [action, ''];
  }
}

