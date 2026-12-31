"""Agent 5 - Inbox: reads replies over IMAP, classifies them, updates lead status, suppresses
unsubscribes/bounces, and drafts a suggested reply for interested leads (you review & send; never auto-sent).
Env vars: IMAP_HOST (e.g. imap.gmail.com), SMTP_USER, SMTP_PASS (use an app password)."""
import email, imaplib, os, re
from datetime import date, timedelta
from email.header import decode_header, make_header
from email.utils import parseaddr
import db

BOUNCE = r"mailer-daemon|postmaster|undeliverable|delivery status notification|address not found"
SINCE_DAYS = 14  # how far back each check looks
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()

RULES = [  # order matters: first match wins
    ("unsubscribe", r"unsubscribe|remove me|stop email|do not contact|take me off|opt.?out"),
    ("ooo", r"out of (the )?office|automatic reply|auto.?reply|on vacation|on leave"),
    ("not_interested", r"not interested|no thanks|no thank you|not a fit|not for us|not now|\bpass\b"),
    ("interested", r"interested|sounds good|let'?s (talk|chat|connect)|book|schedule|\bcall\b|demo|send (me )?(more )?(info|details|pricing)|tell me more|\byes\b"),
]
STATUS = {"interested": "interested", "not_interested": "not_interested",
          "unsubscribe": "unsubscribed", "bounce": "bounced", "needs_review": "replied"}

def new_text(body):
    """The reply without the quoted history, which contains our own "unsubscribe" footer."""
    top = re.split(r"\n(?=On [^\n]*(?:\n[^\n]*)?wrote:\s*\n|-{2,} ?Original Message|From: )", "\n" + (body or "").replace("\r\n", "\n"))
    return "\n".join(l for l in top[0 if top[0].strip() else -1].split("\n") if not l.startswith(">")).strip()

def classify(sender, subject, body):
    # Bounce notices are recognised by who sent them and their subject, so a person quoting one is not a bounce.
    if re.search(BOUNCE, f"{sender} {subject}".lower()): return "bounce"
    reply = new_text(body).lower()
    opt_out = f"{subject} {reply}".lower()  # an opt-out or auto-reply can be said in the subject alone
    for cat, pat in RULES:
        if re.search(pat, opt_out if cat in ("unsubscribe", "ooo") else reply): return cat
    return "needs_review"

def suggest(cfg, lead):
    return (f"Hi {lead['first_name']},\n\nGreat to hear from you. Easiest is to grab a time that suits you: "
            f"{cfg['calendar_link']}\n\nIf you'd like context first, tell me what matters most to {lead['company']} "
            f"and I'll tailor it.\n\n{cfg['sender_name']}")

def process(con, cfg, sender, subject, body, received_at=None, message_id=None):
    if message_id and con.execute("SELECT 1 FROM replies WHERE message_id=?", (message_id,)).fetchone(): return None
    lead = con.execute("SELECT * FROM leads WHERE email=?", (parseaddr(sender)[1].lower(),)).fetchone()
    if not lead and classify(sender, subject, body) == "bounce":  # bounce notices come from the daemon
        for address in re.findall(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", body or ""):
            lead = con.execute("SELECT * FROM leads WHERE email=?", (address.lower(),)).fetchone()
            if lead: break
    if not lead: return None
    cat = classify(sender, subject, body)
    con.execute("INSERT INTO replies(lead_id,received_at,snippet,category,suggested_reply,message_id) VALUES(?,?,?,?,?,?)",
                (lead["id"], received_at or db.now(), re.sub(r"\s+", " ", new_text(body))[:240], cat,
                 suggest(cfg, lead) if cat == "interested" else None, message_id))
    # Opt-outs and bounces are final, and a later "thanks" must not undo a booked meeting.
    keep = lead["status"] in ("unsubscribed", "bounced") or (lead["status"] == "meeting" and cat not in ("unsubscribe", "bounce"))
    if cat != "ooo" and not keep: db.set_status(con, lead["id"], STATUS[cat])
    if cat in ("unsubscribe", "bounce"): db.suppress(con, lead["email"], cat)
    con.commit(); return cat

def body_text(msg):
    for part in msg.walk():
        if part.get_content_type() == "text/plain":
            return part.get_payload(decode=True).decode(part.get_content_charset() or "utf-8", "ignore")
    return ""

def header(msg, name):
    return str(make_header(decode_header(msg.get(name, ""))))

def run(con, cfg):
    box = imaplib.IMAP4_SSL(os.environ["IMAP_HOST"])
    box.login(os.environ["SMTP_USER"], os.environ["SMTP_PASS"]); box.select("INBOX")
    since = date.today() - timedelta(days=SINCE_DAYS)
    # Not only unread mail, so a reply you have already opened is still counted.
    _, ids = box.search(None, "SINCE", f"{since.day}-{MONTHS[since.month - 1]}-{since.year}"); counts = {}
    for i in ids[0].split():
        _, data = box.fetch(i, "(BODY.PEEK[])")  # PEEK leaves the message unread
        msg = email.message_from_bytes(data[0][1])
        cat = process(con, cfg, header(msg, "From"), header(msg, "Subject"), body_text(msg),
                      message_id=msg.get("Message-ID"))
        if cat: counts[cat] = counts.get(cat, 0) + 1
    box.logout(); print(f"[inbox] processed replies: {counts or 'none'}")
