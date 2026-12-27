# BookIt

BookIt est un atelier pour écrire et illustrer son premier album pour enfants, pas à pas.
Il s'installe sur votre propre serveur et ne sert que dans le réseau de la maison.

- Un parcours guidé en 6 étapes : l'idée, le héros, l'histoire, les pages, écrire et dessiner, le livre.
- Un atelier de dessin qui marche au doigt (écran tactile) comme à la souris : crayon, feutre, pinceau, remplissage, formes, gomme, annuler.
- Une bibliothèque de personnages, décors et objets, à poser sur n'importe quelle page.
- Un PDF A4 paysage prêt à imprimer à la maison.
- Une sauvegarde automatique chaque nuit à 3 h (les 14 dernières sont gardées).

## Lire et commenter

BookIt s'ouvre en mode lecture : on y voit les livres, on les lit et on peut laisser un commentaire (« 💬 Commenter »).
Pour écrire ou dessiner, touchez « ✏️ Écrire et modifier » en haut à droite.
Les commentaires sont visibles par toute la maison, sans mot de passe, et suivent le livre quand on l'exporte.

## Installation sur Debian

Il vous faut un accès au serveur en ligne de commande (SSH) avec `sudo`.

### 1. Récupérer BookIt

Le dépôt GitHub est privé : la première fois, GitHub vous demandera votre nom d'utilisateur, puis un
« jeton » à la place du mot de passe. Créez-le sur https://github.com/settings/tokens?type=beta
(accès en lecture seule au dépôt `bookit`), puis :

```bash
sudo apt-get install -y git
cd /opt
sudo git clone https://github.com/ahottois/bookit.git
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

## Embellir les dessins avec l'IA (facultatif)

Dans l'atelier de dessin, le bouton « ✨ L'IA m'aide » sait faire trois choses : embellir le dessin, le modifier avec des mots
(« ajoute-lui une écharpe rouge ») ou créer une image à partir d'une description. À l'étape du héros,
le bouton « ✨ Créer mon héros avec l'IA » part directement de la description du héros.
Sur les pages, le dessin du héros (et des personnages choisis) est envoyé à l'IA comme modèle, pour qu'elle les
dessine à l'identique. Cela marche avec Gemini ; l'IA gratuite de la maison ne sait utiliser que leur nom et leur description.
Trois styles bien différents sont proposés, chacun avec un petit exemple (gratuit) : aquarelle douce, crayons de couleur
et papier découpé. « Fidèle à mon trait » apparaît seulement quand il y a un dessin de départ.

Pour créer une image, on peut aussi donner une photo comme modèle : « 📸 Prendre une photo » (caméra, sur l'adresse https) ou
« 🖼️ Choisir une photo ». L'IA en reprend seulement le visage et la corpulence, et fait un vrai dessin : la tenue, la pose et le décor
viennent de la description. S'il y a plusieurs personnes, on touche celle qui sert de modèle et seul le cadre autour d'elle est utilisé.
Avec Gemini, cette partie de la photo est envoyée à Google ; BookIt la réduit, retire ses informations cachées (lieu, date) et ne
l'enregistre pas.

Le dessin d'origine n'est jamais remplacé sans accord, et « Annuler » le ramène.
Deux IA peuvent être branchées, et votre maman choisit à chaque fois laquelle utiliser.

Tout se règle dans BookIt, bouton **⚙️ Réglages** en haut à droite : pas besoin de toucher au serveur.

### Payant : Google Gemini (meilleur résultat)

Compter environ 3 à 7 centimes par essai. Le dessin est envoyé à Google pour être traité.
En offre payante, Google ne s'en sert pas pour entraîner ses modèles.

1. Allez sur https://aistudio.google.com/apikey et connectez-vous avec un compte Google.
2. Cliquez sur « Create API key », puis activez la facturation quand on vous le propose (la génération d'images n'est pas gratuite).
3. Dans BookIt, ⚙️ Réglages, collez la clé et touchez « Vérifier et enregistrer ».
4. Conseil : réglez aussi le nombre maximum d'essais payants par jour, et une alerte de budget dans Google Cloud.

### Gratuit : une IA dans la maison

Il faut un PC avec une carte graphique NVIDIA (8 Go de mémoire vidéo ou plus conseillés).
Sur ce PC, installez Stable Diffusion WebUI Forge et lancez-le avec les options `--api --listen`.
Puis, dans BookIt, ⚙️ Réglages, indiquez son adresse (par exemple `http://192.168.2.50:7860`).

## Dicter l'histoire

Sous les textes à écrire (l'idée, le héros, l'histoire, les pages), le bouton « 🎤 Dicter » permet de parler au lieu de taper.
On raconte, on touche « J'ai fini de parler », et le texte s'ajoute à l'endroit du curseur, avec la ponctuation.
Ce qui est déjà écrit n'est jamais remplacé, et « Retirer ce que j'ai dicté » annule la dernière dictée.

- Le micro ne marche que sur l'adresse en `https` (port 8443).
- La dictée est gratuite et se fait sur le serveur, sans Internet (modèle Parakeet v3 de NVIDIA, licence CC BY 4.0).
  Elle utilise environ 1,2 Go de mémoire pendant qu'on dicte, puis la libère après 10 minutes.
- Avec une clé Gemini, on peut choisir la dictée Gemini : moins d'un centime par minute, mais la voix est envoyée à Google.
- L'enregistrement n'est jamais gardé : seul le texte reste. Une dictée dure 5 minutes au plus.
- Elle prend environ 1,5 Go sur le disque. Pour ne pas l'installer : `BOOKIT_DICTEE=non` dans `.env`.

## Le livre animé

À l'étape 6, « 🎞️ Voir le livre animé » lit le livre comme un petit film : chaque illustration bouge
doucement (zoom et travelling), le texte apparaît mot à mot, les pages se tournent, et le navigateur
peut lire l'histoire à voix haute. Des effets (étoiles, pluie, neige, feuilles, bulles, cœurs…) sont
choisis selon le texte, ou à la main pour chaque page dans l'atelier des pages.
« 🎬 Enregistrer en vidéo » en fait un fichier vidéo à garder ou à partager (sans la voix).
Tout se fait sur le PC : c'est gratuit.

## Âge des lecteurs

À l'étape 1, on choisit une tranche d'âge, de « 2 à 4 ans » jusqu'à « 18 à 99 ans ». Elle règle la longueur de
texte conseillée par page, la vérification du livre et les consignes données à l'IA (enfants, adolescents ou adultes).
La liste se trouve dans `public/ages.js`.

## Vérifier mon livre

Le bouton « 🔍 Vérifier mon livre » (en haut des étapes) liste gratuitement ce qu'il reste à faire :
pages sans texte ou sans dessin, textes trop longs pour l'âge ou trop petits à l'impression, titre, couverture…
Avec une clé Gemini, « Faire relire le texte par l'IA » corrige les fautes et donne quelques conseils.
Seul le texte est envoyé, en un seul appel (moins d'un centime) ; si le texte n'a pas changé, le résultat
précédent est réutilisé gratuitement.

## Imprimer le livre

Dans BookIt, étape 6, touchez « Télécharger le PDF ». À l'impression, choisissez :
A4, orientation **Paysage**, **Taille réelle** (100 %). Un papier de 120 g ou plus rend les couleurs plus belles.

## Pour les curieux

- Node.js 22, Express, SQLite intégré à Node, PDFKit, police Andika (conçue pour les jeunes lecteurs).
- Les données sont dans `donnees/` : `bookit.db` (textes) et `images/` (deux calques PNG par dessin).
- Le conteneur tourne sans privilèges, en lecture seule, limité à 512 Mo de mémoire.
