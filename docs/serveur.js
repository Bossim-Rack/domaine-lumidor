/*
 * Pont vers le serveur Apps Script : imite google.script.run (que l'appli utilisait quand elle
 * était hébergée chez Google) en envoyant chaque appel au serveur par une requête POST.
 */
(function () {
  'use strict';
  function appeler(fn, args) {
    if (!window.CONFIG || !window.CONFIG.api) return Promise.reject(new Error('Le serveur n\'est pas encore configuré (docs/config.js).'));
    return fetch(window.CONFIG.api, { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) })
      .catch(function () { throw new Error('Le serveur ne répond pas. Vérifie ta connexion et réessaie.'); })
      .then(function (r) { return r.json().catch(function () { throw new Error('Réponse illisible du serveur.'); }); })
      .then(function (j) { if (!j.ok) throw new Error(j.erreur || 'Erreur inconnue.'); return j.data; });
  }
  function executeur(ok, ko) {
    return new Proxy({}, {
      get: function (_, nom) {
        if (nom === 'withSuccessHandler') return function (f) { return executeur(f, ko); };
        if (nom === 'withFailureHandler') return function (f) { return executeur(ok, f); };
        return function () {
          appeler(String(nom), Array.prototype.slice.call(arguments)).then(
            function (d) { if (ok) ok(d); },
            function (e) { if (ko) ko(e); else console.error(e); });
        };
      }
    });
  }
  window.google = { script: {
    run: executeur(null, null),
    url: { getLocation: function (cb) {
      var p = {}; new URLSearchParams(location.search).forEach(function (v, k) { p[k] = v; });
      cb({ parameter: p, hash: location.hash.slice(1) });
    } }
  } };
  window.appelServeur = appeler;
  // Nom de l'appli (modifiable dans l'onglet Comptes) sur l'écran de connexion.
  document.addEventListener('DOMContentLoaded', function () {
    appeler('infoPublique', []).then(function (r) {
      if (!r || !r.app) return;
      document.title = r.app;
      var h = document.getElementById('nom-app-connexion'); if (h) h.textContent = r.app;
    }).catch(function () {});
  });
})();
