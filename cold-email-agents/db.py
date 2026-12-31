"""Shared SQLite layer + config loader. Stdlib only."""
import json, os, sqlite3
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(ROOT, "data", "outreach.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS leads(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, first_name TEXT, company TEXT,
  role TEXT, website TEXT, campaign TEXT DEFAULT 'default',
  status TEXT DEFAULT 'new',  -- new|contacted|replied|interested|meeting|not_interested|unsubscribed|bounced
  notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY, lead_id INTEGER, step INTEGER, subject TEXT, body TEXT,
  status TEXT DEFAULT 'draft',  -- draft|sent|failed
  message_id TEXT, created_at TEXT, sent_at TEXT);
CREATE TABLE IF NOT EXISTS replies(
  id INTEGER PRIMARY KEY, lead_id INTEGER, received_at TEXT, snippet TEXT,
  category TEXT,  -- interested|not_interested|unsubscribe|ooo|bounce|needs_review
  suggested_reply TEXT, handled INTEGER DEFAULT 0, message_id TEXT);
CREATE TABLE IF NOT EXISTS suppression(email TEXT PRIMARY KEY, reason TEXT, added_at TEXT);
"""

def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

def load_config():
    with open(os.path.join(ROOT, "config.json"), encoding="utf-8") as f:
        return json.load(f)

def load_templates():
    with open(os.path.join(ROOT, "templates.json"), encoding="utf-8") as f:
        return json.load(f)

def connect(path=None):
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    con = sqlite3.connect(path or DB_PATH)
    con.row_factory = sqlite3.Row
    con.executescript(SCHEMA)
    if "message_id" not in [c["name"] for c in con.execute("PRAGMA table_info(replies)")]:
        con.execute("ALTER TABLE replies ADD COLUMN message_id TEXT")  # databases made before this column
    return con

def set_status(con, lead_id, status):
    con.execute("UPDATE leads SET status=?, updated_at=? WHERE id=?", (status, now(), lead_id))

def suppress(con, email, reason):
    con.execute("INSERT OR IGNORE INTO suppression VALUES(?,?,?)", (email.lower(), reason, now()))
