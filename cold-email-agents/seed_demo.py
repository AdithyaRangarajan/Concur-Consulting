"""Fills a SEPARATE demo database with fake data so you can preview the dashboard.
Never touches data/outreach.db. Run via: py run.py demo"""
import os, random
from datetime import datetime, timezone, timedelta
import db
from agents import inbox

NAMES = ["Ava", "Liam", "Noah", "Mia", "Ethan", "Zoe", "Lucas", "Isla", "Owen", "Nora", "Kai", "Ivy", "Leo", "Ruby", "Finn"]
CORPS = ["Northwind", "Acme Labs", "Brightpath", "Cobalt", "Dunmore", "Evergreen", "Fathom", "Granite", "Helix", "Ironleaf"]
REPLIES = {"interested": ["Sounds good, let's talk this week.", "Interested, can you send more details?", "Yes, happy to book a call."],
           "not_interested": ["Not interested, thanks.", "No thanks, not a fit for us."],
           "unsubscribe": ["Please unsubscribe me."], "ooo": ["Out of office until Monday."],
           "needs_review": ["Who else at your company has done this?", "What does pricing look like?"]}

def run(cfg, templates):
    path = os.path.join(db.ROOT, "data", "demo.db")
    if os.path.exists(path): os.remove(path)
    con = db.connect(path); random.seed(7); now = datetime.now(timezone.utc)
    for i in range(160):
        email = f"{random.choice(NAMES).lower()}{i}@{random.choice(CORPS).lower()}{i}.com"
        camp = random.choice(["default", "default", "agencies"])
        con.execute("INSERT INTO leads(email,first_name,company,role,campaign,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                    (email, random.choice(NAMES), random.choice(CORPS), "Founder", camp, db.now(), db.now()))
    for lead in con.execute("SELECT * FROM leads").fetchall():
        if lead["id"] > 140: continue                      # last 20 stay un-contacted
        start = now - timedelta(days=random.randint(1, 28), hours=random.randint(0, 20))
        last_step, replied_at = 0, None
        reply_prob = random.random()
        for step in range(1, 5):
            t = start + timedelta(days=[0, 3, 7, 14][step - 1])
            if t > now: break
            con.execute("INSERT INTO messages(lead_id,step,subject,body,status,created_at,sent_at) VALUES(?,?,?,?,?,?,?)",
                        (lead["id"], step, "demo", "demo", "sent", t.isoformat(), t.isoformat()))
            last_step = step
            if random.random() < [0.07, 0.04, 0.03, 0.02][step - 1] and not replied_at:
                replied_at = t + timedelta(hours=random.randint(2, 60)); break
        db.set_status(con, lead["id"], "contacted")
        r = random.random()
        if replied_at and replied_at <= now:
            cat = random.choices(["interested", "not_interested", "needs_review", "unsubscribe", "ooo"], [34, 28, 18, 8, 12])[0]
            sender = lead["email"]
            inbox.process(con, {"sender_name": "Demo", "calendar_link": "https://cal.com/demo"}, sender, "Re: demo",
                          random.choice(REPLIES[cat]), replied_at.isoformat(timespec="seconds"))
        elif r < 0.04:
            inbox.process(con, {"sender_name": "Demo", "calendar_link": ""}, "MAILER-DAEMON@x.com", "Undeliverable",
                          f"Address not found: {lead['email']}", (start + timedelta(minutes=5)).isoformat(timespec="seconds"))
    for row in con.execute("SELECT id FROM leads WHERE status='interested' ORDER BY id LIMIT 4").fetchall():
        db.set_status(con, row["id"], "meeting")
    con.commit()
    return con
