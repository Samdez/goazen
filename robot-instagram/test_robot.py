import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace as NS

import pytest
from instagrapi.exceptions import ChallengeRequired, ClientConnectionError, ClientError, LoginRequired

import robot


def media(pk, days_old=1, resources=(), thumbnail="https://x.cdninstagram.com/a.jpg"):
    return NS(
        pk=pk,
        code=f"code{pk}",
        taken_at=datetime.now(timezone.utc) - timedelta(days=days_old),
        user=NS(username="salle"),
        caption_text="Concert",
        thumbnail_url=thumbnail,
        resources=[NS(thumbnail_url=u) for u in resources],
    )


@pytest.fixture
def data(tmp_path, monkeypatch):
    for name in ("SESSION_FILE", "COLLECTION_FILE", "SEEN_FILE", "BLOCKED_FILE"):
        monkeypatch.setattr(robot, name, tmp_path / getattr(robot, name).name)
    robot.write_json(robot.COLLECTION_FILE, {"id": "42", "name": "Concerts"})
    monkeypatch.setenv("GOAZEN_URL", "https://goazen.test")
    monkeypatch.setenv("GOAZEN_SECRET", "s")
    return tmp_path


def client(medias):
    return NS(collection_medias=lambda pk, amount: medias)


def test_payload_uses_carousel_images():
    payload = robot.to_payload(media(1, resources=["https://a/1", "https://a/2"]))
    assert payload["images"] == ["https://a/1", "https://a/2"]
    assert payload["url"] == "https://www.instagram.com/p/code1/"


def test_sends_new_posts_once_and_skips_old(data, monkeypatch):
    sent = []
    monkeypatch.setattr(robot, "send", lambda p: sent.append(p["id"]) or p["id"] != "3")
    medias = [media(1), media(2, days_old=400), media(3)]
    robot.run_once(client(medias))
    assert sent == ["1", "3"]
    robot.run_once(client(medias))
    assert sent == ["1", "3", "3"]  # 3 n'était pas définitif : renvoyé
    assert json.loads(robot.SEEN_FILE.read_text()) == ["1"]


def test_limits_posts_per_run(data, monkeypatch):
    sent = []
    monkeypatch.setattr(robot, "send", lambda p: sent.append(p["id"]) or True)
    robot.run_once(client([media(i) for i in range(25)]))
    assert len(sent) == robot.POSTS_SENT


class Stop(BaseException):
    pass


@pytest.mark.parametrize(
    "error,passes",
    [(LoginRequired(), 1), (ChallengeRequired(), 1), (ClientConnectionError(), 3), (ClientError(), 3)],
)
def test_refusal_stops_the_robot(data, monkeypatch, error, passes):
    calls = []

    def fail(_client):
        calls.append(1)
        raise error

    def stop():
        raise Stop

    robot.write_json(robot.SESSION_FILE, {})
    monkeypatch.setattr(robot, "make_client", lambda: NS(load_settings=lambda p: None))
    monkeypatch.setattr(robot, "run_once", fail)
    monkeypatch.setattr(robot, "idle", stop)
    monkeypatch.setattr(robot.time, "sleep", lambda s: None)
    with pytest.raises(Stop):
        robot.main()
    assert len(calls) == passes
    assert robot.BLOCKED_FILE.exists()
