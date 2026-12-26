import json
import os
import secrets
import sqlite3
import subprocess
from contextlib import closing
from pathlib import Path
from urllib.parse import urlencode

import requests
from flask import Flask, abort, redirect, request, send_from_directory, session

ROOT = Path(__file__).resolve().parent
app = Flask(__name__, static_folder=None)
CLIENT = os.getenv("YANDEX_CLIENT_ID")
SECRET = os.getenv("YANDEX_CLIENT_SECRET")
CALLBACK = os.getenv("YANDEX_REDIRECT_URI", "")
app.config.update(
    SECRET_KEY=os.getenv("FLASK_SECRET_KEY") or secrets.token_hex(32),
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=CALLBACK.startswith("https://"),
    MAX_CONTENT_LENGTH=1024 * 1024,
    DATABASE=ROOT / "instance" / "void-rush.sqlite",
)


def database():
    path = Path(app.config["DATABASE"])
    path.parent.mkdir(exist_ok=True)
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.executescript("""
        CREATE TABLE IF NOT EXISTS players(
            id TEXT PRIMARY KEY, name TEXT, best INTEGER DEFAULT 0,
            wave INTEGER DEFAULT 0, kills INTEGER DEFAULT 0, games INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS runs(
            id TEXT PRIMARY KEY, player TEXT, seed INTEGER, portrait INTEGER,
            created INTEGER DEFAULT (unixepoch()));
    """)
    return db


@app.get("/")
@app.get("/index.html")
def home():
    return send_from_directory(ROOT, "index.html")


@app.get("/assets/<path:name>")
def assets(name):
    return send_from_directory(ROOT / "assets", name)


@app.get("/magic/")
@app.get("/magic/<path:name>")
def game(name="index.html"):
    return send_from_directory(ROOT / "magic", name)


@app.get("/login")
def login():
    if not (CLIENT and SECRET and CALLBACK):
        abort(503)
    session["state"] = secrets.token_urlsafe()
    return redirect("https://oauth.yandex.ru/authorize?" + urlencode({
        "client_id": CLIENT, "response_type": "code",
        "redirect_uri": CALLBACK, "state": session["state"]}))


@app.get("/callback")
def callback():
    state = session.pop("state", None)
    if not state or state != request.args.get("state") or not request.args.get("code"):
        abort(400)
    try:
        token = requests.post("https://oauth.yandex.ru/token", data={
            "grant_type": "authorization_code", "code": request.args["code"],
            "client_id": CLIENT, "client_secret": SECRET}, timeout=8)
        token.raise_for_status()
        info = requests.get("https://login.yandex.ru/info?format=json",
                            headers={"Authorization": "OAuth " + token.json()["access_token"]},
                            timeout=8)
        info.raise_for_status()
        user = info.json()
        uid = str(user["id"])
    except (requests.RequestException, ValueError, KeyError):
        abort(502)
    name = (user.get("display_name") or user.get("login") or "Пилот")[:40]
    with closing(database()) as db, db:
        db.execute("""INSERT INTO players(id,name) VALUES (?,?)
                      ON CONFLICT(id) DO UPDATE SET name=excluded.name""", (uid, name))
    session.clear()
    session.update(uid=uid, name=name)
    return redirect("/magic/")


def stats(db):
    return dict(db.execute("SELECT best,wave,kills,games FROM players WHERE id=?",
                           (session["uid"],)).fetchone())


@app.get("/api/me")
def me():
    data = {"login": bool(CLIENT and SECRET and CALLBACK),
            "csrf": session.setdefault("csrf", secrets.token_urlsafe())}
    if "uid" in session:
        with closing(database()) as db, db:
            # A signed session can outlive the SQLite file on a temporary disk.
            db.execute("INSERT OR IGNORE INTO players(id,name) VALUES (?,?)",
                       (session["uid"], session["name"]))
            data.update(user=session["name"], stats=stats(db))
    return data


@app.before_request
def check_post():
    if request.method == "POST":
        if not session.get("uid") or not session.get("csrf") or (
                request.headers.get("X-CSRF") != session["csrf"]):
            abort(403)


@app.post("/api/logout")
def logout():
    session.clear()
    return {}


@app.get("/api/ranking")
def ranking():
    with closing(database()) as db:
        rows = [dict(row) for row in db.execute(
            "SELECT name,best,wave FROM players WHERE games>0 ORDER BY best DESC,wave DESC,id LIMIT 20")]
    return rows, {"Access-Control-Allow-Origin": "https://denispotapov0.github.io"}


@app.post("/api/start")
def start():
    data = request.get_json()
    if not isinstance(data, dict) or type(data.get("portrait", False)) is not bool:
        abort(400)
    run = secrets.token_urlsafe()
    seed = secrets.randbits(32)
    with closing(database()) as db, db:
        db.execute("DELETE FROM runs WHERE created<unixepoch()-86400")
        db.execute("INSERT INTO runs(id, player, seed, portrait) VALUES (?,?,?,?)",
                   (run, session["uid"], seed, data.get("portrait", False)))
    return {"id": run, "seed": seed}


@app.post("/api/finish")
def finish():
    data = request.get_json()
    if not isinstance(data, dict) or not isinstance(data.get("id"), str):
        abort(400)
    inputs = data.get("inputs")
    if not isinstance(inputs, list):
        abort(400)
    total = 0
    for pair in inputs:
        if (not isinstance(pair, list) or len(pair) != 2 or
                any(type(x) is not int for x in pair) or
                not 0 <= pair[0] < (1 << 30) or pair[1] < 1):
            abort(400)
        # A stick direction requires a nonzero thrust level.
        if (1 << 16) <= pair[0] < (1 << 26):
            abort(400)
        total += pair[1]
    if total > 2_000_000:
        abort(413)
    key = (data["id"], session["uid"])
    with closing(database()) as db, db:
        row = db.execute("SELECT seed,portrait FROM runs WHERE id=? AND player=?", key).fetchone()
        if not row:
            abort(409)
        replay = {"seed": row["seed"], "portrait": bool(row["portrait"]), "inputs": inputs}
        try:
            result = subprocess.run(
                ["node", str(ROOT / "replay.mjs")], text=True, capture_output=True,
                input=json.dumps(replay), timeout=10, check=True)
        except (OSError, subprocess.SubprocessError):
            app.logger.exception("Score verification failed")
            abort(503)
        record = json.loads(result.stdout)
        if not record["over"]:
            abort(400)
        if not db.execute("DELETE FROM runs WHERE id=? AND player=?", key).rowcount:
            abort(409)
        db.execute("""UPDATE players SET best=max(best,?), wave=max(wave,?),
                      kills=kills+?, games=games+1 WHERE id=?""",
                   (record["score"], record["wave"], record["kills"], session["uid"]))
        return stats(db)
