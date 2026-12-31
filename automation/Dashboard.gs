/**
 * Adds a "Dashboard" tab to the enquiries sheet. Run buildDashboard once; the figures then update by themselves.
 * Safe to run again: it redraws that tab and touches nothing else.
 */
function buildDashboard() {
  const book = openBook();
  const sheet = book.getSheetByName("Dashboard") || book.insertSheet("Dashboard");
  const rows = dashboardRows();
  sheet.clear();
  sheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sheet.setColumnWidths(1, rows[0].length, 160);
  sheet.getRange("A1").setFontSize(16).setFontWeight("bold");
  ["A3:J3", "A12:F13"].forEach((a1) => sheet.getRange(a1).setFontWeight("bold"));
  sheet.getRange("A14:A").setNumberFormat("d mmm yyyy, h:mm");
}

/** The tab's cells. Column letters come from COLUMNS, so reordering the columns cannot break the formulas. */
function dashboardRows() {
  const letter = (name) => {
    const i = COLUMNS.indexOf(name);
    return (i < 26 ? "" : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + (i % 26));
  };
  const all = (name) => "Enquiries!" + letter(name) + "2:" + letter(name);
  const count = (name, value) => `=COUNTIF(${all(name)},"${value}")`;
  const breakdown = (name, title) =>
    `=IFERROR(QUERY(${all(name)},"select ${letter(name)}, count(${letter(name)}) where ${letter(name)} is not null ` +
    `group by ${letter(name)} label ${letter(name)} '${title}', count(${letter(name)}) 'Enquiries'",0),"No enquiries yet")`;
  const waiting = [STATUS.NEEDS_YOU, STATUS.FAILED].map((s) => `(${all("Status")}="${s}")`).join("+");

  const rows = Array.from({ length: 14 }, () => Array(10).fill(""));
  rows[0][0] = "Website enquiries dashboard";
  [["Total enquiries", `=COUNTA(${all("Email")})`],
    ["Last 7 days", `=COUNTIF(${all("Received")},">="&(TODAY()-6))`],
    ["Needs you", count("Status", STATUS.NEEDS_YOU)],
    ["Waiting for customer", count("Status", STATUS.WAITING)],
    ["Researching", count("Status", STATUS.RESEARCHING)],
    ["Hot leads", count("Lead score", "hot")],
    ["Emails sent to customers", `=SUM(${all("Replies sent")})+SUM(${all("Follow-ups sent")})`],
  ].forEach(([label, formula], i) => { rows[2 + i][0] = label; rows[2 + i][1] = formula; });
  rows[2][3] = breakdown("Status", "Status");
  rows[2][5] = breakdown("Category", "Category");
  rows[2][7] = breakdown("Lead score", "Lead score");
  rows[11][0] = "To handle now";
  ["Received", "Name", "Company", "Lead score", "Status", "Next action"].forEach((name, i) => { rows[12][i] = name; });
  rows[13][0] = `=IFERROR(SORT(FILTER({${["Received", "Name", "Company", "Lead score", "Status", "Next action"].map(all).join(",")}},` +
    `${waiting}),1,FALSE),"Nothing waiting")`;
  return rows;
}
