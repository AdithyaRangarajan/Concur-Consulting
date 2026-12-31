"""Agent 6 - Reporter: computes KPIs from the database and writes dashboard/data.js.
Open rate is deliberately NOT tracked: tracking pixels are unreliable (Apple MPP) and hurt deliverability."""
import json, os
from datetime import datetime, timezone, timedelta
import db

def pct(a, b): return round(100 * a / b, 1) if b else 0.0

def run(con, cfg, demo=False):
    q = lambda sql, *a: con.execute(sql, a).fetchall()
    one = lambda sql, *a: con.execute(sql, a).fetchone()[0]
    leads = one("SELECT COUNT(*) FROM leads")
    contacted = one("SELECT COUNT(DISTINCT lead_id) FROM messages WHERE status='sent'")
    sent = one("SELECT COUNT(*) FROM messages WHERE status='sent'")
    st = {r["status"]: r["n"] for r in q("SELECT status, COUNT(*) n FROM leads GROUP BY status")}
    bounced, unsub = st.get("bounced", 0), st.get("unsubscribed", 0)
    delivered = max(contacted - bounced, 0)
    cats = {r["category"]: r["n"] for r in q("SELECT category, COUNT(*) n FROM replies GROUP BY category")}
    human = {"interested", "not_interested", "needs_review"}
    replied = one("SELECT COUNT(DISTINCT lead_id) FROM replies WHERE category IN ('interested','not_interested','needs_review')")
    positive = st.get("interested", 0) + st.get("meeting", 0)
    meetings = st.get("meeting", 0)

    ttr = q("""SELECT (julianday(MIN(r.received_at)) - julianday((SELECT MIN(sent_at) FROM messages
               WHERE lead_id=r.lead_id AND status='sent'))) d FROM replies r
               WHERE r.category IN ('interested','not_interested','needs_review') GROUP BY r.lead_id""")
    ttr = [x["d"] for x in ttr if x["d"] is not None]

    # which sequence step earned the reply (last step sent before the reply)
    steps = []
    for s in range(1, cfg["max_steps"] + 1):
        sent_s = one("SELECT COUNT(*) FROM messages WHERE status='sent' AND step=?", s)
        rep_s = one("""SELECT COUNT(DISTINCT r.lead_id) FROM replies r WHERE r.category IN ('interested','not_interested','needs_review')
                       AND ? = (SELECT MAX(step) FROM messages WHERE lead_id=r.lead_id AND status='sent' AND sent_at<=r.received_at)""", s)
        steps.append({"step": s, "sent": sent_s, "replies": rep_s, "rate": pct(rep_s, sent_s)})

    today = datetime.now(timezone.utc).date()
    daily = []
    for i in range(29, -1, -1):
        d = (today - timedelta(days=i)).isoformat()
        daily.append({"date": d,
                      "sent": one("SELECT COUNT(*) FROM messages WHERE status='sent' AND substr(sent_at,1,10)=?", d),
                      "replies": one("SELECT COUNT(*) FROM replies WHERE category IN ('interested','not_interested','needs_review') AND substr(received_at,1,10)=?", d)})

    campaigns = []
    for r in q("SELECT campaign, COUNT(*) n FROM leads GROUP BY campaign"):
        c = r["campaign"]
        cc = one("SELECT COUNT(DISTINCT m.lead_id) FROM messages m JOIN leads l ON l.id=m.lead_id WHERE m.status='sent' AND l.campaign=?", c)
        rp = one("SELECT COUNT(DISTINCT p.lead_id) FROM replies p JOIN leads l ON l.id=p.lead_id WHERE l.campaign=? AND p.category IN ('interested','not_interested','needs_review')", c)
        pos = one("SELECT COUNT(*) FROM leads WHERE campaign=? AND status IN ('interested','meeting')", c)
        campaigns.append({"campaign": c, "leads": r["n"], "contacted": cc, "reply_rate": pct(rp, cc), "positive": pos})

    def lead_rows(sql, *a): return [dict(x) for x in q(sql, *a)]
    hot = lead_rows("""SELECT l.first_name, l.company, l.email, l.status, l.campaign, r.snippet, r.received_at, r.suggested_reply
                       FROM leads l JOIN replies r ON r.lead_id=l.id AND r.id=(SELECT MAX(id) FROM replies WHERE lead_id=l.id)
                       WHERE l.status IN ('interested','replied','meeting') ORDER BY r.received_at DESC LIMIT 25""")
    drafts = lead_rows("""SELECT l.first_name, l.company, l.email, m.step, m.created_at FROM messages m
                          JOIN leads l ON l.id=m.lead_id WHERE m.status='draft' ORDER BY m.created_at LIMIT 25""")

    data = {"generated_at": db.now(), "demo": demo, "daily_cap": cfg["daily_send_cap"],
            "kpis": {"leads": leads, "contacted": contacted, "emails_sent": sent,
                     "bounce_rate": pct(bounced, contacted), "reply_rate": pct(replied, delivered),
                     "positive_rate": pct(positive, delivered), "meetings": meetings,
                     "meeting_rate": pct(meetings, delivered), "unsubscribe_rate": pct(unsub, delivered),
                     "avg_days_to_reply": round(sum(ttr) / len(ttr), 1) if ttr else 0,
                     "needs_action": st.get("interested", 0) + st.get("replied", 0)},
            "funnel": [{"label": "Leads", "n": leads}, {"label": "Contacted", "n": contacted},
                       {"label": "Delivered", "n": delivered}, {"label": "Replied", "n": replied},
                       {"label": "Interested", "n": positive}, {"label": "Meeting", "n": meetings}],
            "statuses": st, "reply_categories": cats, "steps": steps, "daily": daily,
            "campaigns": campaigns, "hot_leads": hot, "pending_drafts": drafts}
    path = os.path.join(db.ROOT, "dashboard", "data.js")
    with open(path, "w", encoding="utf-8") as f:
        f.write("window.DASHBOARD_DATA = " + json.dumps(data, indent=1) + ";\n")
    print(f"[reporter] wrote {path}")
