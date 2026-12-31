"""Agent 4 - Follow-up: drafts the next sequence step for contacted leads who haven't replied.
Stops automatically once a lead replies, bounces, unsubscribes or books a meeting."""
from datetime import datetime, timezone, timedelta
import db
from agents import writer

def run(con, cfg, templates):
    n = 0
    for lead in con.execute("SELECT * FROM leads WHERE status='contacted'").fetchall():
        last = con.execute("SELECT step, sent_at FROM messages WHERE lead_id=? AND status='sent' ORDER BY step DESC LIMIT 1",
                           (lead["id"],)).fetchone()
        if not last or last["step"] >= cfg["max_steps"]: continue
        if con.execute("SELECT 1 FROM messages WHERE lead_id=? AND status='draft'", (lead["id"],)).fetchone(): continue
        gap = cfg["followup_gap_days"][min(last["step"], len(cfg["followup_gap_days"])) - 1]
        if datetime.now(timezone.utc) - datetime.fromisoformat(last["sent_at"]) < timedelta(days=gap): continue
        subject, body = writer.render(cfg, templates, lead, last["step"] + 1)
        con.execute("INSERT INTO messages(lead_id,step,subject,body,created_at) VALUES(?,?,?,?,?)",
                    (lead["id"], last["step"] + 1, subject, body, db.now()))
        n += 1
    con.commit()
    print(f"[followup] drafted {n} follow-ups")
