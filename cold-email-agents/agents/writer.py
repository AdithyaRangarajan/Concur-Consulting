"""Agent 2 - Writer: drafts step-1 emails for new leads. Optional free local LLM (Ollama)
writes a one-line personalized opener; falls back to a plain template if unavailable."""
import json, urllib.request
import db

def llm_opener(cfg, lead):
    if not cfg.get("use_local_llm"): return ""
    prompt = (f"Write ONE short, genuine, non-flattering opening sentence for a cold email to "
              f"{lead['first_name']}, {lead['role'] or 'a decision maker'} at {lead['company']} "
              f"({lead['website'] or 'no website'}). No emojis, no hype, under 20 words. Output the sentence only.")
    try:
        req = urllib.request.Request(cfg["ollama_url"], method="POST",
              data=json.dumps({"model": cfg["ollama_model"], "prompt": prompt, "stream": False}).encode(),
              headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=60) as r:
            text = json.loads(r.read())["response"].strip().strip('"')
        return text + "\n\n" if text else ""
    except Exception as e:
        print(f"  (local LLM unavailable, using plain template: {e})"); return ""

def render(cfg, templates, lead, step, opener=""):
    seq = templates.get(lead["campaign"]) or templates["default"]
    tpl = seq[min(step, len(seq)) - 1]
    vals = dict(first_name=lead["first_name"], company=lead["company"],
                role_plural=(lead["role"] + "s") if lead["role"] else "teams",
                opener=opener, sender_name=cfg["sender_name"], sender_title=cfg["sender_title"],
                calendar_link=cfg["calendar_link"])
    return tpl["subject"].format(**vals), tpl["body"].format(**vals)

def run(con, cfg, templates):
    leads = con.execute("""SELECT * FROM leads WHERE status='new'
                           AND id NOT IN (SELECT lead_id FROM messages WHERE step=1)""").fetchall()
    for lead in leads:
        subject, body = render(cfg, templates, lead, 1, llm_opener(cfg, lead))
        con.execute("INSERT INTO messages(lead_id,step,subject,body,created_at) VALUES(?,?,?,?,?)",
                    (lead["id"], 1, subject, body, db.now()))
    con.commit()
    print(f"[writer] drafted {len(leads)} first-touch emails")
