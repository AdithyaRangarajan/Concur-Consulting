"""Agent 3 - Sender: sends drafted emails via SMTP (free Gmail/Outlook/own domain).
Dry-run by default. Enforces daily cap, random delay, suppression list, unsubscribe footer.
Env vars for --live: SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS."""
import os, random, re, smtplib, time
from email.message import EmailMessage
from email.utils import make_msgid, formatdate
import db

def footer(cfg):
    return (f"\n\n--\n{cfg['physical_address']}\n"
            f"Not relevant? Reply \"unsubscribe\" and I'll never email you again.")

PLACEHOLDER = re.compile(r"\[[^\]]*[A-Za-z]{3}[^\]]*\]|yourdomain\.com|Your Name|Your Company|Your Street|cal\.com/your-link")

def placeholders(cfg, drafts):
    """Sample text that must never reach a real person."""
    values = [str(cfg.get(k, "")) for k in ("sender_name", "sender_title", "from_email", "physical_address")]
    for m in drafts:
        values += [m["subject"], m["body"]]
    return sorted({found for v in values for found in PLACEHOLDER.findall(v)})

def run(con, cfg, live=False):
    sent_today = con.execute("SELECT COUNT(*) FROM messages WHERE status='sent' AND sent_at>=?",
                             (db.now()[:10],)).fetchone()[0]
    room = cfg["daily_send_cap"] - sent_today
    if room <= 0:
        print(f"[sender] daily cap {cfg['daily_send_cap']} reached"); return
    drafts = con.execute("""SELECT m.*, l.email, l.status AS lstatus FROM messages m JOIN leads l ON l.id=m.lead_id
                            WHERE m.status='draft' ORDER BY m.step, m.id LIMIT ?""", (room,)).fetchall()
    found = placeholders(cfg, drafts)
    if found:
        print("[sender] placeholders still to fill in: " + "; ".join(found))
        if live and drafts:
            print("[sender] nothing sent. Edit config.json and templates.json, then delete the old drafts with: py run.py redraft"); return
    smtp = None
    if live and drafts:
        smtp = smtplib.SMTP(os.environ["SMTP_HOST"], int(os.environ.get("SMTP_PORT", 587)))
        smtp.starttls(); smtp.login(os.environ["SMTP_USER"], os.environ["SMTP_PASS"])
    n = 0
    for m in drafts:
        if con.execute("SELECT 1 FROM suppression WHERE email=?", (m["email"],)).fetchone() \
           or m["lstatus"] not in ("new", "contacted"):
            con.execute("UPDATE messages SET status='failed' WHERE id=?", (m["id"],)); continue
        if not live:
            print(f"  [dry-run] would send step {m['step']} to {m['email']}: {m['subject']}"); continue
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = cfg["from_email"], m["email"], m["subject"]
        msg["Date"] = formatdate(localtime=True); mid = make_msgid(); msg["Message-ID"] = mid
        msg["List-Unsubscribe"] = f"<mailto:{cfg['from_email']}?subject=unsubscribe>"
        first = con.execute("SELECT message_id FROM messages WHERE lead_id=? AND step=1 AND message_id IS NOT NULL",
                            (m["lead_id"],)).fetchone()
        if first: msg["In-Reply-To"] = msg["References"] = first[0]
        msg.set_content(m["body"] + footer(cfg))
        try:
            smtp.send_message(msg)
            con.execute("UPDATE messages SET status='sent', sent_at=?, message_id=? WHERE id=?", (db.now(), mid, m["id"]))
            db.set_status(con, m["lead_id"], "contacted"); n += 1
        except smtplib.SMTPRecipientsRefused as e:  # the address itself is bad
            print(f"  refused {m['email']}: {e}")
            con.execute("UPDATE messages SET status='failed' WHERE id=?", (m["id"],))
            db.set_status(con, m["lead_id"], "bounced"); db.suppress(con, m["email"], "bounce")
        except Exception as e:
            print(f"  failed {m['email']}, will try again next run: {e}")
        con.commit()
        time.sleep(random.uniform(*cfg["send_delay_seconds"]))
    if smtp: smtp.quit()
    con.commit()
    print(f"[sender] {'sent' if live else 'dry-run checked'} {n if live else len(drafts)} (cap left today: {room - n})")
