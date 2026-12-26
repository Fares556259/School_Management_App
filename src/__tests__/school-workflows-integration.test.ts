import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import prisma from "../lib/prisma";
import { Prisma } from "@prisma/client";
import * as identifiers from "../lib/studentIdentifier";
import * as charges from "../lib/studentCharges";
import { schoolDate } from "../lib/agent/dataAccuracy";
import { validEnrollmentSchedule } from "../lib/studentTuitionSchedule";
import { getUserAvatar } from "../lib/avatar";
import { noticeWhere } from "../lib/noticeScope";
import { teacherDirectorySelect, matchesTeacher } from "../lib/teacherDirectory";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/invalid");
assert(["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.endsWith("_test"),
  "Run only in an isolated PostgreSQL test database on localhost.");
after(() => prisma.$disconnect());

// Use real server action code and database transactions. Authentication, Next runtime
// and audit delivery are isolated. No notification service is available in this test.
function profileActions(schoolId: string, source = "src/lib/crudActions.ts") {
  const modules: Record<string, unknown> = {
    "@/utils/supabase/server": { getAuthenticatedUser: async () => ({ id: "synthetic" }) },
    "./subjectConstants": {}, "./assignmentLessons": {},
    "@/lib/mobileAuth": {}, "@/lib/studentProfile": { getStudentAdminSchool: async () => schoolId },
    "@/lib/studentCharges": charges, "node:crypto": { randomUUID },
    "next/server": { NextResponse: { json: (data: unknown) => data } },
    "@/lib/prisma": { __esModule: true, default: prisma },
    "./studentProfile": { getStudentAdminSchool: async () => schoolId, ...identifiers },
    "./studentIdentifier": identifiers, "./studentCharges": charges,
    "./studentTuitionSchedule": { validEnrollmentSchedule },
    "@/lib/agent/dataAccuracy": { schoolDate }, "@/lib/expenseAmount": {},
    "@prisma/client": { Prisma }, bcryptjs: {}, "./temporaryPassword": {},
    "next/cache": { revalidatePath() {} }, "@/lib/cache": { invalidateTenantTags() {} },
    "@/lib/audit": { createAuditLog: async () => {} }, "./notifications": {},
  };
  const actions: any = {};
  const code = ts.transpileModule(fs.readFileSync(source, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(code, {
    exports: actions, crypto: { randomUUID }, Date, Error,
    require: (name: string) => { assert(name in modules, "Unexpected dependency " + name); return modules[name]; },
  });
  return actions;
}

test("creating and editing a parent leaves an unspecified avatar neutral and preserves an existing photo", async () => {
  const schoolId = "parent-" + randomUUID();
  const actions = profileActions(schoolId);
  await prisma.school.create({ data: { id: schoolId, subdomain: schoolId, name: "Synthetic only", updatedAt: new Date() } });
  try {
    const result = await actions.createParent({ username: schoolId, name: "Test", surname: "Parent", phone: "00001347" });
    assert.equal(result.success, true, result.error);
    const read = () => prisma.parent.findFirstOrThrow({ where: { schoolId } });
    const parent = await read();
    assert.equal(parent.img, null);
    assert.equal(getUserAvatar(parent.img, "parent"), "/noAvatar.png");
    assert.equal((await actions.updateParent(parent.id, { address: "Synthetic" })).success, true);
    assert.equal((await read()).img, null);
    const photo = "/example.png";
    assert.equal((await actions.updateParent(parent.id, { img: photo })).success, true);
    assert.equal((await actions.updateParent(parent.id, { address: "New address" })).success, true);
    assert.equal((await read()).img, photo);
  } finally {
    await prisma.parent.deleteMany({ where: { schoolId } });
    await prisma.school.delete({ where: { id: schoolId } });
  }
});

test("student birthday, annual registration, directory and notice audiences survive independent reads", async () => {
  const schoolId = "workflow-" + randomUUID();
  const teacherId = "instructor-" + randomUUID();
  const actions = profileActions(schoolId);
  await prisma.school.create({ data: { id: schoolId, subdomain: schoolId, name: "Synthetic only", updatedAt: new Date() } });
  try {
    const institution = await prisma.institution.create({ data: {
      schoolId, academicYear: "2020-2021", registrationFeeEnabled: true, registrationFee: 43.125,
      yearStart: new Date("2020-09-01"), yearEnd: new Date("2021-06-30"),
    } });
    const level = await prisma.level.create({ data: { schoolId, level: 1, tuitionFee: 80 } });
    const teacher = await prisma.teacher.create({ data: {
      schoolId, id: teacherId, username: teacherId, name: "Test", surname: "Instructor", address: "", bloodType: "",
    } });
    const first = await prisma.class.create({ data: { schoolId, name: "A", levelId: level.id, capacity: 20, supervisorId: teacher.id } });
    const second = await prisma.class.create({ data: { schoolId, name: "B", levelId: level.id, capacity: 20 } });
    await prisma.timetableSlot.create({ data: {
      schoolId, classId: second.id, teacherId, startTime: "08:00", endTime: "09:00", day: "MONDAY", slotNumber: 1,
    } });
    const directory = await prisma.teacher.findMany({ where: { schoolId }, select: teacherDirectorySelect(schoolId, "teacher") });
    assert.equal(directory.length, 1);
    assert.equal("payments" in directory[0], false);
    assert.equal("password" in directory[0], false);
    assert(matchesTeacher(directory[0], String(first.id), ""));
    assert(matchesTeacher(directory[0], String(second.id), ""));
    const registration = charges.annualRegistrationPreview(institution);
    const draft = { name: "Synthetic", surname: "Student", username: randomUUID(), sex: "FEMALE",
      classId: first.id, birthday: "", registration };
    const stale = await actions.createStudent({ ...draft, registration: { ...registration, amount: 0 } });
    assert.equal(stale.success, false);
    assert.equal(await prisma.student.count({ where: { schoolId } }), 0, "A changed fee rolls back enrollment");
    const result = await actions.createStudent(draft);
    assert.equal(result.success, true, result.error);
    const reload = () => prisma.student.findFirstOrThrow({ where: { schoolId, username: draft.username } });
    const student = await reload();
    assert.equal(student.birthday, null);
    assert.equal((await actions.updateStudent(student.id, { address: "synthetic" })).success, true);
    const edited = await reload();
    assert.equal(edited.address, "synthetic");
    assert.equal(edited.birthday, null);
    const bills = await prisma.studentCharge.findMany({ where: { schoolId, studentId: student.id } });
    assert.equal(bills.length, 1);
    assert.equal(bills[0].kind, "REGISTRATION");
    assert.equal(bills[0].amount, registration?.amount);
    assert.equal(await prisma.studentServiceAssignment.count({ where: { schoolId } }), 0);
    const route = profileActions(schoolId, "src/app/api/admin/student-charges/route.ts");
    const send = (body: object) => route.POST({ headers: new Headers(), json: async () => body });
    const collect = { action: "collect", chargeId: bills[0].id, idempotencyKey: randomUUID() };
    for (const amount of [-1, 0, 0.0009, 43.126]) {
      assert.equal((await send({ ...collect, amount })).success, false);
    }
    assert.equal((await send({ ...collect, amount: 2.345 })).success, true);
    assert.equal((await send({ ...collect, amount: 2.345 })).success, true);
    assert.equal((await send({ ...collect, amount: 40.781, idempotencyKey: randomUUID() })).success, false);
    const balance = await prisma.studentCharge.findUniqueOrThrow({ where: { id: bills[0].id } });
    assert.equal(balance.paidAmount, 2.345);
    assert.equal(await prisma.studentChargePayment.count({ where: { schoolId } }), 1);

    const service = { action: "assign", studentId: student.id, kind: "TRANSPORT",
      active: true, monthlyFee: 30, startPeriod: charges.chargeCalendar(institution).academicYear.slice(0, 4) + "-09" };
    for (const [discountType, discountValue] of [["FIXED", 31], ["PERCENT", 101], ["PERCENT", -2], ["FIXED", 1.0005]]) {
      assert.equal((await send({ ...service, discountType, discountValue })).success, false);
    }
    assert.equal(await prisma.studentServiceAssignment.count({ where: { schoolId } }), 0);
    const valid = await send({ ...service, discountType: "PERCENT", discountValue: 12.5 });
    assert.equal(valid.success, true, valid.error);
    const reduced = await prisma.studentServiceAssignment.findFirstOrThrow({ where: { schoolId } });
    assert.equal(charges.discountedServiceAmount(reduced.monthlyFee, reduced.discountType, reduced.discountValue), 26.25);
    const charged = await prisma.studentCharge.findFirstOrThrow({ where: { schoolId, kind: "TRANSPORT" } });
    assert.equal(charged.amount, 26.25);

    const wrongClass = await actions.createNotice({
      title: "synthetic", message: "synthetic", important: false, classId: second.id, targetStudentId: student.id,
    });
    assert.equal(wrongClass.success, false);
    assert.equal(await prisma.notice.count({ where: { schoolId } }), 0);
    const notices = [
      { title: "all", classId: null },
      { title: "first", classId: first.id },
      { title: "second", classId: second.id },
      { title: "individual", classId: first.id, targetStudentId: student.id },
    ];
    await prisma.notice.createMany({ data: notices.map(n => ({ ...n, schoolId, message: "synthetic" })) });
    const visible = async (role: string, ids: string[], filter: number, search?: string) => (await prisma.notice.findMany({
      where: noticeWhere(schoolId, { role, classIds: [first.id], studentIds: ids }, filter, search),
      select: { title: true }, orderBy: { title: "asc" },
    })).map(n => n.title);
    assert.deepEqual(await visible("admin", [], first.id), ["all", "first", "individual"]);
    assert.deepEqual(await visible("teacher", [], first.id), ["all", "first"]);
    assert.deepEqual(await visible("parent", [student.id], first.id), ["all", "first", "individual"]);
    assert.deepEqual(await visible("parent", [], first.id, "first"), ["first"]);
    assert.deepEqual(await visible("parent", [student.id], second.id), []);
  } finally {
    await prisma.$transaction([
      prisma.notice.deleteMany({ where: { schoolId } }),
      prisma.auditLog.deleteMany({ where: { schoolId } }),
      prisma.income.deleteMany({ where: { schoolId } }),
      prisma.studentChargePayment.deleteMany({ where: { schoolId } }),
      prisma.studentCharge.deleteMany({ where: { schoolId } }),
      prisma.studentServiceAssignment.deleteMany({ where: { schoolId } }),
      prisma.student.deleteMany({ where: { schoolId } }),
      prisma.timetableSlot.deleteMany({ where: { schoolId } }),
      prisma.class.deleteMany({ where: { schoolId } }),
      prisma.teacher.deleteMany({ where: { schoolId } }),
      prisma.level.deleteMany({ where: { schoolId } }),
      prisma.institution.deleteMany({ where: { schoolId } }),
      prisma.school.delete({ where: { id: schoolId } }),
    ]);
  }
});
