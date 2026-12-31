// Runs Code.gs against fake Google services and a fake Claude. Nothing is sent. Run: node --test automation/test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const OWNER = "owner@test.example";
const CUSTOMER = "rohan@customer.example";
const MINUTES = 5 / (24 * 60);

const DECISION = {
  category: "sales", lead_score: "warm", reply_subject: "Late warehouse orders", next_action: "request_info", assigned_to: "sales",
  reply_body: "Thanks for explaining the late orders. Which warehouse is hit hardest?", crm_notes: "Three warehouses, late orders.", requires_human_review: false,
  research_pain_point: "", research_industry: "", research_region: "",
};

function start({ now = "2026-12-22T06:00:00Z", live = true } = {}) { // Tuesday, 11:30 in India
  const world = { now: new Date(now).getTime(), sent: [], inbox: [], props: {}, sheets: {}, calls: [], decision: {}, stopReason: "end_turn", failSend: false, failClaude: false,
    agentCalls: [], session: { status: "running", outcome_evaluations: [] }, report: "", failAgents: false };

  class Clock extends Date { constructor(...a) { super(...(a.length ? a : [world.now])); } static now() { return world.now; } }
  const cell = (v) => {
    assert.ok(!(typeof v === "string" && /^[=+@-]/.test(v)), "formula written to sheet: " + v);
    return typeof v === "string" && v.startsWith("'") ? v.slice(1) : v;
  };
  const sheet = (name) => {
    const rows = [];
    const s = {
      rows, setName(n) { delete world.sheets[name]; world.sheets[n] = s; return s; },
      appendRow: (r) => rows.push(r.map(cell)), setFrozenRows() {},
      getDataRange: () => ({ getValues: () => rows.map((r) => [...r]) }),
      getRange: (r, c) => ({ setValue: (v) => { rows[r - 1][c - 1] = cell(v); } }),
    };
    world.sheets[name] = s;
    return s;
  };
  const book = { getSheets: () => [sheet("Sheet1")], insertSheet: sheet, getSheetByName: (n) => world.sheets[n], getId: () => "book", getUrl: () => "https://sheet.example" };

  const decode = (raw) => {
    const [head, body] = Buffer.from(raw, "base64url").toString().split("\r\n\r\n");
    const headers = {};
    head.replace(/\r\n /g, " ").split("\r\n").forEach((l) => { const i = l.indexOf(": "); headers[l.slice(0, i)] = l.slice(i + 2)
      .replace(/\?= =\?/g, "?==?").replace(/=\?UTF-8\?B\?(.*?)\?=/g, (m, b) => Buffer.from(b, "base64").toString()); });
    const boundary = (headers["Content-Type"].match(/boundary="(.+)"/) || [])[1];
    if (!boundary) return { headers, body: Buffer.from(body, "base64").toString() };
    const source = Buffer.from(raw, "base64url").toString();
    const [text, attached] = source.split("--" + boundary).slice(1, -1).map((part) => Buffer.from(part.split("\r\n\r\n")[1], "base64").toString());
    return { headers, body: text, attached };
  };
  const all = () => [...world.sent, ...world.inbox];
  const asGmail = (m) => ({ id: m.id, threadId: m.threadId, labelIds: m.labels, payload: {
    mimeType: "text/plain", body: { data: [...Buffer.from(m.body || "")] },
    headers: Object.entries({ "Message-ID": `<${m.id}@mail>`, ...m.headers }).map(([name, value]) => ({ name, value })) } });
  const managed = (path, options) => {
    world.agentCalls.push({ method: options.method, path, headers: options.headers, body: options.payload && JSON.parse(options.payload) });
    const reply = (data) => ({ getResponseCode: () => (world.failAgents ? 529 : 200), getContentText: () => (typeof data === "string" ? data : JSON.stringify(data)) });
    if (path === "/v1/agents") return reply({ id: "agent_1" });
    if (path === "/v1/environments") return reply({ id: "env_1" });
    if (path === "/v1/sessions") return reply({ id: "sesn_1" });
    if (path === "/v1/sessions/sesn_1") return reply(world.session);
    if (path === "/v1/sessions/sesn_1/events") return reply({});
    if (path === "/v1/files?scope_id=sesn_1") return reply({ data: world.report ? [{ id: "file_1", filename: "report.md", downloadable: true }] : [] });
    if (path === "/v1/files/file_1/content") return reply(world.report);
    throw new Error("unexpected " + path);
  };
  const context = vm.createContext({
    Date: Clock, console: { log() {}, error() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => world.props[k] ?? null, setProperty: (k, v) => { world.props[k] = v; } }) },
    SpreadsheetApp: { create: () => book, openById: () => book, flush() {} },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }) },
    UrlFetchApp: { fetch: (url, options) => {
      if (!url.endsWith("/v1/messages")) return managed(url.replace("https://api.anthropic.com", ""), options);
      const request = JSON.parse(options.payload);
      world.calls.push({ url, headers: options.headers, ...request, input: JSON.parse(request.messages[0].content) });
      if (world.failClaude) return { getResponseCode: () => 529, getContentText: () => "overloaded" };
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ stop_reason: world.stopReason,
        content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify({ ...DECISION, ...world.decision }) }] }) };
    } },
    Utilities: {
      Charset: { UTF_8: "utf8" },
      base64Encode: (t) => Buffer.from(t).toString("base64"), base64EncodeWebSafe: (t) => Buffer.from(t).toString("base64url"),
      base64DecodeWebSafe: (t) => [...Buffer.from(t, "base64url")],
      newBlob: (b) => ({ getDataAsString: () => Buffer.from(b).toString() }),
      formatDate: (d, tz, f) => {
        const local = new Date(d.getTime() + 5.5 * 3600e3);
        return { u: String(local.getUTCDay() || 7), H: String(local.getUTCHours()), "yyyy-MM-dd": local.toISOString().slice(0, 10) }[f];
      },
    },
    Gmail: { Users: {
      getProfile: () => ({ emailAddress: OWNER }),
      Messages: {
        send: ({ raw, threadId }) => {
          if (world.failSend) throw new Error("quota");
          const id = "m" + (world.sent.length + 1);
          const mail = { id, threadId: threadId || "t" + id, labels: ["SENT"], at: world.now, ...decode(raw) };
          world.sent.push(mail);
          return { id, threadId: mail.threadId };
        },
        get: (me, id) => asGmail(all().find((m) => m.id === id)),
        list: (me, { q }) => {
          const after = Number(q.match(/after:(\d+)/)[1]) * 1000;
          const person = (q.match(/from:(\S+)/) || [])[1];
          return { messages: all().filter((m) => m.at >= after && (!person || [m.headers.From, m.headers.To].join().includes(person))) };
        },
      },
      Threads: { get: (me, id) => ({ messages: all().filter((m) => m.threadId === id).map(asGmail) }) },
    } },
  });
  for (const file of ["Code.gs", "Research.gs"]) vm.runInContext(fs.readFileSync(__dirname + "/" + file, "utf8"), context);
  context.setUp();
  world.props.ANTHROPIC_API_KEY = "test-key";

  world.set = (name, value) => { world.sheets.Settings.rows.find((r) => r[0] === name)[1] = value; };
  if (live) world.set("Send to real customers", "Yes");
  world.save = (data) => context.doPost({ postData: { contents: JSON.stringify({ name: "rohan mehta", email: CUSTOMER, message: "Our orders go out late.", ...data }) } });
  world.after = (days) => { world.now += days * 864e5; context.runAssistant(); };
  world.post = (data) => { const result = world.save(data); world.after(MINUTES); return result; };
  world.arrive = (mail) => world.inbox.push({ id: "in" + world.inbox.length, threadId: world.row()["Thread ID"], labels: ["INBOX"], at: world.now, headers: { From: CUSTOMER, To: OWNER }, body: "", ...mail });
  world.row = (i = 1) => Object.fromEntries(world.sheets.Enquiries.rows[0].map((n, c) => [n, world.sheets.Enquiries.rows[i][c]]));
  world.setCell = (name, value, i = 1) => { world.sheets.Enquiries.rows[i][world.sheets.Enquiries.rows[0].indexOf(name)] = value; };
  world.toCustomer = () => world.sent.filter((m) => m.headers.To === CUSTOMER);
  world.toOwner = () => world.sent.filter((m) => m.headers.To === OWNER);
  world.context = context;
  return world;
}

test("a sales enquiry gets a signed reply and is logged, with an alert", () => {
  const w = start();
  assert.deepEqual(w.save({ company: "Mehta Textiles", phone: "+91 98000 00000", contact_method: "phone", budget: "INR 5 lakh", source: "campaign: diwali" }), { ok: true });
  assert.equal(w.sent.length, 0); // The visitor does not wait for the assistant.
  w.after(MINUTES);
  const [reply] = w.toCustomer();
  assert.equal(reply.headers.Subject, "Late warehouse orders");
  assert.equal(reply.body, "Hi Rohan,\n\n" + DECISION.reply_body + "\n\nBest,\nAdithya, Concur India");
  const row = w.row();
  assert.equal(row.Status, "Waiting for customer");
  assert.equal(row["CRM notes"], DECISION.crm_notes);
  assert.equal(row.Phone, "+91 98000 00000");
  assert.equal(w.toOwner()[0].headers["Reply-To"], CUSTOMER);
  assert.equal(w.calls[0].input.enquiry.Budget, "INR 5 lakh");
  assert.equal(w.calls[0].input.enquiry["Preferred contact"], "Phone");
});

test("the request to Claude has the approved facts and leaves blanks blank", () => {
  const w = start();
  w.post();
  const [call] = w.calls;
  assert.equal(call.headers["x-api-key"], "test-key");
  assert.equal(call.output_config.format.type, "json_schema");
  assert.match(call.system, /Custom quote only/);
  assert.match(call.system, /There is no booking link/);
  assert.match(call.system, /remove the bottlenecks/);
  assert.doesNotMatch(call.system, /undefined|\[object|120\+|concur\.example/);
});

test("your role completes the sign-off", () => {
  const w = start();
  w.set("Your role", "Founder"); w.post();
  assert.match(w.toCustomer()[0].body, /Best,\nAdithya, Founder at Concur India$/);
});

test("until it is switched on only the owner is emailed, and a test stays a test", () => {
  const w = start({ live: false });
  w.post();
  w.set("Send to real customers", "Yes"); w.after(2);
  assert.equal(w.toCustomer().length, 0);
  assert.equal(w.sent.length, 3); // reply, alert, follow-up
  assert.match(w.sent[0].headers.Subject, /^\[TEST\]/);
});

test("two follow-ups two business days apart, then dormant", () => {
  const w = start(); // Tuesday
  w.post(); w.after(1); w.after(1); // Thursday
  assert.equal(w.toCustomer().length, 2);
  w.after(2); w.after(1); // Saturday and Sunday
  assert.equal(w.toCustomer().length, 2);
  w.after(1); // Monday
  assert.equal(w.toCustomer().length, 3);
  w.after(2);
  assert.equal(w.row().Status, "Dormant");
  w.after(30);
  w.arrive({ body: "We are ready now." }); w.after(MINUTES);
  assert.equal(w.calls.length, 2);
  const mails = w.toCustomer();
  assert.equal(mails.length, 4); // A late reply wakes the conversation up again.
  assert.equal(new Set(mails.map((m) => m.threadId + m.headers.Subject)).size, 1);
  assert.equal(mails[1].headers["In-Reply-To"], `<${mails[0].id}@mail>`);
});

test("follow-ups wait for business hours", () => {
  const w = start({ now: "2026-12-22T17:00:00Z" }); // 22:30 in India
  w.post(); w.after(2);
  assert.equal(w.toCustomer().length, 1);
  w.after(0.5);
  assert.equal(w.toCustomer().length, 2);
});

test("a customer reply is answered with the whole conversation in view", () => {
  const w = start();
  w.post();
  w.arrive({ body: "Mostly Pune.\n\nOn Tue, 22 Dec 2026 at 11:35, Adithya <owner@test.example>\nwrote:\n> Which warehouse" });
  w.decision = { reply_subject: "Something else", reply_body: "Pune, understood. When do you need this fixed?" };
  w.after(MINUTES);
  assert.deepEqual(w.calls[1].input.conversation.map((m) => m.from), ["Customer", "Us", "Customer"]);
  assert.equal(w.calls[1].input.conversation[2].text, "Mostly Pune.");
  assert.equal(w.calls[1].input.enquiry["Notes so far"], DECISION.crm_notes);
  const reply = w.toCustomer()[1];
  assert.equal(reply.headers.Subject, "Late warehouse orders");
  assert.equal(reply.headers["In-Reply-To"], "<in0@mail>");
  w.after(MINUTES); w.after(MINUTES);
  assert.equal(w.toCustomer().length, 2);
});

test("in test mode you can play the customer", () => {
  const w = start({ live: false });
  w.post();
  w.arrive({ labels: ["SENT", "INBOX"], headers: { From: OWNER, To: OWNER }, body: "Mostly Pune." });
  w.after(MINUTES);
  assert.deepEqual(w.calls[1].input.conversation.map((m) => m.from), ["Customer", "Us", "Customer"]);
});

for (const [name, mail, status] of [
  ["the owner writing in the conversation", { labels: ["SENT"], headers: { From: OWNER, To: CUSTOMER } }, "With you"],
  ["a bounce", { headers: { From: "mailer-daemon@googlemail.com" } }, "Bounced"],
  ["the owner writing in another email", { threadId: "other", labels: ["SENT"], headers: { From: OWNER, To: CUSTOMER } }, "With you"],
]) {
  test(`${name} stops everything`, () => {
    const w = start();
    w.post(); w.arrive(mail); w.after(2);
    assert.equal(w.toCustomer().length, 1);
    assert.equal(w.row().Status, status);
  });
}

test("an out-of-office reply is ignored", () => {
  const w = start();
  w.post(); w.arrive({ headers: { From: CUSTOMER, "Auto-Submitted": "auto-replied" } }); w.after(MINUTES);
  assert.equal(w.calls.length, 1);
  w.after(2);
  assert.equal(w.toCustomer().length, 2);
});

test("asking not to be contacted ends it without another email", () => {
  const w = start();
  w.post(); w.arrive({ body: "Please stop emailing me." });
  w.decision = { next_action: "close", reply_body: "" };
  w.after(MINUTES); w.after(3);
  assert.equal(w.toCustomer().length, 1);
  assert.equal(w.row().Status, "Closed");
});

test("spam gets no reply and no alert", () => {
  const w = start();
  w.decision = { category: "spam", next_action: "close", reply_body: "" };
  w.post(); w.after(3);
  assert.equal(w.sent.length, 0);
  assert.equal(w.row().Status, "Spam");
});

test("an escalation acknowledges the customer, holds the draft and tells support", () => {
  const w = start();
  w.set("Support email", "support@test.example");
  w.decision = { category: "billing", next_action: "escalate", requires_human_review: true, reply_body: "I am sorry about the invoice." };
  w.post(); w.after(3);
  assert.equal(w.toCustomer().length, 1);
  assert.match(w.toCustomer()[0].body, /passed it to the right person/);
  const alert = w.sent.find((m) => m.headers.To === "support@test.example");
  assert.match(alert.headers.Subject, /^Needs you/);
  assert.match(alert.body, /I am sorry about the invoice/);
  assert.equal(w.row().Status, "Needs you");
  w.setCell("Status", "approved"); w.after(MINUTES);
  assert.match(w.toCustomer()[1].body, /sorry about the invoice/);
  assert.equal(w.toCustomer()[1].threadId, w.toCustomer()[0].threadId);
});

for (const [name, body] of [
  ["a price", "It costs ₹50,000 for the project."], ["a discount", "We can offer 20% off."], ["a date-like amount", "About 5 lakh in total."],
  ["a link", "See https://evil.example/pay now."], ["a bare domain", "Visit evil.com today."], ["an address", "Write to boss@evil.example please."],
]) {
  test(`a reply with ${name} that you did not approve is held`, () => {
    const w = start();
    w.decision = { reply_body: body };
    w.post();
    assert.equal(w.row().Status, "Needs you");
    assert.ok(w.toCustomer().every((m) => !m.body.includes(body)));
  });
}

test("approved links and prices go out", () => {
  const w = start();
  w.set("Booking link", "https://cal.example/concur"); w.set("Pricing", "Workshops start at ₹50,000.");
  w.decision = { next_action: "book_meeting", reply_body: "Workshops start at ₹50,000. Pick a time here: https://cal.example/concur." };
  w.post();
  assert.equal(w.row().Status, "Waiting for customer");
});

test("approving every reply first sends nothing until you say so", () => {
  const w = start();
  w.set("Approve every reply first", "Yes"); w.post();
  assert.equal(w.toCustomer().length, 0);
  w.setCell("Reply draft", "My own words."); w.setCell("Status", "Approved"); w.after(MINUTES);
  assert.match(w.toCustomer()[0].body, /My own words/);
  assert.equal(w.row().Status, "Waiting for customer");
});

test("if Claude is down or gives half an answer, it retries and then hands over", () => {
  for (const problem of [{ failClaude: true }, { stopReason: "schema_enforcement_failed" }, { decision: { category: "nonsense" } }]) {
    const w = Object.assign(start(), problem);
    w.post();
    assert.equal(w.row().Status, "New");
    w.after(MINUTES); w.after(MINUTES);
    assert.equal(w.row().Status, "Needs you");
    assert.equal(w.toCustomer().length, 1);
    assert.match(w.toOwner()[0].body, /Our orders go out late/);
  }
});

test("a failed send is retried, then given up", () => {
  const w = start();
  w.failSend = true; w.post();
  assert.equal(w.row().Status, "Approved");
  w.failSend = false; w.after(MINUTES);
  assert.equal(w.toCustomer().length, 1);
  const bad = start();
  bad.failSend = true; bad.post(); bad.after(MINUTES); bad.after(MINUTES);
  assert.equal(bad.row().Status, "Could not send");
});

test("switching back to No pauses real conversations", () => {
  const w = start();
  w.post(); w.set("Send to real customers", "No"); w.after(2);
  assert.equal(w.toCustomer().length, 1);
  w.set("Send to real customers", "Yes"); w.after(0.01);
  assert.equal(w.toCustomer().length, 2);
});

test("writing again moves to the new enquiry, and the fourth goes to you alone", () => {
  const w = start();
  w.post(); w.post({ message: "One more thing" });
  assert.equal(w.row(1).Status, "Closed");
  assert.equal(w.row(2).Status, "Waiting for customer");
  w.post(); w.post();
  assert.equal(w.row(4).Status, "Needs you");
  assert.equal(w.toCustomer().length, 3);
});

test("a long conversation goes to a person", () => {
  const w = start();
  w.post();
  for (let i = 0; i < 6; i++) { w.arrive({ body: "And another thing" }); w.after(MINUTES); }
  assert.equal(w.row().Status, "Needs you");
  assert.equal(w.calls.length, 5);
});

test("bad input, bots and floods are contained", () => {
  const w = start();
  for (const email of ["nope", "a@b.example,c@d.example", "a@b.example\nBcc: c@d.example", ""]) assert.equal(w.save({ email }).ok, false);
  assert.deepEqual(w.save({ company_url: "x" }), { ok: true });
  assert.equal(w.sheets.Enquiries.rows.length, 1);
  let refused = 0;
  for (let i = 0; i < 200; i++) if (!w.save({ email: `p${i}@customer.example` }).ok) refused++;
  assert.equal(refused, 50);
  w.after(MINUTES);
  assert.equal(w.sent.length, 80); // 40 replies and 40 alerts
});

test("hostile text cannot become a formula or a header", () => {
  const w = start();
  w.decision = { reply_subject: "Hi\r\nBcc: x@y", crm_notes: "=IMPORTXML(1)" };
  w.post({ name: "=cmd\r\nBcc: x@y.example", message: "=IMPORTXML(1)", company: "@SUM(1)" });
  assert.ok(w.sent.every((m) => m.headers.Bcc === undefined));
  assert.match(w.toCustomer()[0].body, /^Hi there,/);
});

test("greeting names", () => {
  const { greetingName } = start().context;
  for (const [name, want] of [["Dr. Rao", "Dr. Rao"], ["ananya iyer", "Ananya"], ["प्रिया नायर", "प्रिया"], ["O'Brien", "O'Brien"], ["www.spam.example", "there"]]) {
    assert.equal(greetingName(name), want);
  }
});

test("the preview emails only the owner", () => {
  const w = start();
  w.context.previewAssistant();
  assert.equal(w.calls.length, 4);
  assert.deepEqual(w.sent.map((m) => m.headers.To), [OWNER]);
});

/* ---------- Industry research ---------- */

const PROBLEM = { lead_score: "hot", research_pain_point: "Mehta Textiles orders leave three warehouses late.", research_industry: "textiles", research_region: "" };
const REPORT = "# Report\nLate dispatch is often caused by manual picking. Source: https://stats.example/x";
const finished = (w) => { w.session = { status: "idle", outcome_evaluations: [{ result: "satisfied" }] }; w.report = REPORT; };
const started = (w) => w.agentCalls.filter((c) => c.path === "/v1/sessions");

function research(options) {
  const w = start(options);
  w.decision = PROBLEM;
  w.post({ company: "Mehta Textiles" });
  return w;
}

test("a hot sales enquiry starts research without saying who asked", () => {
  const w = research();
  const [{ body, headers }] = started(w);
  assert.equal(headers["anthropic-beta"], "managed-agents-2026-04-01");
  assert.deepEqual(body.budget, { type: "limit", max_list_cost: { amount: "300", currency: "USD" } });
  const task = body.initial_events[0].description;
  assert.match(task, /Pain point: the business orders leave three warehouses late\./);
  assert.match(task, /Region: India/);
  assert.doesNotMatch(JSON.stringify(body), /Mehta|rohan/i);
  assert.equal(w.row().Status, "Researching");
  assert.equal(w.toCustomer().length, 1);
  assert.match(w.toCustomer()[0].body, /We are looking into it/);
  assert.doesNotMatch(w.toCustomer()[0].body, /warehouse/);
  assert.match(w.toOwner()[0].body, /research has started/);
  assert.doesNotMatch(w.toOwner()[0].body, /REPLY SENT/);
});

test("the report becomes a draft that waits for you", () => {
  const w = research();
  w.after(MINUTES);
  assert.equal(w.row().Status, "Researching"); // Still running.
  finished(w);
  w.decision = { ...PROBLEM, reply_body: "Manual picking is a common cause, around 30% of delays." };
  w.after(MINUTES);
  assert.equal(w.row().Status, "Needs you");
  assert.equal(w.toCustomer().length, 1); // Only the acknowledgement.
  assert.equal(w.calls[1].input.research_report, REPORT);
  assert.match(w.calls[1].system, /# Research findings/);
  const alert = w.toOwner()[1];
  assert.match(alert.headers["Content-Type"], /multipart\/mixed/);
  assert.match(alert.headers.Subject, /^Needs you/);
  assert.equal(alert.attached, REPORT);
  assert.match(alert.body, /Check its figures/);
  w.setCell("Status", "Approved"); w.after(MINUTES);
  assert.match(w.toCustomer()[1].body, /around 30% of delays/);
  assert.equal(w.toCustomer()[1].threadId, w.toCustomer()[0].threadId);
  assert.equal(w.row().Status, "Waiting for customer");
});

test("the agent is created once and used again", () => {
  const w = research();
  w.save({ email: "other@customer.example" }); w.after(MINUTES);
  assert.equal(w.agentCalls.filter((c) => c.path === "/v1/agents").length, 1);
});

test("vague, cold and non-sales enquiries get the ordinary reply", () => {
  for (const decision of [{ research_pain_point: "" }, { lead_score: "cold" }, { category: "support" }, { requires_human_review: true }]) {
    const w = start();
    w.decision = { ...PROBLEM, ...decision };
    w.post();
    assert.equal(w.agentCalls.length, 0);
    assert.notEqual(w.row().Status, "Researching");
  }
});

test("research stops at the daily limit, or when it cannot start", () => {
  const w = start();
  w.set("Most research runs per day", 2); w.decision = PROBLEM;
  for (let i = 0; i < 4; i++) w.save({ email: `p${i}@customer.example` });
  w.after(MINUTES);
  assert.equal(started(w).length, 2);
  assert.equal(w.row(4).Status, "Waiting for customer");
  const down = start();
  down.failAgents = true; down.decision = PROBLEM; down.post();
  assert.equal(down.row().Status, "Waiting for customer");
});

test("a run that takes too long is stopped and handed to you", () => {
  const w = research();
  w.after(0.1);
  assert.equal(w.row().Status, "Needs you");
  assert.equal(w.agentCalls.find((c) => c.path.endsWith("/events")).body.events[0].type, "user.interrupt");
  assert.match(w.toOwner()[1].body, /did not produce a report/);
});

test("a run that hits its cap hands over what it has, marked as unchecked", () => {
  const w = research();
  w.session = { status: "idle", outcome_evaluations: [{ result: "running" }], usage: { list_cost: { amount: "301" } } };
  w.report = REPORT; w.after(MINUTES);
  assert.equal(w.row().Status, "Needs you");
  assert.match(w.toOwner()[1].body, /did not pass every check/);
});

test("asking to stop while research runs closes the enquiry", () => {
  const w = research();
  w.arrive({ body: "Please do not contact me." });
  finished(w);
  w.decision = { next_action: "close", reply_body: "" };
  w.after(MINUTES);
  assert.equal(w.row().Status, "Closed");
  assert.equal(w.toCustomer().length, 1);
});

test("the dashboard formulas point at the right columns", () => {
  const context = vm.createContext({});
  const load = (f) => fs.readFileSync(__dirname + "/" + f, "utf8");
  vm.runInContext(load("Code.gs") + load("Dashboard.gs") + "\nthis.rows = dashboardRows();", context);
  assert.equal(context.rows[4][1], '=COUNTIF(Enquiries!J2:J,"Needs you")');
  assert.match(context.rows[13][0], /Enquiries!A2:A,Enquiries!B2:B,Enquiries!D2:D,Enquiries!L2:L,Enquiries!J2:J,Enquiries!M2:M/);
  assert.ok(context.rows.every((r) => r.length === 10));
});
