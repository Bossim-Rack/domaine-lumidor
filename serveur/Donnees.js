/**
 * Données — structure du classeur et accès aux onglets.
 * Chaque onglet du classeur a une ligne d'en-tête ; la colonne A est l'identifiant.
 */

const SCHEMA = {
  Catalogue:    ['id', 'nom', 'prix', 'stock', 'actif', 'prixHors', 'prodJour', 'reserve', 'ctrlVente', 'maxVente'],
  Mouvements:   ['id', 'date', 'produitId', 'produit', 'delta', 'motif', 'par'],
  Ventes:       ['id', 'date', 'produitId', 'produit', 'quantite', 'montant', 'acheteur', 'par', 'zone'],
  Depenses:     ['id', 'date', 'categorie', 'libelle', 'employeId', 'montant', 'par'],
  Effectifs:    ['id', 'nom', 'poste', 'salaire', 'actif'],
  Tresorerie:   ['id', 'date', 'libelle', 'montant', 'par'],
  Commandes:    ['id', 'date', 'client', 'lieu', 'produitId', 'produit', 'quantite', 'prix', 'livrerPour', 'statut', 'par', 'venteId', 'lignes', 'livreLe', 'zone', 'heureLivraison', 'livreurId', 'livreur'],
  Comptes:      ['id', 'identifiant', 'nom', 'role', 'sel', 'hash', 'actif'],
  HistBilans:   ['id', 'debut', 'fin', 'ca', 'depenses', 'salaires', 'benefice', 'nbVentes', 'cloturePar', 'clotureLe', 'loyer', 'tauxTaxe', 'taxe'],
  HistVentes:   ['semaine', 'id', 'date', 'produitId', 'produit', 'quantite', 'montant', 'acheteur', 'par', 'zone'],
  HistDepenses: ['semaine', 'id', 'date', 'categorie', 'libelle', 'employeId', 'montant', 'par'],
  HistStock:    ['semaine', 'produitId', 'produit', 'stockFinal'],
  Parametres:   ['cle', 'valeur'],
  Ressources:   ['cle', 'valeur'],
  Recettes:     ['id', 'nom', 'entrees', 'sorties'],
  Recoltes:     ['id', 'date', 'debut', 'fin', 'compteId', 'nom', 'cree'],
  Journal:      ['quand', 'par', 'action', 'details']
};

/** Onglets dont des colonnes ont été ajoutées après la première installation. */
const ONGLETS_EVOLUES = ['Commandes', 'Catalogue', 'Ventes', 'HistVentes', 'HistBilans'];
const ENTETES_OK_ = {};

/** Onglets vidés à chaque clôture de semaine. */
const ONGLETS_HEBDO = ['Mouvements', 'Ventes', 'Depenses'];

const CHAMPS_NUM = ['prix', 'prixHors', 'loyer', 'taxe', 'stock', 'delta', 'quantite', 'montant', 'salaire', 'ca', 'depenses', 'salaires', 'benefice', 'nbVentes', 'stockFinal', 'prodJour', 'reserve', 'maxVente'];
const CHAMPS_BOOL = ['actif', 'ctrlVente'];

/*
 * Mémoire de l'exécution en cours : le classeur, les onglets et les lignes déjà lues ne sont
 * ouverts qu'une fois par appel (au lieu d'une fois par lecture). Toute écriture oublie l'onglet.
 */
let CLASSEUR_ = null;
const ONGLETS_ = {};
let LECTURES_ = {};
function oublier_(nom) { delete LECTURES_[nom]; }
function oublierTout_() { LECTURES_ = {}; }

function classeur_() {
  if (CLASSEUR_) return CLASSEUR_;
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID_V2');
  if (!id) throw new Error("Le classeur n'est pas encore créé : exécute la fonction installer() depuis l'éditeur.");
  CLASSEUR_ = SpreadsheetApp.openById(id);
  return CLASSEUR_;
}

function onglet_(nom) {
  if (ONGLETS_[nom]) return ONGLETS_[nom];
  const ss = classeur_();
  let sh = ss.getSheetByName(nom);
  if (!sh && SCHEMA[nom]) {
    // Onglet ajouté dans une nouvelle version : on le crée à la volée.
    sh = ss.insertSheet(nom);
    sh.getRange(1, 1, 1, SCHEMA[nom].length).setValues([SCHEMA[nom]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  if (!sh) throw new Error('Onglet introuvable : ' + nom);
  // Onglets dont la structure a gagné des colonnes : on complète l'en-tête une fois par exécution.
  if (ONGLETS_EVOLUES.indexOf(nom) >= 0 && !ENTETES_OK_[nom]) {
    const entete = sh.getRange(1, 1, 1, SCHEMA[nom].length);
    if (entete.getValues()[0].join('|') !== SCHEMA[nom].join('|')) {
      entete.setValues([SCHEMA[nom]]).setFontWeight('bold');
    }
    ENTETES_OK_[nom] = true;
  }
  ONGLETS_[nom] = sh;
  return sh;
}

function normaliser_(champ, v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, FUSEAU, 'yyyy-MM-dd');
  if (CHAMPS_NUM.indexOf(champ) >= 0) return Number(v) || 0;
  if (CHAMPS_BOOL.indexOf(champ) >= 0) return v === true || v === 'TRUE' || v === 'true';
  return v === null || v === undefined ? '' : String(v);
}

/** Lit toutes les lignes d'un onglet sous forme d'objets. */
function lire_(nom) {
  if (!LECTURES_[nom]) LECTURES_[nom] = lireFeuille_(nom);
  return LECTURES_[nom].map(function (o) { return Object.assign({}, o); }); // copies : on peut les modifier sans risque
}
function lireFeuille_(nom) {
  const cols = SCHEMA[nom];
  const sh = onglet_(nom);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, cols.length).getValues()
    .filter(function (r) { return r[0] !== '' && r[0] !== null; })
    .map(function (r) {
      const o = {};
      cols.forEach(function (c, i) { o[c] = normaliser_(c, r[i]); });
      return o;
    });
}

function enLigne_(nom, obj) {
  return SCHEMA[nom].map(function (c) { return obj[c] === undefined ? '' : obj[c]; });
}

function ajouter_(nom, obj) {
  oublier_(nom);
  onglet_(nom).appendRow(enLigne_(nom, obj));
  return obj;
}

function ajouterPlusieurs_(nom, objs) {
  if (!objs.length) return;
  oublier_(nom);
  const sh = onglet_(nom);
  sh.getRange(sh.getLastRow() + 1, 1, objs.length, SCHEMA[nom].length)
    .setValues(objs.map(function (o) { return enLigne_(nom, o); }));
}

function trouverLigne_(nom, id) {
  const sh = onglet_(nom);
  const n = sh.getLastRow() - 1;
  if (n < 1) return -1;
  const ids = sh.getRange(2, 1, n, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function modifier_(nom, id, champs) {
  const ligne = trouverLigne_(nom, id);
  if (ligne < 0) throw new Error('Élément introuvable.');
  const cols = SCHEMA[nom];
  const sh = onglet_(nom);
  const r = sh.getRange(ligne, 1, 1, cols.length);
  const vals = r.getValues()[0];
  Object.keys(champs).forEach(function (k) {
    const i = cols.indexOf(k);
    if (i > 0) vals[i] = champs[k];
  });
  r.setValues([vals]);
  oublier_(nom);
}

function supprimer_(nom, id) {
  const ligne = trouverLigne_(nom, id);
  if (ligne < 0) throw new Error('Élément introuvable.');
  onglet_(nom).deleteRow(ligne);
  oublier_(nom);
}

function vider_(nom) {
  oublier_(nom);
  const sh = onglet_(nom);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
}

function getParam_(cle) {
  const p = lire_('Parametres').filter(function (x) { return x.cle === cle; })[0];
  return p ? p.valeur : '';
}

function setParam_(cle, valeur) {
  if (trouverLigne_('Parametres', cle) < 0) ajouter_('Parametres', { cle: cle, valeur: valeur });
  else modifier_('Parametres', cle, { valeur: valeur });
}

function nouvelId_(prefixe) {
  return prefixe + Utilities.getUuid().slice(0, 8).toUpperCase();
}
