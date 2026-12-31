# Enquiry assistant for the website

When someone sends the contact form, the enquiry is saved in a Google Sheet called "Website enquiries", which is the CRM. Within about five minutes Claude reads it, sorts it and answers it from your Google account. It then runs by itself:

- **Sales:** it answers, asks one useful question at a time and moves good leads towards a call. It carries on when the customer replies, for up to five replies.
- **Promising sales lead with a clear problem:** the customer is told you are looking into it, and a research agent studies the problem in their industry. When it finishes you get the full report and a short reply built on it. **Nothing with research in it is sent until you approve it.**
- **No answer:** it follows up after 2 business days and once more 2 business days later, then marks the lead as dormant.
- **Spam:** it is marked and gets no reply.
- **"Please stop":** all emails to that person stop.
- **Sensitive, angry, high-value or unclear:** the customer is told at once that the right person will reply. You get a summary and a suggested reply.

If you write to a customer yourself, the assistant steps back.

## Set it up (about 15 minutes, once)

Sign in to the Google account the emails should come from.

1. Open [script.google.com](https://script.google.com), choose **New project**, and replace everything in `Code.gs` with this folder's [`Code.gs`](Code.gs). Then add a second script file named `Research` and paste [`Research.gs`](Research.gs) into it.
2. Open **Project Settings** and tick **Show "appsscript.json" manifest file in editor**. Replace that file with this folder's [`appsscript.json`](appsscript.json).
3. Create a Claude API key at [platform.claude.com](https://platform.claude.com) and add some credit. In **Project Settings > Script properties**, add a property called `ANTHROPIC_API_KEY` with the key as its value. Never put the key in the code, the sheet or this repository.
4. In the editor, choose `setUp` and press **Run**. Google asks for permission. Because this is your own private script it may warn that the app is not verified: choose **Advanced**, then continue. The log shows a link to your new sheet.
5. Run `previewAssistant`. You get one email showing how it handles four made-up enquiries.
6. Choose **Deploy > New deployment > Web app**. Set **Execute as** to yourself and **Who has access** to **Anyone**. Copy the address ending in `/exec`.
7. In `concur/script.js`, paste it between the quotes of `const ENQUIRY_URL = "";` and publish the site. Do the same in `concur-india.html`, where the line reads `const ENQUIRY_URL = \"\";`.
8. Send an enquiry from the live site. The answer comes to you, marked [TEST]. Reply to it to play the customer.
9. When you are happy, change **Send to real customers** to **Yes** in the sheet's Settings tab.

## Starting values you can change

These are in the sheet's **Settings** tab and take effect within five minutes.

| Setting | Starts as |
|---|---|
| Company and ideal customer | Taken from the website |
| Pricing | Custom quote only |
| Booking link | None, so it asks the customer for times that suit them |
| Business hours | Monday to Friday, 10 am to 6 pm India time. First replies go out at any hour, follow-ups only in these hours |
| Sales and support email | The Google account it runs in |
| High-value amount | None, so it hands over only deals that are clearly unusually large |
| Your role | None, so emails are signed "Adithya, Concur India" |
| Most research runs per day | 5. Set 0 to turn research off |
| Research budget per run (USD) | 3 |
| Research region | India, used when the enquiry does not name one |

The **Knowledge** tab holds the only facts the assistant may use. It starts with the service descriptions from the website. The website's sample figures, sample quotes and sample contact details are left out. Add a row for each question customers often ask.

## Day to day

- **Researched reply:** read the attached report, check the figures in the draft against its sources, then set **Status** to `Approved`.
- **Send a suggested reply:** edit **Reply draft** if you like and set **Status** to `Approved`.
- **Stop emails to one person:** set **Status** to `Closed`.
- **Stop all customer emails:** set **Send to real customers** to `No`. Conversations pause until you change it back.
- **Sort the list:** use a filter view. Sorting the sheet itself while the assistant is running can mix up rows.
- **A row stuck on "Sending":** the script was interrupted. Check your Sent folder before setting it to `Approved`.
- **Change the instructions:** edit `buildPrompt` in `Code.gs` and save. Only changes to the form handling (`doPost`) need **Deploy > Manage deployments > Edit > New version**.

## Research

The research runs on [Claude Managed Agents](https://platform.claude.com) (beta), using your same API key. The first run creates the agent and its environment in your Claude Console and remembers them in Script properties. If you change the agent's instructions in `Research.gs`, delete the `RESEARCH_AGENT_ID` property so it is created again.

- **Who triggers it:** hot and warm sales enquiries that describe a real problem, once per enquiry.
- **What it is told:** the problem, industry and region only, with the form's name, email, company and phone removed. It can reach any website and cannot run commands.
- **Time:** the report is picked up by the five-minute check. A run that has not finished after two hours is stopped and handed to you.
- **Cost:** model use, web searches and session time, capped at $3 a run and 5 runs a day, so about $15 a day at most. Work already in progress can finish past a cap.
- **Storage:** sessions and reports stay in your Claude Console account until you delete them.

## Safety checks

These are in the code, so they hold even if the assistant gets something wrong. A reply is held for you if it has a link, email address, price or percentage that is not in Settings or Knowledge, or if it is unusually long. Each address can start at most three automatic conversations a month.

## Cost and limits

- **Claude:** each reply uses the `claude-opus-5-6` model and should cost a few US cents. The assistant stops at 150 a day. Set a spending limit in the Claude Console too.
- **Gmail:** a free account can email [100 recipients a day](https://developers.google.com/apps-script/guides/services/quotas) from a script. This one stops at 40 customer emails and 40 alerts. Anything above that waits in the sheet.
- **Privacy:** enquiries are sent to Anthropic to write the reply, and this model needs 30-day data retention. Mention this in your privacy policy.

The single-file copy, `concur-india.html`, holds its own copy of the contact page, so set `ENQUIRY_URL` there as well, and repeat any later form change in it.

## Test

`node --test automation/test.js` runs everything against fake Google services and a fake Claude. It sends nothing.

## Dashboard

Add `Dashboard.gs` to the Apps Script project as a script file named `Dashboard`, then run `buildDashboard` once. It adds a **Dashboard** tab to the enquiries sheet with totals, breakdowns and the enquiries waiting for you. The figures update by themselves.
