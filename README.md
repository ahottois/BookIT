# BookIt

BookIt est un atelier pour écrire et illustrer son premier album pour enfants, pas à pas.
Il s'installe sur votre propre serveur et ne sert que dans le réseau de la maison.

- Un parcours guidé en 6 étapes : l'idée, le héros, l'histoire, les pages, écrire et dessiner, le livre.
- Un atelier de dessin qui marche au doigt (écran tactile) comme à la souris : crayon, feutre, pinceau, remplissage, formes, gomme, annuler.
- Un PDF A4 paysage prêt à imprimer à la maison.
- Une sauvegarde automatique chaque nuit à 3 h (les 14 dernières sont gardées).

## Installation sur Debian

Il vous faut un accès au serveur en ligne de commande (SSH) avec `sudo`.

### 1. Récupérer BookIt

Le dépôt GitHub est privé : la première fois, GitHub vous demandera votre nom d'utilisateur, puis un
« jeton » à la place du mot de passe. Créez-le sur https://github.com/settings/tokens?type=beta
(accès en lecture seule au dépôt `bookit`), puis :

```bash
sudo apt-get install -y git
cd /opt
sudo git clone https://github.com/VOTRE-COMPTE/bookit.git
cd bookit
```

### 2. Lancer l'installation

```bash
sudo ./installer.sh
```

Le script :

1. installe Docker s'il manque ;
2. vous demande l'adresse IP du serveur dans la maison et un mot de passe ;
3. crée les dossiers `donnees` (les livres) et `sauvegardes` ;
4. construit et démarre BookIt.

À la fin, il affiche le lien à ouvrir, par exemple `http://192.168.1.1:8080`.
Mettez ce lien en favori dans le navigateur de l'ordinateur de votre maman.

### Quelle adresse IP choisir ?

Votre serveur est aussi votre routeur : il a une adresse côté Internet et une côté maison.
Choisissez **celle de la maison** (souvent `192.168.x.x` ou `10.x.x.x`). BookIt n'écoutera que
sur cette adresse : il restera invisible depuis Internet.

> **Bon à savoir.** Docker ajoute ses propres règles de pare-feu pour faire passer BookIt.
> Après l'installation, vérifiez que la connexion Internet de la maison marche toujours normalement.
> En cas de souci : `sudo docker compose down` arrête BookIt sans rien effacer.

## Au quotidien

| Je veux… | Commande (dans `/opt/bookit`) |
| --- | --- |
| Voir si BookIt tourne | `sudo docker compose ps` |
| Arrêter BookIt | `sudo docker compose down` |
| Redémarrer BookIt | `sudo docker compose up -d` |
| Mettre à jour BookIt | `sudo git pull && sudo docker compose up -d --build` |
| Changer le mot de passe | modifier `BOOKIT_PASSWORD` dans `.env`, puis `sudo docker compose up -d` |
| Voir les messages | `sudo docker compose logs --tail 50` |

BookIt redémarre tout seul quand le serveur redémarre.

## Sauvegardes

- Chaque nuit à 3 h, une copie complète (livres et dessins) est faite dans `sauvegardes/`.
- Les 14 dernières copies sont gardées.
- Pour encore plus de sécurité, copiez de temps en temps le dossier `sauvegardes/` sur une clé USB.

### Restaurer une sauvegarde

```bash
cd /opt/bookit
sudo docker compose down
sudo mv donnees donnees-ancien
sudo cp -r sauvegardes/bookit-AAAA-MM-JJ-HH-MM donnees
sudo cp donnees-ancien/secret.key donnees/
sudo chown -R 1000:1000 donnees
sudo docker compose up -d
```

## Imprimer le livre

Dans BookIt, étape 6, touchez « Télécharger le PDF ». À l'impression, choisissez :
A4, orientation **Paysage**, **Taille réelle** (100 %). Un papier de 120 g ou plus rend les couleurs plus belles.

## Pour les curieux

- Node.js 22, Express, SQLite intégré à Node, PDFKit, police Andika (conçue pour les jeunes lecteurs).
- Les données sont dans `donnees/` : `bookit.db` (textes) et `images/` (deux calques PNG par dessin).
- Le conteneur tourne sans privilèges, en lecture seule, limité à 512 Mo de mémoire.
