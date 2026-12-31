# Cold Email Agents (free stack)

Six small agents + a KPI dashboard. Python standard library only, SQLite for storage, no paid services.

```
leads.csv -> [1 Prospector] -> [2 Writer] -> [3 Sender] -> prospects' inboxes
                                   ^              |
                       [4 Follow-up] <-- no reply after N days
                                                  v
             [5 Inbox] <-- replies/bounces --- IMAP
                  |  classify, suppress, suggest a reply (you review)
                  v
             [6 Reporter] -> dashboard/data.js -> dashboard/index.html
```

| Agent | File | Job |
|---|---|---|
| Prospector | `agents/prospector.py` | Import CSV, validate, dedupe, skip role inboxes and suppressed addresses |
| Writer | `agents/writer.py` | Draft first email from `templates.json`; optional free local LLM (Ollama) writes a personalised opener |
| Sender | `agents/sender.py` | SMTP send, daily cap, random delay, unsubscribe footer. **Dry-run unless `--live`** |
| Follow-up | `agents/followup.py` | Drafts steps 2-4 after 3/4/7 days of silence; stops on any reply |
| Inbox | `agents/inbox.py` | Reads the last 14 days of mail without marking it read, classifies (interested / not interested / unsubscribe / OOO / bounce), suppresses, drafts a suggested reply for interested leads. **Never auto-sends replies** |
| Reporter | `agents/reporter.py` | Computes KPIs for the dashboard |

## 1. Preview the dashboard (fake data, safe)

```powershell
py run.py demo
```
Then open `dashboard/index.html` in your browser. It is labelled DEMO and uses a separate `data/demo.db`.

## 2. Go real

1. Edit `config.json`: your name, from-email, **physical address** (legally required), calendar link.
2. Edit `templates.json`: replace the `[BRACKETED]` placeholders with your real offer.
3. Put leads in a CSV (see `leads_sample.csv`), then:

```powershell
py run.py import leads.csv
py run.py draft
py run.py send            # dry-run: prints what it would send
```
4. Set credentials (use an **app password**, never your main password) in the same PowerShell session:
```powershell
$env:SMTP_HOST="smtp.gmail.com"; $env:SMTP_USER="you@yourdomain.com"; $env:SMTP_PASS="app-password"; $env:IMAP_HOST="imap.gmail.com"
py run.py send --live
```
5. Daily routine (can be scheduled with Windows Task Scheduler): `py run.py daily --live`. It reads replies first, then drafts and sends.
6. When a lead books a call: `py run.py mark jane@example-co.com meeting`

`send --live` refuses to send while `config.json` or a draft still holds sample text such as `[BRACKETED]` words. After editing the files, run `py run.py redraft`.

Run the tests with `py -m unittest discover tests`. They use a temporary database and send nothing.

## KPIs on the dashboard

Needs-your-action count, meetings booked, reply rate, positive reply rate, emails sent, bounce rate, unsubscribe rate, avg days to reply, 30-day sent/reply trend, funnel (leads to meeting), reply rate per sequence step, campaign comparison, a "clients to handle now" table with suggested replies, and queued drafts.

Healthy targets: bounce < 2%, unsubscribe < 1%, reply 5-10%.
Open rate is intentionally omitted: tracking pixels are unreliable and hurt deliverability.

## Rules that keep you out of spam and legal trouble

- Warm up a new mailbox: start at 10-20 emails/day, raise `daily_send_cap` slowly. Gmail free accounts cap near 500/day; a separate domain from your main one is safer.
- Set SPF, DKIM and DMARC on your sending domain.
- Every email carries your address and an unsubscribe route (CAN-SPAM, GDPR/PECR in the UK/EU: B2B cold email there needs a legitimate-interest basis). Unsubscribes are honored automatically.
- Only email real business contacts you have a reason to contact. Don't buy lists.

## Optional: free AI personalisation

Install Ollama, run `ollama pull llama3.2`, then set `"use_local_llm": true` in `config.json`.

## Daily schedule (Windows Task Scheduler)

```powershell
.\setup_schedule.ps1            # registers "ColdEmailAgents-Daily", 09:00 Mon-Fri, DRY-RUN
.\setup_schedule.ps1 -Live      # same, but really sends (set SMTP_*/IMAP_HOST as user env vars first)
.\setup_schedule.ps1 -Remove    # delete it
```
Logs go to `logs/`. Even the dry-run writes drafts to `data/outreach.db` and refreshes `dashboard/data.js`
with real figures (replacing the demo view). Only switch to `-Live` after `config.json` and `templates.json` hold your real details.
