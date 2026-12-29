"""Connexion à Instagram, à lancer à la main dans le terminal du conteneur.

Le mot de passe sert une fois et n'est jamais écrit. Seule la session est gardée.
"""

import getpass

from instagrapi.exceptions import TwoFactorRequired

from robot import BLOCKED_FILE, COLLECTION_FILE, SESSION_FILE, make_client, read_json, write_json


def main():
    client = make_client()
    if SESSION_FILE.exists():
        # Garde le même « téléphone » d'une connexion à l'autre, sans l'ancienne session.
        old = read_json(SESSION_FILE, {})
        client.set_settings({"uuids": old["uuids"], "device_settings": old["device_settings"]})
    client.set_country("FR")
    client.set_country_code(33)
    client.set_locale("fr_FR")

    username = input("Identifiant Instagram : ").strip()
    password = getpass.getpass("Mot de passe (rien ne s'affiche) : ")
    try:
        client.login(username, password)
    except TwoFactorRequired:
        code = input("Code de double authentification : ").strip()
        client.login(username, password, verification_code=code)

    collections = client.collections()
    if not collections:
        raise SystemExit("Aucune collection trouvée sur ce compte.")
    for number, collection in enumerate(collections, 1):
        print(f"{number}. {collection.name} ({collection.media_count} posts)")
    chosen = collections[int(input("Numéro de la collection à suivre : ")) - 1]

    write_json(SESSION_FILE, client.get_settings())
    SESSION_FILE.chmod(0o600)
    write_json(COLLECTION_FILE, {"id": chosen.id, "name": chosen.name})
    BLOCKED_FILE.unlink(missing_ok=True)
    print(f"C'est bon : le robot suivra « {chosen.name} ». Redémarrer le service dans Coolify.")


if __name__ == "__main__":
    main()
