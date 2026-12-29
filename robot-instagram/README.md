# Robot Instagram

Lit une collection de posts enregistrés sur Instagram, environ trois fois par
jour, et envoie les nouveaux posts à Goazen. Goazen lit la légende et les images
avec Claude, puis crée un **brouillon** par event. Rien n'est publié tout seul.

Instagram n'offre pas d'accès officiel aux collections : le robot utilise ta
session, comme l'application. **Instagram peut demander une vérification, limiter
ou bloquer le compte.** Au premier refus, le robot s'arrête et ne se reconnecte
jamais seul.

## Installation

1. **Vercel** (projet Goazen), ajouter puis redéployer :
   - `ANTHROPIC_API_KEY` : une clé API Claude (platform.claude.com), facturée à l'usage.
     Le modèle utilisé (Claude Opus 5.6) conserve les requêtes 30 jours ;
   - `INSTAGRAM_IMPORT_SECRET` : une longue valeur au hasard (`openssl rand -hex 32`).
2. **Coolify**, nouvelle application depuis ce dépôt :
   - Build pack « Dockerfile », dossier de base `/robot-instagram`, aucun port ni domaine ;
   - stockage persistant monté sur `/data` ;
   - `GOAZEN_URL` = `https://goazen.info` ;
   - `GOAZEN_SECRET` = la même valeur que `INSTAGRAM_IMPORT_SECRET`.
3. Dans le **terminal Coolify** du conteneur : `python login.py`. Il demande
   l'identifiant, le mot de passe (jamais enregistré), le code de double
   authentification, puis la collection à suivre.
4. Redémarrer l'application. Le premier passage part tout de suite.

`/data/session.json` donne accès au compte Instagram : ne pas le copier ailleurs.

## Au quotidien

- Admin Goazen → **Imports Instagram** : un post par ligne, avec les events créés
  ou la raison de l'absence d'event. Supprimer la ligne ne suffit pas à relancer
  un post : retirer aussi son `post_id` de `/data/seen.json`.
- Chaque passage lit les 30 derniers posts de la collection et en envoie 10 au
  plus. Les posts de plus de 120 jours sont ignorés.
- Conteneur « unhealthy » : pas connecté, ou arrêté par Instagram. La raison est
  dans les logs. Ouvrir Instagram, régler l'alerte, relancer `python login.py`,
  puis redémarrer.

## Tests

```bash
pip install -r requirements.txt pytest && pytest
```
