"""Offline checks: temporary database, fake SMTP and IMAP. Run: py -m unittest discover tests"""
import contextlib, io, os, sys, tempfile, unittest
from email.message import EmailMessage
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import db, run, seed_demo
from agents import followup, inbox, prospector, reporter, sender, writer

CFG = dict(sender_name="Adi", sender_title="Founder", from_email="me@co.test", physical_address="1 Road, Town",
           calendar_link="https://cal.test/me", daily_send_cap=30, send_delay_seconds=[0, 0],
           followup_gap_days=[3, 4, 7], max_steps=4, use_local_llm=False)
TPL = {"default": [{"subject": "Hello {first_name}", "body": "Hi {first_name} at {company}. {opener}"}]}
FOOTER = 'Not relevant? Reply "unsubscribe" and I will never email you again.'


class FakeSMTP:
    sent, error = [], None
    def __init__(self, *a): pass
    def starttls(self): pass
    def login(self, *a): pass
    def quit(self): pass
    def send_message(self, msg):
        if FakeSMTP.error: raise FakeSMTP.error
        FakeSMTP.sent.append(msg)


class Tests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.con = db.connect(os.path.join(self.dir.name, "t.db"))
        FakeSMTP.sent, FakeSMTP.error = [], None
        for p in (mock.patch.object(sender.smtplib, "SMTP", FakeSMTP),
                  mock.patch.dict(os.environ, SMTP_HOST="h", SMTP_USER="u", SMTP_PASS="p", IMAP_HOST="i")):
            p.start(); self.addCleanup(p.stop)
        quiet = contextlib.redirect_stdout(io.StringIO()); quiet.__enter__(); self.addCleanup(quiet.__exit__, None, None, None)

    def tearDown(self):
        self.con.close(); self.dir.cleanup()

    def add(self, email="jane@ex.test"):
        self.con.execute("INSERT INTO leads(email,first_name,company,role,campaign) VALUES(?,?,?,?,?)",
                         (email, "Jane", "Ex", "Founder", "default"))

    def status(self, email="jane@ex.test"):
        return self.con.execute("SELECT status FROM leads WHERE email=?", (email,)).fetchone()[0]

    def send(self, cfg=CFG, live=True):
        writer.run(self.con, cfg, TPL); sender.run(self.con, cfg, live)

    def reply(self, body, subject="Re: Hello Jane", who="Jane <jane@ex.test>"):
        return inbox.process(self.con, CFG, who, subject, body)

    def test_import_skips_bad_rows(self):
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "leads_sample.csv")
        prospector.run(self.con, path)
        self.assertEqual(self.con.execute("SELECT COUNT(*) FROM leads").fetchone()[0], 2)

    def test_dry_run_sends_nothing(self):
        self.add(); self.send(live=False)
        self.assertEqual((FakeSMTP.sent, self.status()), ([], "new"))

    def test_live_send_has_footer_and_opt_out(self):
        self.add(); self.send()
        self.assertIn("1 Road, Town", FakeSMTP.sent[0].get_content())
        self.assertIn("unsubscribe", FakeSMTP.sent[0]["List-Unsubscribe"])
        self.assertEqual(self.status(), "contacted")

    def test_placeholders_block_a_live_send(self):
        self.add(); self.send(dict(CFG, physical_address="123 Your Street"))
        self.assertEqual(FakeSMTP.sent, [])

    def test_failed_send_is_retried_and_refused_address_is_suppressed(self):
        self.add(); FakeSMTP.error = OSError("down"); self.send()
        FakeSMTP.error = None; sender.run(self.con, CFG, True)
        self.assertEqual(len(FakeSMTP.sent), 1)
        self.add("bad@ex.test"); FakeSMTP.error = sender.smtplib.SMTPRecipientsRefused({}); self.send()
        self.assertEqual(self.status("bad@ex.test"), "bounced")

    def test_quoted_footer_is_not_an_opt_out(self):
        self.add(); self.send()
        quoted = "Sounds good, let's talk.\r\n\r\nOn Tue, 1 Dec 2026 at 10:00, Adi <me@co.test>\r\nwrote:\r\n> " + FOOTER
        self.assertEqual(self.reply(quoted), "interested")
        self.assertEqual(self.status(), "interested")

    def test_subject_alone_does_not_mean_interested(self):
        self.assertEqual(inbox.classify("a@b.test", "Re: book a demo call", "Who else has done this?"), "needs_review")
        self.assertEqual(inbox.classify("a@b.test", "unsubscribe", ""), "unsubscribe")

    def test_opt_out_is_final(self):
        self.add(); self.send(); self.reply("Please unsubscribe me"); self.reply("Thanks")
        self.assertEqual(self.status(), "unsubscribed")
        self.assertTrue(self.con.execute("SELECT 1 FROM suppression").fetchone())

    def test_meeting_is_kept(self):
        self.add(); db.set_status(self.con, 1, "meeting"); self.reply("Thanks, see you then")
        self.assertEqual(self.status(), "meeting")

    def test_bounce_finds_the_lead(self):
        self.add(); self.send()
        self.reply("From me@co.test to jane@ex.test: address not found", "Undeliverable", "mailer-daemon@x.test")
        self.assertEqual(self.status(), "bounced")

    def test_followup_waits_and_stops_on_reply(self):
        self.add(); self.send()
        followup.run(self.con, CFG, TPL)
        self.assertEqual(self.con.execute("SELECT COUNT(*) FROM messages").fetchone()[0], 1)
        self.con.execute("UPDATE messages SET sent_at='2026-01-01T00:00:00+00:00'")
        followup.run(self.con, CFG, TPL)
        self.assertEqual(self.con.execute("SELECT MAX(step) FROM messages").fetchone()[0], 2)
        self.reply("Not interested"); sender.run(self.con, CFG, True)
        self.assertEqual(len(FakeSMTP.sent), 1)

    def test_daily_reads_replies_before_sending(self):
        order = []
        with mock.patch.object(db, "connect", return_value=self.con), mock.patch.object(reporter, "run"), \
             mock.patch.object(inbox, "run", lambda *a: order.append("inbox")), \
             mock.patch.object(sender, "run", lambda *a: order.append("send")):
            run.main(["daily"])
        self.assertEqual(order, ["inbox", "send"])

    def test_inbox_leaves_mail_unread_and_counts_each_reply_once(self):
        self.add(); self.send()
        msg = EmailMessage(); msg["From"], msg["Subject"], msg["Message-ID"] = "jane@ex.test", "Re: hi", "<1@x>"
        msg.set_content("Tell me more")
        box = mock.MagicMock()
        box.search.return_value = ("OK", [b"1"]); box.fetch.return_value = ("OK", [(b"1", msg.as_bytes())])
        with mock.patch.object(inbox.imaplib, "IMAP4_SSL", return_value=box):
            inbox.run(self.con, CFG); inbox.run(self.con, CFG)
        self.assertEqual(box.fetch.call_args[0][1], "(BODY.PEEK[])")
        self.assertEqual(self.con.execute("SELECT COUNT(*) FROM replies").fetchone()[0], 1)

    def test_dashboard_data(self):
        with mock.patch.object(db, "ROOT", self.dir.name):
            os.makedirs(os.path.join(self.dir.name, "data")); os.makedirs(os.path.join(self.dir.name, "dashboard"))
            con = seed_demo.run(CFG, TPL); reporter.run(con, CFG, demo=True); con.close()
            with open(os.path.join(self.dir.name, "dashboard", "data.js"), encoding="utf-8") as f:
                text = f.read()
        for key in ("kpis", "funnel", "steps", "daily", "campaigns", "hot_leads", "pending_drafts"):
            self.assertIn(f'"{key}"', text)


if __name__ == "__main__":
    unittest.main()
