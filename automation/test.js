// Runs Code.gs against fake Google services. Nothing is sent. Run: node --test automation/test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const OWNER = "owner@test.example";
const CUSTOMER = "rohan@customer.example";

function start(now = "2026-12-22T06:00:00Z") { // Tuesday, 11:30 in India
  const world = { now: new Date(now).getTime(), sent: [], extra: [], props: {}, sheets: {}, failSend: false };

  class Clock extends Date { constructor(...a) { super(...(a.length ? a : [world.now])); } static now() { return world.now; } }
  const cell = (v) => (typeof v === "string" && v.startsWith("'") ? v.slice(1) : v);
  const sheet = (name) => {
    const rows = [];
    const s = {
      rows, setName(n) { delete world.sheets[name]; world.sheets[n] = s; return s; },
      appendRow: (r) => rows.push(r.map((v) => {
        assert.ok(!(typeof v === "string" && v.startsWith("=")), "formula written to sheet");
        return cell(v);
      })),
      setFrozenRows() {}, getLastRow: () => rows.length,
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
    return { headers, body: Buffer.from(body, "base64").toString() };
  };
  const context = vm.createContext({
    Date: Clock, console: { log() {}, error() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => world.props[k] ?? null, setProperty: (k, v) => { world.props[k] = v; } }) },
    SpreadsheetApp: { create: () => book, openById: () => book, flush() {} },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyHours: () => ({ create() {} }) }) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }) },
    Utilities: {
      Charset: { UTF_8: "utf8" },
      base64Encode: (t) => Buffer.from(t).toString("base64"), base64EncodeWebSafe: (t) => Buffer.from(t).toString("base64url"),
      formatDate: (d, tz, f) => {
        const local = new Date(d.getTime() + 5.5 * 3600e3);
        return { u: String(local.getUTCDay() || 7), H: String(local.getUTCHours()), "yyyy-MM-dd": local.toISOString().slice(0, 10),
          EEEE: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][local.getUTCDay()] }[f];
      },
    },
    Gmail: { Users: {
      getProfile: () => ({ emailAddress: OWNER }),
      Messages: {
        send: ({ raw, threadId }) => {
          if (world.failSend) throw new Error("quota");
          const id = "m" + (world.sent.length + 1);
          const mail = { id, threadId: threadId || "t" + id, ...decode(raw) };
          world.sent.push(mail);
          return { id, threadId: mail.threadId };
        },
        get: (me, id) => ({ payload: { headers: [{ name: "Message-ID", value: `<${id}@mail>` }] } }),
        list: () => ({ messages: world.extra }),
      },
      Threads: { get: (me, id) => ({ messages: [...world.sent, ...world.extra].filter((m) => m.threadId === id)
        .map((m) => ({ labelIds: m.labelIds, payload: { headers: [{ value: m.from || OWNER }] } })) }) },
    } },
  });
  vm.runInContext(fs.readFileSync(__dirname + "/Code.gs", "utf8"), context);
  context.setUp();

  world.set = (name, value) => { world.sheets.Settings.rows.find((r) => r[0] === name)[1] = value; };
  world.post = (data) => context.doPost({ postData: { contents: JSON.stringify({ name: "rohan mehta", email: CUSTOMER, message: "Our order process has delays.", ...data }) } });
  world.row = (i = 1) => Object.fromEntries(world.sheets.Enquiries.rows[0].map((n, c) => [n, world.sheets.Enquiries.rows[i][c]]));
  world.after = (days) => { world.now += days * 864e5; context.sendDueEmails(); };
  world.toCustomer = () => world.sent.filter((m) => m.headers.To === CUSTOMER);
  world.context = context;
  return world;
}
const live = (now) => { const w = start(now); w.set("Send to real customers", "Yes"); return w; };

test("until it is switched on, only the owner is emailed", () => {
  const w = start();
  assert.deepEqual(w.post(), { ok: true });
  w.after(3); w.after(7);
  assert.equal(w.sent.length, 4); // alert, welcome and two follow-ups
  assert.ok(w.sent.every((m) => m.headers.To === OWNER));
  assert.match(w.sent[1].headers.Subject, /^\[TEST\]/);
});

test("a test enquiry stays a test after going live", () => {
  const w = start();
  w.post(); w.set("Send to real customers", "Yes"); w.after(3);
  assert.equal(w.sent.length, 3);
  assert.equal(w.toCustomer().length, 0);
});

test("a live enquiry gets a personal welcome and the owner gets the message", () => {
  const w = live();
  w.post();
  const [alert, welcome] = w.sent;
  assert.equal(alert.headers.To, OWNER);
  assert.equal(alert.headers["Reply-To"], CUSTOMER);
  assert.match(alert.body, /Our order process has delays/);
  assert.equal(welcome.headers.To, CUSTOMER);
  assert.match(welcome.body, /^Hi Rohan,/);
  assert.match(welcome.body, /about your operations/);
  assert.doesNotMatch(welcome.body, /order process has delays|TEST|undefined/);
});

test("two follow-ups in the same conversation, then it finishes", () => {
  const w = live();
  w.post(); w.after(1);
  assert.equal(w.toCustomer().length, 1);
  w.after(2); w.after(7); w.after(30);
  const mails = w.toCustomer();
  assert.equal(mails.length, 3);
  assert.equal(new Set(mails.map((m) => m.threadId)).size, 1);
  assert.equal(new Set(mails.map((m) => m.headers.Subject)).size, 1);
  assert.equal(mails[1].headers["In-Reply-To"], "<m2@mail>");
  assert.match(mails[1].body, /on Tuesday/);
  assert.equal(w.row().Status, "Finished");
});

for (const [name, message, status] of [
  ["a reply in the conversation", { threadId: "tm2", from: CUSTOMER }, "In conversation"],
  ["an email in another conversation", { threadId: "other", from: OWNER }, "In conversation"],
  ["a bounce", { threadId: "tm2", from: "mailer-daemon@googlemail.com" }, "Address bounced"],
]) {
  test(`${name} stops the follow-ups`, () => {
    const w = live();
    w.post(); w.extra.push(message); w.after(3);
    assert.equal(w.toCustomer().length, 1);
    assert.equal(w.row().Status, status);
  });
}

test("the owner can stop a sequence in the sheet, or turn follow-ups off", () => {
  const w = live();
  w.post(); w.sheets.Enquiries.rows[1][5] = "Stop"; w.after(3);
  assert.equal(w.toCustomer().length, 1);
  const off = live();
  off.set("Follow up if no reply", "No"); off.post(); off.after(3);
  assert.equal(off.toCustomer().length, 1);
});

test("switching back to No pauses follow-ups to real customers", () => {
  const w = live();
  w.post(); w.set("Send to real customers", "No"); w.after(3);
  assert.equal(w.sent.length, 2);
  w.set("Send to real customers", "Yes"); w.after(0.01);
  assert.equal(w.toCustomer().length, 2);
});

test("follow-ups wait for office hours on weekdays", () => {
  const w = live("2026-12-23T06:00:00Z"); // Wednesday, so three days later is Saturday
  w.post(); w.after(3);
  assert.equal(w.toCustomer().length, 1);
  w.after(2);
  assert.equal(w.toCustomer().length, 2);
});

test("writing twice gives one welcome and hands over to the owner", () => {
  const w = live();
  w.post(); w.post({ message: "One more thing" }); w.after(3);
  assert.equal(w.toCustomer().length, 1);
  assert.equal(w.row(1).Status, "Wrote again");
  assert.equal(w.row(2).Status, "Repeat enquiry");
});

test("a failed send keeps the enquiry, retries, then gives up", () => {
  const w = live();
  w.failSend = true;
  assert.deepEqual(w.post(), { ok: true });
  assert.equal(w.row().Status, "Active");
  w.failSend = false; w.after(0.05);
  assert.equal(w.toCustomer().length, 1);
  const bad = live();
  bad.failSend = true; bad.post(); bad.after(0.05); bad.after(0.05); bad.after(0.05);
  assert.equal(bad.row().Status, "Could not send");
});

test("bad input, bots and floods do not send email", () => {
  const w = live();
  for (const email of ["nope", "a@b.example,c@d.example", "a@b.example\nBcc: c@d.example", ""]) assert.equal(w.post({ email }).ok, false);
  assert.deepEqual(w.post({ company_url: "x" }), { ok: true });
  assert.equal(w.sent.length, 0);
  let refused = 0;
  for (let i = 0; i < 200; i++) if (!w.post({ email: `p${i}@customer.example` }).ok) refused++;
  assert.equal(refused, 50);
  assert.equal(w.sent.length, 80); // 40 alerts and 40 welcomes
});

test("hostile text cannot become a formula, a header or part of the welcome", () => {
  const w = live();
  w.post({ name: "=cmd\r\nBcc: x@y.example", message: "=IMPORTXML(1)" });
  assert.equal(w.sent[1].headers.Bcc, undefined);
  assert.match(w.sent[1].body, /^Hi there,/);
});

test("greeting names", () => {
  const { greetingName } = start().context;
  for (const [name, want] of [["Dr. Rao", "Dr. Rao"], ["ananya iyer", "Ananya"], ["प्रिया नायर", "प्रिया"], ["O'Brien", "O'Brien"], ["www.spam.example", "there"]]) {
    assert.equal(greetingName(name), want);
  }
});

test("the preview sends three emails to the owner only", () => {
  const w = live();
  w.context.previewEmails();
  assert.deepEqual(w.sent.map((m) => m.headers.To), [OWNER, OWNER, OWNER]);
  if (process.env.SHOW) w.sent.forEach((m) => console.log(m.headers.Subject + "\n\n" + m.body + "\n\n==========\n"));
});
