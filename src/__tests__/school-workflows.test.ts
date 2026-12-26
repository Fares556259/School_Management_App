import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesTeacher, teachingAssignments, teacherDirectorySelect } from "../lib/teacherDirectory";
import { noticeWhere, parseNoticeClass } from "../lib/noticeScope";
import { attachmentInfo, downloadAttachment } from "../lib/attachment";
import { annualRegistrationPreview } from "../lib/studentCharges";

test("teacher rows, status counts and search share direct, lesson and published timetable associations", () => {
  const a = { id: 11, name: "A" }, b = { id: 12, name: "B" }, c = { id: 13, name: "C" };
  const rows = [
    { name: "Teacher", surname: "A", classes: [a], lessons: [{ class: c }], timetable: [
      { class: b, subject: { id: 2, name: "Physics" } }, { class: a }, { class: b },
    ] },
    { name: "Teacher", surname: "B", classes: [b], timetable: [{ class: a, isDraft: true }] },
    { name: "Teacher", surname: "C" },
  ];
  assert.deepEqual(teachingAssignments(rows[0]).classes, [a, b, c]);
  const ids = (key: string, search = "") => rows.filter(row => matchesTeacher(row, key, search)).map(row => row.surname);
  assert.deepEqual(ids("11"), ["A"]);
  assert.deepEqual(ids("12"), ["A", "B"]);
  assert.deepEqual(ids("13"), ["A"]);
  assert.deepEqual(ids("12", "physics"), ["A"]);
  assert.deepEqual(ids("unassigned"), ["C"]);
  assert.equal(ids("").length, 3);
});

test("directory select scopes each relationship, excludes secrets and withholds payroll outside admin", () => {
  for (const role of ["admin", "teacher", "parent", "student"]) {
    const select = teacherDirectorySelect("synthetic", role);
    assert.equal("password" in select, false);
    assert.equal("expoPushToken" in select, false);
    assert.equal("payments" in select, role === "admin");
    assert.equal("salary" in select, role === "admin");
    assert.equal(select.timetable.where.isDraft, false);
    assert.equal(select.timetable.where.schoolId, "synthetic");
    assert.equal(select.lessons.where.class.schoolId, "synthetic");
    assert.equal(select.classes.where.schoolId, "synthetic");
  }
});

test("notice audiences reject invalid and out-of-scope classes instead of falling back to school-wide", () => {
  const audience = { role: "parent", classIds: [7], studentIds: ["child"] };
  assert.equal(parseNoticeClass("7"), 7);
  assert.equal(parseNoticeClass(""), null);
  for (const key of ["0", "-1", "7A", "99", "9999999999"]) {
    const query = noticeWhere("school", audience, parseNoticeClass(key));
    assert.deepEqual(query, { schoolId: "school", id: { in: [] } });
  }
});

test("registration preview shows the school rate, defers future charges and respects disabled billing", () => {
  const cfg = { academicYear: "2026-2027", registrationFee: 62.125, registrationFeeEnabled: true, yearStart: new Date("2026-09-01"), halfBoundaryMonths: false };
  const now = new Date("2026-12-25T00:00:00Z");
  assert.equal(annualRegistrationPreview(null, now), null);
  assert.equal(annualRegistrationPreview({ ...cfg, registrationFeeEnabled: false }, now), null);
  assert.equal(annualRegistrationPreview(cfg, new Date("2026-08-01"))?.dueNow, false);
  assert.equal(annualRegistrationPreview(cfg, now)?.dueNow, true);
  assert.equal(annualRegistrationPreview(cfg, now)?.amount, 62.125);
});

test("resource previews identify images, PDFs and office documents even with signed URLs", () => {
  assert.equal(attachmentInfo("https://example.test/a.jpg?sig=test")?.kind, "image");
  assert.equal(attachmentInfo("/docs/f.PDF#page=1")?.kind, "pdf");
  assert.equal(attachmentInfo("/docs/lesson.XLSX?type=.jpg")?.kind, "document");
  assert.equal(attachmentInfo("/docs/without-extension")?.kind, "document");
  for (const url of ["", "//fake.test/a.jpg", "javascript:alert(1)", "data:text/html,x"]) assert.equal(attachmentInfo(url), null);
});

test("failed or denied downloads cannot be saved as successful attachments", async t => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response("spreadsheet"));
  const file = await downloadAttachment("/demo/File%20one.xlsx?signature=ignored");
  assert.equal(file.name, "File one.xlsx");
  assert.equal(await file.blob.text(), "spreadsheet");
  for (const status of [403, 404, 500]) {
    fetchMock.mock.mockImplementation(async () => new Response("error", { status }));
    await assert.rejects(downloadAttachment("/missing.xlsx"), /unavailable-attachment/);
  }
  fetchMock.mock.mockImplementation(async () => new Response("<html>", { headers: { "Content-Type": "text/html" } }));
  await assert.rejects(downloadAttachment("/login.xlsx"), /invalid-attachment/);
  fetchMock.mock.mockImplementation(async () => { throw new Error("offline"); });
  await assert.rejects(downloadAttachment("/missing.xlsx"), /offline/);
});
