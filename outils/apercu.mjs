// Aperçu local : http://localhost:8080 — le site de docs/ avec le serveur (serveur/*.js) exécuté sur ton ordinateur.
// Les données de test vont dans .apercu/donnees.json (jamais dans la vraie base Google).
// Pour repartir de zéro : supprime le dossier .apercu.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { charger } from './gas-simule.mjs';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docs = path.join(racine, 'docs');
const PORT = Number(process.env.PORT || 8080);
const fichierDonnees = path.join(racine, '.apercu/donnees.json');
const neuf = !fs.existsSync(fichierDonnees);
const serveur = charger(['Donnees.js', 'Code.js'].map(f => path.join(racine, 'serveur', f)), fichierDonnees);
if (neuf) {
  serveur.appeler('installer', []);
  // Compte de test « thane » avec le mot de passe « 1234 » (aperçu local seulement).
  const c = serveur.contexte;
  const compte = c.lire_('Comptes').find(x => x.identifiant === 'thane');
  const sel = c.Utilities.getUuid();
  c.modifier_('Comptes', compte.id, { sel, hash: c.hacher_(sel, '1234') });
  serveur.appeler('infoPublique', []);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json' };

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (req.method === 'POST' && url === '/api') {
    let corps = '';
    req.on('data', c => { corps += c; });
    req.on('end', () => {
      let texte;
      try { texte = serveur.appeler('doPost', [{ postData: { contents: corps } }]).getContent(); }
      catch (e) { texte = JSON.stringify({ ok: false, erreur: String(e && e.message || e) }); }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(texte);
    });
    return;
  }
  if (url === '/config.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); res.end("window.CONFIG = { api: '/api' };"); return; }
  const f = path.join(docs, path.normalize(url === '/' ? 'index.html' : url).replace(/^([/\\]|\.\.[/\\])+/, ''));
  if (f.startsWith(docs) && fs.existsSync(f) && fs.statSync(f).isFile()) {
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  } else { res.writeHead(404); res.end('Introuvable'); }
}).listen(PORT, () => {
  console.log(`\n✓ Aperçu local : http://localhost:${PORT}`);
  console.log('  Compte de test : « Thane », mot de passe 1234 (aperçu local seulement).');
  console.log('  Données de test : .apercu/donnees.json (supprime le dossier .apercu pour repartir de zéro).');
  console.log('  Ctrl+C pour arrêter. Recharge la page après chaque modification.\n');
});
