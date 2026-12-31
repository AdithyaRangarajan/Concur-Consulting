"""Orchestrator. Usage (from this folder):
  py run.py demo                      preview dashboard with FAKE data (separate demo.db)
  py run.py import leads.csv          Agent 1: import + validate leads
  py run.py draft                     Agent 2: draft first-touch emails
  py run.py followup                  Agent 4: draft due follow-ups
  py run.py send [--live]             Agent 3: send drafts (dry-run unless --live)
  py run.py inbox                     Agent 5: read & classify replies (needs IMAP env vars)
  py run.py mark you@x.com meeting    set status by hand (meeting|not_interested|interested|replied|unsubscribed)
  py run.py redraft                   throw away unsent drafts and write them again
  py run.py report                    Agent 6: refresh dashboard data
  py run.py daily [--live]            inbox(if configured) -> draft -> followup -> send -> report"""
import os, sys
import db
from agents import prospector, writer, sender, followup, inbox, reporter

def main(argv):
    if not argv: print(__doc__); return
    cmd, rest = argv[0], argv[1:]
    cfg, tpl = db.load_config(), db.load_templates()
    live = "--live" in rest
    if cmd == "demo":
        import seed_demo
        con = seed_demo.run(cfg, tpl); reporter.run(con, cfg, demo=True)
        print("Open dashboard/index.html in your browser (shows DEMO data)."); return
    con = db.connect()
    if cmd == "import" and not rest: print("usage: py run.py import leads.csv [--check-domain]")
    elif cmd == "import": prospector.run(con, rest[0], check_domain="--check-domain" in rest)
    elif cmd == "draft": writer.run(con, cfg, tpl)
    elif cmd == "followup": followup.run(con, cfg, tpl)
    elif cmd == "send": sender.run(con, cfg, live)
    elif cmd == "inbox": inbox.run(con, cfg)
    elif cmd == "report": reporter.run(con, cfg)
    elif cmd == "redraft":
        con.execute("DELETE FROM messages WHERE status='draft'"); con.commit()
        writer.run(con, cfg, tpl); followup.run(con, cfg, tpl)
    elif cmd == "mark":
        statuses = ("meeting", "not_interested", "interested", "replied", "unsubscribed")
        if len(rest) != 2 or rest[1] not in statuses: print("usage: py run.py mark EMAIL " + "|".join(statuses)); return
        lead = con.execute("SELECT id FROM leads WHERE email=?", (rest[0].lower(),)).fetchone()
        if not lead: print("no such lead"); return
        db.set_status(con, lead["id"], rest[1])
        if rest[1] == "unsubscribed": db.suppress(con, rest[0], "unsubscribe")
        con.commit(); reporter.run(con, cfg); print("updated")
    elif cmd == "daily":
        # Replies first, so nobody who has answered gets a follow-up.
        if os.environ.get("IMAP_HOST"): inbox.run(con, cfg)
        writer.run(con, cfg, tpl); followup.run(con, cfg, tpl); sender.run(con, cfg, live)
        reporter.run(con, cfg)
    else: print(__doc__)

if __name__ == "__main__":
    main(sys.argv[1:])
