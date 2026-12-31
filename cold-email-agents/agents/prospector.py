"""Agent 1 - Prospector: imports leads from CSV, validates, dedupes, honors suppression list.
CSV columns: email, first_name, company, role, website, campaign (last two optional)."""
import csv, re, socket
import db

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
ROLE_INBOXES = {"info", "admin", "support", "sales", "contact", "hello", "noreply", "no-reply"}

def domain_resolves(domain):
    try:
        socket.gethostbyname(domain); return True
    except OSError:
        return False

def run(con, csv_path, check_domain=False):
    added = skipped = 0
    with open(csv_path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            email = (row.get("email") or "").strip().lower()
            reason = None
            if not EMAIL_RE.match(email): reason = "invalid format"
            elif email.split("@")[0] in ROLE_INBOXES: reason = "role inbox"
            elif con.execute("SELECT 1 FROM suppression WHERE email=?", (email,)).fetchone(): reason = "suppressed"
            elif con.execute("SELECT 1 FROM leads WHERE email=?", (email,)).fetchone(): reason = "duplicate"
            elif check_domain and not domain_resolves(email.split("@")[1]): reason = "domain does not resolve"
            if reason:
                skipped += 1; print(f"  skip {email or '(blank)'}: {reason}"); continue
            con.execute("INSERT INTO leads(email,first_name,company,role,website,campaign,created_at,updated_at)"
                        " VALUES(?,?,?,?,?,?,?,?)",
                        (email, (row.get("first_name") or "").strip() or "there",
                         (row.get("company") or "").strip() or "your company",
                         (row.get("role") or "").strip(), (row.get("website") or "").strip(),
                         (row.get("campaign") or "default").strip(), db.now(), db.now()))
            added += 1
    con.commit()
    print(f"[prospector] added {added}, skipped {skipped}")
