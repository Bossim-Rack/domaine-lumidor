# Le Domaine Lumidor

Registre du domaine apicole : catalogue et carte publique, stock et fabrication, ventes, commandes (devis sur Discord),
récolte, dépenses, trésorerie et rapport PDF, effectifs et salaires, historique des semaines, comptes et rôles.

- **Le site** (dossier `docs/`) est hébergé sur **GitHub Pages**.
- **Le serveur** (dossier `serveur/`) est le script **Google Apps Script** du Domaine (même projet, même classeur de données qu'avant).
- Monnaie : **septimes**. La semaine est clôturée automatiquement chaque lundi à minuit.

```
docs/            le site (index.html, style.css, app.js, serveur.js, config.js)
serveur/         le serveur Apps Script (Code.js, Donnees.js, appsscript.json)
outils/          aperçu local et scripts de publication
_ancien/         l'ancienne interface hébergée chez Google (pour mémoire, n'est plus envoyée)
```

---

## 1. Essayer sur ton ordinateur (aperçu local)

```bash
npm install
npm run apercu
```

Ouvre <http://localhost:8080>, choisis **Thane**, mot de passe **1234**. Les données de test restent dans `.apercu/`
(supprime ce dossier pour repartir de zéro). Rien ne touche la vraie base.

---

## 2. Mettre en ligne (une seule fois)

### a. Le serveur

```bash
npm install
npm run serveur:publier
```

Cela envoie le code sur le projet Apps Script existant, crée **un nouveau déploiement** et écrit son adresse dans `docs/config.js`.
L'ancien lien de l'appli continue de fonctionner tant que tu ne le supprimes pas : les deux utilisent les mêmes données.

### b. Le dépôt GitHub et le site

```bash
git init -b main
git add -A
git commit -m "Première version"
gh repo create domaine-lumidor --public --source . --push
gh api -X POST repos/Bossim-Rack/domaine-lumidor/pages -f "source[branch]=main" -f "source[path]=/docs"
```

(ou VS Code → **Publier sur GitHub**, puis sur GitHub : **Settings → Pages → Branch : `main`, dossier `/docs`**.)

L'adresse du site sera : **https://bossim-rack.github.io/domaine-lumidor/**
La carte publique : **https://bossim-rack.github.io/domaine-lumidor/?page=carte**

---

## 3. Au quotidien

| Je modifie… | Commande |
|---|---|
| le site (`docs/`) | `npm run site:publier -- "ce qui a changé"` (en ligne en 1 à 2 minutes) |
| le serveur (`serveur/`) | `npm run serveur:publier` puis `npm run site:publier` |

Le serveur garde la même adresse d'une publication à l'autre.

## Fonctions à lancer depuis l'éditeur Apps Script

Elles ne peuvent plus être appelées depuis le site (seules les fonctions de l'appli le sont) :
`installer`, `reinitialiserMotDePasseThane`, `reinitialiserSakere`, `autoriserDiscord`, `clotureAutomatique`.
