# Automatic emails for website enquiries

When someone sends the contact form:

1. The enquiry is saved in a Google Sheet called "Website enquiries".
2. You get an alert with their message. Replying to the alert writes to the customer.
3. They get a personal welcome email that asks one question about their topic.
4. If nobody writes, a follow-up goes out after 3 days and a last one 7 days after that. These go out on weekdays, 10 am to 5 pm India time.

The follow-ups stop as soon as you or the customer writes to the other. A bounced address or a second enquiry from the same person stops them too.

It runs on Google Apps Script in your own Google account, so there is no server to pay for. Emails go out from that account and appear in its Sent folder.

## Set it up (about 15 minutes)

Sign in to the Google account the emails should come from.

1. Open [script.google.com](https://script.google.com) and choose **New project**.
2. Replace everything in `Code.gs` with this folder's [`Code.gs`](Code.gs).
3. Open **Project Settings**, tick **Show "appsscript.json" manifest file in editor**, then replace that file with this folder's [`appsscript.json`](appsscript.json). Save.
4. Choose `setUp` at the top of the editor and press **Run**. Google asks for permission. Because this is your own private script, it may warn that the app is not verified: choose **Advanced**, then continue. The log shows a link to your new sheet.
5. In the sheet's **Settings** tab, check your name, business name and phone.
6. Run `previewEmails`. All three emails arrive in your own inbox.
7. Choose **Deploy > New deployment > Web app**. Set **Execute as** to yourself and **Who has access** to **Anyone**. Copy the address ending in `/exec`.
8. In `concur/script.js`, paste it between the quotes of `const ENQUIRY_URL = "";` and publish the site.
9. Send yourself an enquiry from the live site. The email comes to you, marked [TEST].
10. When you are happy, change **Send to real customers** to **Yes** in the Settings tab.

## Day to day

- **Stop emails to one person:** change their Status in the sheet from "Active" to anything else.
- **Stop all customer emails:** set **Send to real customers** to **No**. Follow-ups already under way pause until you change it back to Yes.
- **Change the wording:** edit `compose` or `TOPICS` in `Code.gs`, then choose **Deploy > Manage deployments > Edit > New version**. This keeps the same address.
- **Use another address:** add it in Gmail under **Settings > Accounts > Send mail as**, then enter it in **Send from**.
- **A row stuck on "Sending":** the script was interrupted. Check your Sent folder before changing it back to "Active".

## Limits

A free Gmail account can email [100 recipients a day](https://developers.google.com/apps-script/guides/services/quotas) from a script. This one stops at 40 customer emails and 40 alerts. Above that, enquiries are still saved and customer emails wait until the next day, but you get no alert. After 150 enquiries in a day the form shows an error, as a guard against spam floods.

The single-file copy, `concur-india.html`, is not connected. Its form still opens the visitor's email app.

## Test

`node --test automation/test.js` runs everything against fake Google services. It sends nothing.
