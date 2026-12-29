"""Robot qui envoie les nouveaux posts d'une collection Instagram à Goazen.

Il ne fait que lire la collection. Au premier signe de refus d'Instagram, il
s'arrête et ne se reconnecte jamais seul : insister est ce qui fait bloquer un
compte. Voir README.md.
"""

import json
import logging
import os
import random
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests
from instagrapi import Client
from instagrapi.exceptions import (
    ClientConnectionError,
    ClientError,
    ClientIncompleteReadError,
    ClientJSONDecodeError,
    ClientRequestTimeout,
)

DATA_DIR = Path(os.environ.get("DATA_DIR", "/data"))
SESSION_FILE = DATA_DIR / "session.json"
COLLECTION_FILE = DATA_DIR / "collection.json"
SEEN_FILE = DATA_DIR / "seen.json"
BLOCKED_FILE = DATA_DIR / "blocked.txt"

POSTS_READ = 30  # derniers posts de la collection lus à chaque passage
POSTS_SENT = 10  # posts envoyés au plus à chaque passage
MAX_AGE = timedelta(days=120)  # un post plus ancien n'annonce plus rien d'utile
INTERVAL_HOURS = (6, 9)  # attente tirée au hasard, soit environ 3 passages par jour

MAX_FAILURES = 3  # pannes passagères de suite avant de s'arrêter

TRANSIENT = (
    ClientConnectionError,
    ClientIncompleteReadError,
    ClientJSONDecodeError,
    ClientRequestTimeout,
    requests.RequestException,
)

log = logging.getLogger("robot")


def read_json(path, default):
    return json.loads(path.read_text()) if path.exists() else default


def write_json(path, value):
    """Écrit d'abord à côté : un disque plein ne doit pas vider le fichier."""
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value))
    tmp.replace(path)


def reraise(_client, error):
    """Remplace la gestion d'instagrapi, qui tenterait de résoudre les vérifications seule."""
    raise error


def is_transient(error):
    # instagrapi lève ClientError tel quel pour les erreurs 5xx ; ses refus sont des sous-classes.
    return isinstance(error, TRANSIENT) or type(error) is ClientError


def make_client():
    client = Client()
    client.delay_range = [2, 6]
    return client


def to_payload(media):
    """Traduit un post instagrapi vers le format attendu par Goazen."""
    urls = [r.thumbnail_url for r in media.resources] or [media.thumbnail_url]
    taken_at = media.taken_at
    if taken_at.tzinfo is None:
        taken_at = taken_at.replace(tzinfo=timezone.utc)
    return {
        "id": str(media.pk),
        "url": f"https://www.instagram.com/p/{media.code}/",
        "author": media.user.username or "",
        "caption": media.caption_text or "",
        "takenAt": taken_at.isoformat(),
        "images": [str(u) for u in urls if u][:20],
    }


def send(payload):
    """Envoie un post. Renvoie True quand Goazen n'a plus besoin de le recevoir."""
    try:
        res = requests.post(
            f"{os.environ['GOAZEN_URL'].rstrip('/')}/api/import/instagram",
            json=payload,
            headers={"Authorization": f"Bearer {os.environ['GOAZEN_SECRET']}"},
            timeout=310,
        )
        body = res.json()
    except (requests.RequestException, ValueError) as error:
        log.warning("Goazen injoignable pour %s : %s", payload["url"], error)
        return False
    log.info("%s -> %s %s", payload["url"], res.status_code, body)
    return bool(body.get("final"))


def run_once(client):
    collection = read_json(COLLECTION_FILE, None)
    seen = read_json(SEEN_FILE, [])
    medias = client.collection_medias(str(collection["id"]), amount=POSTS_READ)
    oldest = datetime.now(timezone.utc) - MAX_AGE
    sent = 0
    for media in medias:
        payload = to_payload(media)
        if payload["id"] in seen or datetime.fromisoformat(payload["takenAt"]) < oldest:
            continue
        if sent == POSTS_SENT:
            log.info("Limite de %s posts atteinte, la suite au prochain passage", POSTS_SENT)
            break
        sent += 1
        if send(payload):
            seen.append(payload["id"])
            write_json(SEEN_FILE, seen)
    log.info("Passage terminé : %s posts lus, %s envoyés", len(medias), sent)


def idle():
    """Reste en vie sans rien faire, pour que le terminal Coolify serve à login.py."""
    while True:
        time.sleep(3600)


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    missing = [name for name in ("GOAZEN_URL", "GOAZEN_SECRET") if not os.environ.get(name)]
    if missing:
        sys.exit(f"Variables manquantes : {', '.join(missing)}")

    if not SESSION_FILE.exists() or not COLLECTION_FILE.exists():
        log.warning("Pas encore connecté : lancer `python login.py`, puis redémarrer.")
        idle()
    if BLOCKED_FILE.exists():
        log.error("Arrêté par Instagram : %s", BLOCKED_FILE.read_text())
        log.error("Ouvrir Instagram, régler l'alerte, relancer `python login.py`, puis redémarrer.")
        idle()

    client = make_client()
    client.handle_exception = reraise
    client.load_settings(SESSION_FILE)
    failures = 0
    while True:
        try:
            run_once(client)
            failures = 0
        except Exception as error:
            failures += 1
            if is_transient(error) and failures < MAX_FAILURES:
                log.warning("Instagram injoignable, nouvel essai au prochain passage : %s", error)
                time.sleep(random.uniform(*INTERVAL_HOURS) * 3600)
                continue
            BLOCKED_FILE.write_text(f"{type(error).__name__}: {error}")
            log.exception("Instagram a refusé la lecture, le robot s'arrête")
            idle()
        time.sleep(random.uniform(*INTERVAL_HOURS) * 3600)


if __name__ == "__main__":
    main()
