/**
 * Website enquiry emails for Concur India. Setup steps are in README.md.
 *
 * The contact form posts here. Each enquiry is saved to a Google Sheet, the owner gets an
 * alert, and the customer gets a personal welcome email. If nobody writes back, up to two
 * follow-ups go out in the same conversation. Any message from either side stops them.
 */

const COLUMNS = ["Received", "Name", "Email", "Message", "Topic", "Status", "Emails sent", "Next email due",
  "Last sent", "Emailed to", "Failed tries", "Thread ID", "Message ID"];

// Only rows with this status get emails. The owner can type anything else to stop a sequence.
const ACTIVE = "Active";

const DEFAULT_SETTINGS = [
  ["Send to real customers", "No", "No = every email comes to you instead, marked [TEST]. Change to Yes to go live."],
  ["Your name", "Adithya", "Signs the emails."],
  ["Business name", "Concur India", "Used in the greeting and signature."],
  ["Phone", "", "Added to the signature. Leave empty to leave it out."],
  ["Send from", "", "Leave empty to use this Google account. Any other address must already be a 'Send mail as' address in Gmail."],
  ["Send alerts to", "", "Where new enquiry alerts go. Leave empty to use this Google account."],
  ["Follow up if no reply", "Yes", "Yes or No."],
  ["Days before first follow-up", 3, ""],
  ["Days before last follow-up", 7, "Counted from the first follow-up."],
  ["Most customer emails per day", 40, "Safety limit. Extra emails wait until the next day."],
];

// Limits on what strangers can trigger through the public form.
const MAX_ENQUIRIES_PER_DAY = 150;
const MAX_ALERTS_PER_DAY = 40;
const REPEAT_DAYS = 30;
const MAX_TRIES = 3;

const DAY = 24 * 60 * 60 * 1000;

// The customer's own words choose the topic. The question gives them something easy to answer.
const TOPICS = [
  { name: "Business Strategy", about: "your plans for growth",
    words: /\b(strateg\w*|grow\w*|expan\w*|market entry|new markets?|pricing|roadmap|business plan)\b/gi,
    ask: "if the next twelve months went really well, what would have changed in the business?" },
  { name: "Operations", about: "your operations",
    words: /\b(operation\w*|process\w*|workflows?|efficien\w*|bottlenecks?|delays?|inventory|supply chain|logistics|vendors?|warehouse)\b/gi,
    ask: "where does work get stuck or slow down most often at the moment?" },
  { name: "Financial Advisory", about: "the financial side of your business",
    words: /\b(financ\w*|cash|budget\w*|forecast\w*|costs?|profit\w*|margins?|funding|accounts?|accounting)\b/gi,
    ask: "which number do you find hardest to see clearly today?" },
  { name: "People & Organisation", about: "your team and how it is set up",
    words: /\b(people|teams?|hir(?:e|es|ing)|recruit\w*|hr|staff\w*|roles?|organi[sz]ation\w*|leadership|culture)\b/gi,
    ask: "how big is the team today, and where do you feel the gap most?" },
  { name: "Digital Transformation", about: "your systems and technology",
    words: /\b(digital\w*|technolog\w*|software|automat\w*|ai|websites?|apps?|dashboards?|data|crm|erp|systems?|cloud)\b/gi,
    ask: "which task takes your team the most manual effort right now?" },
  { name: "Risk & Compliance", about: "managing risk and compliance",
    words: /\b(risks?|complian\w*|audits?|governance|regulat\w*|internal controls?|security)\b/gi,
    ask: "is there a deadline or an audit you are working towards?" },
];
const GENERAL = { name: "General", about: "",
  ask: "what would you most like to be different in the business six months from now?" };

/* ---------- Run these from the Apps Script editor ---------- */

/** Run once. Creates the sheet and the hourly check. Safe to run again. */
function setUp() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("SHEET_ID")) {
    const book = SpreadsheetApp.create("Website enquiries");
    const enquiries = book.getSheets()[0].setName("Enquiries");
    enquiries.appendRow(COLUMNS);
    enquiries.setFrozenRows(1);
    const settings = book.insertSheet("Settings");
    settings.appendRow(["Setting", "Value", "What it does"]);
    DEFAULT_SETTINGS.forEach((row) => settings.appendRow(row));
    settings.setFrozenRows(1);
    props.setProperty("SHEET_ID", book.getId());
  }
  const exists = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === "sendDueEmails");
  if (!exists) ScriptApp.newTrigger("sendDueEmails").timeBased().everyHours(1).create();
  console.log("Your enquiries sheet: " + openBook().getUrl());
}

/** Sends all three emails to you, and only you, so you can read them as a customer would. */
function previewEmails() {
  const settings = readSettings();
  const row = { Name: "Rohan Mehta", Topic: "Operations", Received: new Date(), "Emails sent": 0 };
  const to = myAddress();
  for (let step = 0; step < 3; step++) {
    const sent = sendMail({ to, settings, ...compose(row, settings, step, true), threadId: row["Thread ID"], inReplyTo: row["Message ID"] });
    row["Thread ID"] = sent.threadId;
    row["Message ID"] = sent.messageId;
  }
  console.log("Sent three previews to " + to);
}

/* ---------- Website form ---------- */

function doGet() {
  return json({ ok: true, service: "Website enquiries" });
}

function doPost(e) {
  let enquiry;
  try {
    enquiry = readEnquiry(JSON.parse(e.postData.contents));
  } catch (error) {
    return json({ ok: false, error: "invalid" });
  }
  if (enquiry.isBot) return json({ ok: true }); // Bots learn nothing from the answer.

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json({ ok: false, error: "busy" });
  try {
    if (!takeFromDailyLimit("enquiries", MAX_ENQUIRIES_PER_DAY)) return json({ ok: false, error: "limit" });
    const settings = readSettings();
    const row = saveEnquiry(enquiry);
    // The enquiry is safe in the sheet now, so an email problem must not look like a failed form.
    try { alertOwner(row, settings); } catch (error) { console.error("Alert failed: " + error); }
    if (row.Status === ACTIVE) processRow(row, settings, new Date());
    return json({ ok: true });
  } catch (error) {
    console.error(error);
    return json({ ok: false, error: "failed" });
  } finally {
    lock.releaseLock();
  }
}

function readEnquiry(data) {
  const text = (value, max) => String(value == null ? "" : value).trim().slice(0, max);
  const enquiry = {
    name: text(data.name, 100).replace(/\s+/g, " "),
    email: text(data.email, 254).toLowerCase(),
    message: text(data.message, 5000),
    isBot: text(data.company_url, 10) !== "", // Hidden field that people never see.
  };
  // Deliberately strict: this address goes into an email header.
  if (!enquiry.name || !enquiry.message || !/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(enquiry.email)) {
    throw new Error("invalid");
  }
  return enquiry;
}

function saveEnquiry(enquiry) {
  const now = new Date();
  const earlier = readRows().filter((r) =>
    String(r.Email).toLowerCase() === enquiry.email && now - new Date(r.Received) < REPEAT_DAYS * DAY);
  // They wrote again, so the owner should answer. No second welcome, and no more follow-ups.
  earlier.filter((r) => r.Status === ACTIVE).forEach((r) => update(r, { Status: "Wrote again", "Next email due": "" }));

  const row = {
    Received: now, Name: enquiry.name, Email: enquiry.email, Message: enquiry.message,
    Topic: findTopic(enquiry.message).name,
    Status: earlier.length ? "Repeat enquiry" : ACTIVE,
    "Emails sent": 0, "Next email due": earlier.length ? "" : now, "Failed tries": 0,
  };
  const sheet = openBook().getSheetByName("Enquiries");
  // The leading apostrophe keeps text as text, so a message starting with "=" cannot run as a formula.
  sheet.appendRow(COLUMNS.map((c) =>
    ["Name", "Email", "Message"].includes(c) ? "'" + row[c] : row[c] === undefined ? "" : row[c]));
  row.number = sheet.getLastRow();
  return row;
}

function alertOwner(row, settings) {
  if (!takeFromDailyLimit("alerts", MAX_ALERTS_PER_DAY)) return;
  const next = row.Status === ACTIVE
    ? "The welcome email goes out automatically. Reply to this alert to write to them yourself, and the follow-ups will stop."
    : "They have written before, so no automatic email was sent. Reply to this alert to answer them.";
  sendMail({
    to: settings["Send alerts to"] || myAddress(), settings, replyTo: row.Email,
    subject: "New website enquiry from " + row.Name,
    body: [row.Name + " <" + row.Email + ">", "Topic: " + row.Topic, row.Message, "--\n" + next + "\n" + openBook().getUrl()].join("\n\n"),
  });
}

/* ---------- Hourly check ---------- */

function sendDueEmails() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    const settings = readSettings();
    const now = new Date();
    readRows()
      .filter((r) => r.Status === ACTIVE && r["Next email due"] && new Date(r["Next email due"]) <= now)
      .forEach((r) => {
        try { processRow(r, settings, now); } catch (error) { console.error("Row " + r.number + ": " + error); }
      });
  } finally {
    lock.releaseLock();
  }
}

/** Sends the next email for one enquiry, if it should still go. */
function processRow(row, settings, now) {
  const step = Number(row["Emails sent"]);
  if (step > 0) {
    if (!isYes(settings["Follow up if no reply"])) return update(row, { Status: "Finished", "Next email due": "" });
    if (!isOfficeHours(now)) return;
    const reason = reasonToStop(row); // If Gmail cannot be checked this throws, and nothing is sent.
    if (reason) return update(row, { Status: reason, "Next email due": "" });
  }
  // Switching back to No pauses sequences that have already reached a real customer.
  const isLive = isYes(settings["Send to real customers"]);
  if (!isLive && row["Emailed to"] && row["Emailed to"] !== myAddress()) return;
  if (!takeFromDailyLimit("customer emails", Number(settings["Most customer emails per day"]) || 0)) return;

  // The recipient is fixed at the first email, so a test enquiry never turns into a real one.
  const to = row["Emailed to"] || (isLive ? row.Email : myAddress());
  const isTest = to !== row.Email;

  // Marked before sending: if the script dies halfway, the customer never gets the same email twice.
  update(row, { Status: "Sending" });
  SpreadsheetApp.flush();
  let sent;
  try {
    sent = sendMail({ to, settings, ...compose(row, settings, step, isTest), threadId: row["Thread ID"], inReplyTo: row["Message ID"] });
  } catch (error) {
    const tries = Number(row["Failed tries"] || 0) + 1;
    console.error("Row " + row.number + " not sent: " + error);
    return update(row, { Status: tries >= MAX_TRIES ? "Could not send" : ACTIVE, "Failed tries": tries });
  }

  const wait = [settings["Days before first follow-up"], settings["Days before last follow-up"]][step];
  const more = step < 2 && isYes(settings["Follow up if no reply"]);
  update(row, {
    Status: more ? ACTIVE : "Finished",
    "Emails sent": step + 1,
    "Next email due": more ? new Date(now.getTime() + Math.max(1, Number(wait) || 1) * DAY) : "",
    "Last sent": now, "Emailed to": to, "Failed tries": 0,
    "Thread ID": sent.threadId, "Message ID": sent.messageId,
  });
}

/** Looks for any message that this script did not send, from the customer or from the owner. */
function reasonToStop(row) {
  const thread = Gmail.Users.Threads.get("me", row["Thread ID"], { format: "metadata", metadataHeaders: ["From"] });
  const messages = (thread.messages || []).filter((m) => !(m.labelIds || []).includes("DRAFT"));
  const from = (m) => ((m.payload && m.payload.headers) || []).map((h) => h.value).join(" ");
  if (messages.some((m) => /mailer-daemon|postmaster/i.test(from(m)))) return "Address bounced";
  if (messages.length > Number(row["Emails sent"])) return "In conversation";

  // They may also be talking in another email, for example after the owner replied to the alert.
  if (row.Email === myAddress()) return "";
  const since = Math.floor(new Date(row.Received).getTime() / 1000);
  const found = Gmail.Users.Messages.list("me", {
    q: "{from:" + row.Email + " to:" + row.Email + "} after:" + since + " -in:drafts", maxResults: 20 });
  return (found.messages || []).some((m) => m.threadId !== row["Thread ID"]) ? "In conversation" : "";
}

function isOfficeHours(date) {
  const day = Number(Utilities.formatDate(date, "Asia/Kolkata", "u")); // 1 is Monday
  const hour = Number(Utilities.formatDate(date, "Asia/Kolkata", "H"));
  return day <= 5 && hour >= 10 && hour < 17;
}

/* ---------- The emails ---------- */

function compose(row, settings, step, isTest) {
  const topic = TOPICS.find((t) => t.name === row.Topic) || GENERAL;
  const me = settings["Your name"];
  const business = settings["Business name"];
  const hello = "Hi " + greetingName(row.Name) + ",";
  const sign = [me, business, settings.Phone].filter(Boolean).join("\n");
  const day = Utilities.formatDate(new Date(row.Received), "Asia/Kolkata", "EEEE");

  // The customer's message is never quoted. Anyone can type any address into the form,
  // so quoting it would let strangers send their own text from this account.
  const bodies = [
    [hello,
      "Thank you for getting in touch with " + business + ". Your message" + (topic.about ? " about " + topic.about : "") + " has come straight to me.",
      "I would like to give you a useful answer rather than a general one, so may I ask one thing first: " + topic.ask,
      "A line or two is plenty. If you would rather talk it through, send me your number and a couple of times that suit you.",
      "Warm regards,\n" + sign],
    [hello,
      "I wanted to check in on the enquiry you sent us on " + day + ". I know how quickly a week fills up.",
      "If it is still on your mind, reply with a line about where things stand and we will take it from there. If a call is easier, tell me when suits you.",
      "And if you would rather I did not follow up, just say so. No hard feelings at all.",
      "Warm regards,\n" + sign],
    [hello,
      "I do not want to crowd your inbox, so this will be my last note for now.",
      "If the timing is not right, that is completely fine. Whenever you want to pick this up, reply to this email and it will reach me directly.",
      "Wishing you and the business well.",
      "Warm regards,\n" + sign],
  ];
  const note = isTest ? "[Test email. No customer received this.]\n\n" : "";
  return {
    subject: (isTest ? "[TEST] " : "") + "Thank you for contacting " + business,
    body: note + bodies[step].join("\n\n"),
  };
}

function findTopic(message) {
  let best = GENERAL, most = 0;
  TOPICS.forEach((topic) => {
    const count = (message.match(topic.words) || []).length;
    if (count > most) { best = topic; most = count; }
  });
  return best;
}

/** "rohan mehta" gives "Rohan", "Dr. Rao" stays "Dr. Rao", and anything odd gives "there". */
function greetingName(name) {
  const parts = String(name).trim().split(/\s+/);
  const titled = /^(mr|mrs|ms|dr|prof|shri|smt)\.?$/i.test(parts[0]) && parts.length > 1;
  const chosen = titled ? parts[0] + " " + parts[parts.length - 1] : parts[0];
  if (chosen.length > 25 || !/^[\p{L}\p{M}'’-]+\.?( [\p{L}\p{M}'’-]+)?$/u.test(chosen)) return "there";
  return chosen.replace(/(^|\s)(\p{Ll})/gu, (match, space, letter) => space + letter.toUpperCase());
}

/* ---------- Helpers ---------- */

function sendMail({ to, settings, subject, body, replyTo, threadId, inReplyTo }) {
  const encode = (text) => "=?UTF-8?B?" + Utilities.base64Encode(text, Utilities.Charset.UTF_8) + "?=";
  const clean = (text) => String(text).replace(/[\r\n]+/g, " ").trim();
  // Long headers must be split, and never inside a character.
  const header = (text) => (clean(text).match(/.{1,12}/gu) || [""]).map(encode).join("\r\n ");
  const from = clean(settings["Send from"] || myAddress());
  const headers = [
    "From: " + header(settings["Your name"]) + " <" + from + ">",
    "To: " + clean(to),
    "Subject: " + header(subject),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ];
  if (replyTo) headers.push("Reply-To: " + clean(replyTo));
  if (inReplyTo) headers.push("In-Reply-To: " + clean(inReplyTo), "References: " + clean(inReplyTo));
  const encoded = Utilities.base64Encode(body, Utilities.Charset.UTF_8).replace(/.{76}/g, "$&\r\n");
  const message = { raw: Utilities.base64EncodeWebSafe(headers.join("\r\n") + "\r\n\r\n" + encoded) };
  if (threadId) message.threadId = threadId;

  const sent = Gmail.Users.Messages.send(message, "me");
  // Follow-ups quote this ID so they land in the same conversation. The email has already gone,
  // so failing to read the ID must not count as failing to send.
  let messageId = "";
  try {
    const saved = Gmail.Users.Messages.get("me", sent.id, { format: "metadata", metadataHeaders: ["Message-ID"] });
    messageId = (saved.payload.headers[0] || {}).value || "";
  } catch (error) {
    console.error("Message ID not read: " + error);
  }
  return { threadId: sent.threadId, messageId };
}

let cachedAddress = "";
function myAddress() {
  cachedAddress = cachedAddress || Gmail.Users.getProfile("me").emailAddress.toLowerCase();
  return cachedAddress;
}

function openBook() {
  const id = PropertiesService.getScriptProperties().getProperty("SHEET_ID");
  if (!id) throw new Error("Run setUp first.");
  return SpreadsheetApp.openById(id);
}

function readSettings() {
  const settings = {};
  DEFAULT_SETTINGS.forEach(([name, value]) => { settings[name] = value; });
  openBook().getSheetByName("Settings").getDataRange().getValues().slice(1).forEach(([name, value]) => {
    settings[name] = typeof value === "string" ? value.trim() : value;
  });
  return settings;
}

function readRows() {
  const [names, ...rows] = openBook().getSheetByName("Enquiries").getDataRange().getValues();
  return rows.map((values, i) => {
    const row = { number: i + 2 };
    names.forEach((name, c) => { row[name] = values[c]; });
    return row;
  });
}

function update(row, changes) {
  const sheet = openBook().getSheetByName("Enquiries");
  Object.entries(changes).forEach(([name, value]) => {
    row[name] = value;
    sheet.getRange(row.number, COLUMNS.indexOf(name) + 1).setValue(value);
  });
}

function takeFromDailyLimit(name, limit) {
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd");
  const [day, count] = (props.getProperty("used " + name) || "").split(" ");
  const used = day === today ? Number(count) : 0;
  if (used >= limit) return false;
  props.setProperty("used " + name, today + " " + (used + 1));
  return true;
}

function isYes(value) {
  return value === true || /^(yes|y|true)$/i.test(String(value).trim());
}

function json(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
