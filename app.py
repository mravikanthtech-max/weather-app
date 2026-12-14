import sqlite3
import time
from contextlib import closing
from pathlib import Path

from flask import Flask, jsonify, render_template, request

app = Flask(__name__)
DB = Path(__file__).with_name("weather.db")


def query(sql, args=()):
    with closing(sqlite3.connect(DB)) as con, con:
        return con.execute(sql, args).fetchall()


query("""CREATE TABLE IF NOT EXISTS history (
    name TEXT PRIMARY KEY, lat REAL, lon REAL, searched REAL)""")


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/sw.js")
def service_worker():
    return app.send_static_file("sw.js")


@app.route("/api/history", methods=["GET", "POST"])
def history():
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        try:
            row = (str(data["name"])[:80], float(data["lat"]),
                   float(data["lon"]), time.time())
        except (KeyError, TypeError, ValueError):
            return jsonify(error="name, lat and lon are required"), 400
        query("INSERT OR REPLACE INTO history VALUES (?, ?, ?, ?)", row)
    rows = query(
        "SELECT name, lat, lon FROM history ORDER BY searched DESC LIMIT 5")
    return jsonify([{"name": n, "lat": a, "lon": o} for n, a, o in rows])


if __name__ == "__main__":
    app.run(debug=True)
