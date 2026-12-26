"use server";

import { amountHint, parseExpenseAmount } from "@/lib/expenseAmount";
import { schoolDate } from "@/lib/agent/dataAccuracy";
import { getAuthenticatedUser } from "@/utils/supabase/server";
import { DEFAULT_SUBJECTS } from "./subjectConstants";
import { getAssignmentAccess, resolveAssignmentLesson } from "./assignmentLessons";


import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { invalidateTenantTags } from "@/lib/cache";
import { createAuditLog } from "@/lib/audit";
import { createAssignmentNotification, createResourceNotification } from "./notifications";
import { UserSex, type Prisma } from "@prisma/client";
import { withUniqueStudentIdentifiers } from "./studentIdentifier";
import { getStudentAdminSchool, normalizeStudentNationalId } from "./studentProfile";
import bcrypt from "bcryptjs";
import { generateTemporaryParentPassword } from "./temporaryPassword";
import { annualRegistrationPreview, ensureAnnualRegistration, syncStudentCharges } from './studentCharges';
import { validEnrollmentSchedule } from './studentTuitionSchedule';

// Runtime allowlists prevent caller-supplied tenant IDs and nested Prisma writes.
function editableFields(data: any, keys: string[]): any {
  return Object.fromEntries(keys.filter(key => data[key] !== undefined).map(key => [key, data[key]]));
}
async function requireSchoolRelation(model: 'class' | 'level' | 'teacher' | 'student' | 'parent' | 'subject' | 'room', id: any, schoolId: string) {
  if (id === undefined || id === null || id === '') return;
  const row = await (prisma[model] as any).findFirst({ where: { id, schoolId }, select: { id: true } });
  if (!row) throw new Error('Related record not found in this school.');
}

async function requireSchoolRelations(model: 'class' | 'parent' | 'subject' | 'teacher' | 'room', values: any[], schoolId: string) {
  const ids = Array.from(new Set(values.filter(id => id !== undefined && id !== null && id !== '')));
  if (!ids.length) return;
  const count = await (prisma[model] as any).count({ where: { id: { in: ids }, schoolId } });
  if (count !== ids.length) throw new Error('Related records not found in this school.');
}

// ===================== TEACHER =====================
export const createTeacher = async (data: {
  code?: string;
  username?: string;
  name: string;
  surname: string;
  phone?: string;
  address?: string;
  bloodType?: string;
  birthday?: string;
  sex?: "MALE" | "FEMALE" | null;
  salary?: number;
  hourlyRate?: number;
  hoursPerMonth?: number;
  img?: string;
  subjects?: number[];
  classes?: number[];
}) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const id = crypto.randomUUID();

    if (data.phone) {
      const cleanPhone = data.phone.replace(/[\s\-\.\+]/g, "").trim();
      const existingTeacher = await prisma.teacher.findFirst({
        where: {
          OR: [
            { phone: cleanPhone },
            ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
            ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
          ],
        },
        select: { id: true, name: true, surname: true, schoolId: true },
      });
      if (existingTeacher) {
        if (existingTeacher.schoolId === schoolId) {
          return {
            success: false,
            error: `Ce numéro de téléphone est déjà enregistré dans cette école (${existingTeacher.name} ${existingTeacher.surname}).`,
          };
        }
        return {
          success: false,
          error: "Ce numéro de téléphone existe déjà dans le système.",
        };
      }
    }

    // 2. Create Prisma Record
    await prisma.teacher.create({
      data: {
        schoolId,
        id: id,
        code: data.code || null,
        username: data.username || (data.name.toLowerCase() + data.surname.toLowerCase()).replace(/[^a-z0-9]/g, '') + Math.floor(Math.random() * 1000),
        name: data.name,
        surname: data.surname,
        phone: data.phone ? data.phone.replace(/[\s\-\.\+]/g, "").trim() : null,
        address: data.address || "",
        bloodType: data.bloodType || "Inconnu",
        birthday: data.birthday ? new Date(data.birthday) : null,
        sex: data.sex ?? null,
        salary: (data.hourlyRate && data.hoursPerMonth) ? data.hourlyRate * data.hoursPerMonth : (data.salary ?? null),
        hourlyRate: data.hourlyRate || null,
        hoursPerMonth: data.hoursPerMonth || null,
        img: data.img || (data.sex === "FEMALE" ? "/avatars/teacher_female.jpg" : "/avatars/teacher_male.jpg"),
        subjects: data.subjects ? { connect: data.subjects.map(sId => ({ id: sId, schoolId })) } : undefined,
        classes: data.classes ? { connect: data.classes.map(cId => ({ id: cId, schoolId })) } : undefined,
      },
    });
    await createAuditLog({
      action: "CREATE_TEACHER",
      entityType: "Teacher",
      entityId: id,
      description: `Enrolled new teacher: ${data.name} ${data.surname} (${data.username})`,
    });
    invalidateTenantTags(schoolId, 'teachers', 'dashboard');
    revalidatePath("/list/teachers");
    return { success: true };
  } catch (err: any) {
    if (err?.code === "P2002" || err?.message?.includes("Unique constraint")) {
      return { success: false, error: "Ce numéro de téléphone existe déjà dans le système." };
    }
    console.error("createTeacher error:", err);
    return { success: false, error: err?.message || "Failed to create teacher." };
  }
};

export const bulkCreateTeachers = async (teachers: any[]) => {
  try {
    const schoolId = await getStudentAdminSchool();
    if (!teachers || teachers.length === 0) return { success: true };

    const teachersToCreate = teachers.map((t) => ({
      schoolId,
      id: crypto.randomUUID(),
      username: t.username,
      name: t.name,
      surname: t.surname,
      phone: t.phone || null,
      address: t.address || "Unknown",
      bloodType: t.bloodType || "O+",
      birthday: t.birthday ? new Date(t.birthday) : null,
      sex: t.sex === "MALE" || t.sex === "FEMALE" ? t.sex as UserSex : null,
      salary: t.salary ?? null,
      img: t.img || null,
    }));

    await prisma.teacher.createMany({
      data: teachersToCreate,
      skipDuplicates: true,
    });

    await createAuditLog({
      action: "BULK_CREATE_TEACHER",
      entityType: "Teacher",
      entityId: null,
      description: `Bulk enrolled ${teachersToCreate.length} teacher(s)`,
    });

    invalidateTenantTags(schoolId, 'teachers', 'dashboard', 'classes');
    revalidatePath("/list/teachers");
    return { success: true };
  } catch (err: any) {
    console.error("bulkCreateTeachers error:", err);
    return { success: false, error: err?.message || "Failed to bulk create teachers." };
  }
};

export const updateTeacher = async (
  id: string,
  data: Partial<{
    code: string;
    username: string;
    name: string;
    surname: string;
    phone: string;
    address: string;
    bloodType: string;
    birthday: string;
    sex: "MALE" | "FEMALE";
    salary: number;
    hourlyRate: number;
    hoursPerMonth: number;
    img: string | null;
    subjects: number[];
    classes: number[];
  }>
) => {
  try {
    const schoolId = await getStudentAdminSchool();
    data = editableFields(data, ['code', 'username', 'name', 'surname', 'phone', 'address', 'bloodType', 'birthday', 'sex', 'salary', 'hourlyRate', 'hoursPerMonth', 'img', 'subjects', 'classes']);
    const cleanPhone = data.phone ? data.phone.replace(/[\s\-\.\+]/g, "").trim() : undefined;

    if (cleanPhone) {
      const existingTeacher = await prisma.teacher.findFirst({
        where: {
          OR: [
            { phone: cleanPhone },
            ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
            ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
          ],
          id: { not: id },
        },
        select: { id: true, name: true, surname: true, schoolId: true },
      });
      if (existingTeacher) {
        if (existingTeacher.schoolId === schoolId) {
          return {
            success: false,
            error: `Ce numéro de téléphone est déjà enregistré dans cette école (${existingTeacher.name} ${existingTeacher.surname}).`,
          };
        }
        return {
          success: false,
          error: "Ce numéro de téléphone existe déjà dans le système.",
        };
      }
    }

    const updateData: any = {
      ...data,
      phone: cleanPhone !== undefined ? cleanPhone : data.phone,
      birthday: data.birthday ? new Date(data.birthday) : undefined,
    };

    // Auto-compute salary from hourly fields
    if (data.hourlyRate !== undefined && data.hoursPerMonth !== undefined) {
      updateData.salary = data.hourlyRate * data.hoursPerMonth;
    }
    
    if (data.subjects !== undefined) {
      updateData.subjects = { set: data.subjects.map(sId => ({ id: sId, schoolId })) };
    }
    if (data.classes !== undefined) {
      updateData.classes = { set: data.classes.map(cId => ({ id: cId, schoolId })) };
    }

    await prisma.teacher.update({
      where: { id, schoolId },
      data: updateData,
    });
    await createAuditLog({
      action: "UPDATE_TEACHER",
      entityType: "Teacher",
      entityId: id,
      description: `Updated teacher profile: ${id}`,
    });
    invalidateTenantTags(schoolId, 'teachers', 'dashboard');
    revalidatePath("/list/teachers");
    revalidatePath(`/list/teachers/${id}`);
    return { success: true };
  } catch (err: any) {
    if (err?.code === "P2002" || err?.message?.includes("Unique constraint")) {
      return { success: false, error: "Ce numéro de téléphone existe déjà dans le système." };
    }
    console.error("updateTeacher error:", err);
    return { success: false, error: err?.message || "Failed to update teacher." };
  }
};

export const deleteTeacher = async (id: string) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const teacher = await prisma.teacher.findUnique({ where: { id, schoolId } });
    await prisma.teacher.delete({ where: { id, schoolId } });
    await createAuditLog({
      action: "DELETE_TEACHER",
      entityType: "Teacher",
      entityId: id,
      description: `Removed teacher: ${teacher?.name} ${teacher?.surname} (${teacher?.username})`,
    });
    invalidateTenantTags(schoolId, 'teachers', 'dashboard');
    revalidatePath("/list/teachers");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete teacher." };
  }
};

// ===================== STUDENT =====================
// Birthdays are calendar dates, never inferred from the school year or the student's grade.
function studentBirthday(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const day = value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Date de naissance invalide.");
  const parsed = new Date(day);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day || day > schoolDate(new Date())) {
    throw new Error("Date de naissance invalide.");
  }
  return parsed;
}

export const createStudent = async (data: {
  username?: string;
  name: string;
  surname: string;
  phone?: string;
  address?: string;
  bloodType?: string;
  birthday?: string | null;
  registration?: ReturnType<typeof annualRegistrationPreview>;
  sex: "MALE" | "FEMALE";
  parentId?: string | null;
  classId?: number | null | string;
  levelId?: number;
  customTuition?: number | null;
  tuitionOverrides?: Record<string, number>;
  nationalId?: string | null;
  img?: string | null;
}) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const nationalId = normalizeStudentNationalId(data.nationalId) ?? null;
    const birthday = studentBirthday(data.birthday);
    const tuitionOverrides = data.tuitionOverrides ?? {};
    if (!validEnrollmentSchedule(Object.entries(tuitionOverrides).map(([period, amount]) => ({ period, amount })))) {
      throw new Error('Invalid monthly tuition schedule.');
    }
    const id = crypto.randomUUID();

    // Auto-fetch levelId from class or resolve DB level PK
    const finalClassId = data.classId && data.classId !== "null" && data.classId !== "" ? Number(data.classId) : null;
    if (finalClassId !== null && (!Number.isSafeInteger(finalClassId) || finalClassId <= 0)) throw new Error("Invalid class.");

    const finalParentId = data.parentId && data.parentId !== "null" ? data.parentId : null;
    const [targetClass, parent] = await Promise.all([
      finalClassId ? prisma.class.findFirst({ where: { id: finalClassId, schoolId }, select: { levelId: true } }) : null,
      finalParentId ? prisma.parent.findFirst({ where: { id: finalParentId, schoolId }, select: { id: true } }) : null,
    ]);
    if (finalClassId && !targetClass) throw new Error("Class not found.");
    if (finalParentId && !parent) throw new Error("Parent not found.");

    let dbLevel = data.levelId
      ? await prisma.level.findFirst({ where: { id: data.levelId, schoolId } })
      : null;

    if (!dbLevel && data.levelId !== undefined && data.levelId !== null) {
      dbLevel = await prisma.level.findFirst({ where: { level: Number(data.levelId), schoolId } });
    }

    if (!dbLevel && finalClassId) {
      if (targetClass?.levelId) {
        dbLevel = await prisma.level.findFirst({ where: { id: targetClass.levelId, schoolId } });
      }
    }

    if (!dbLevel) {
      dbLevel = await prisma.level.findFirst({ where: { schoolId }, orderBy: { level: "asc" } });
    }

    const finalUsername = data.username || 
      `${data.name.toLowerCase()}.${data.surname.toLowerCase()}.${Math.floor(Math.random() * 1000)}`;

    await withUniqueStudentIdentifiers(schoolId, [{ nationalId }], async tx => {
      const now = new Date();
      const finalLevelId = dbLevel?.id ?? (await tx.level.create({
        data: { schoolId, level: 1, tuitionFee: 450 },
      })).id;
      await tx.student.create({
        data: {
          schoolId,
          id,
          username: finalUsername,
          name: data.name,
          surname: data.surname,
          phone: data.phone || null,
          address: data.address || "",
          bloodType: data.bloodType || "Inconnu",
          birthday,
          sex: data.sex,
          parentId: finalParentId,
          classId: finalClassId,
          levelId: finalLevelId,
          customTuition: data.customTuition ?? null,
          tuitionOverrides,
          nationalId,
          img: data.img || (data.sex === "FEMALE" ? "/avatars/student_female.jpg" : "/avatars/student_male.jpg"),
        },
      });
      await ensureAnnualRegistration(schoolId, id, now, tx, data.registration ?? null);
    });
    await createAuditLog({
      action: "CREATE_STUDENT",
      entityType: "Student",
      entityId: id,
      description: `Enrolled new student: ${data.name} ${data.surname} (${data.username})`,
    });
    invalidateTenantTags(schoolId, 'students', 'classes', 'dashboard');
    revalidatePath("/list/students");
    return { success: true };
  } catch (err: any) {
    console.error("[createStudent] Error:", err);
    return { success: false, error: err?.message || "Failed to create student." };
  }
};

export const bulkCreateStudents = async (students: any[]) => {
  try {
    const schoolId = await getStudentAdminSchool();
    if (!students || students.length === 0) return { success: true };
    await Promise.all([
      requireSchoolRelations('class', students.filter(s => s.classId && s.classId !== 'null').map(s => Number(s.classId)), schoolId),
      requireSchoolRelations('parent', students.map(s => s.parentId), schoolId),
    ]);

    const normalizedIds = students.map(s => normalizeStudentNationalId(s.nationalId == null ? null : String(s.nationalId)) ?? null);
    const createdCount = await withUniqueStudentIdentifiers(schoolId,
      normalizedIds.map(nationalId => ({ nationalId })), async tx => {
        // 0. Resolve school Level records: map pedagogical grade (0..6) to Level.id (DB primary key)
        const schoolLevels = await tx.level.findMany({
          where: { schoolId },
        });
        const gradeToDbLevelId = new Map<number, number>();
        schoolLevels.forEach((l) => gradeToDbLevelId.set(l.level, l.id));

        // Ensure any requested grade exists in this school
        const uniqueGrades = Array.from(
          new Set(students.map((s) => (s.levelId !== undefined && s.levelId !== null ? Number(s.levelId) : 1)))
        );
        for (const g of uniqueGrades) {
          if (!gradeToDbLevelId.has(g)) {
            const createdLvl = await tx.level.create({
              data: {
                schoolId,
                level: g,
                tuitionFee: 450,
              },
            });
            gradeToDbLevelId.set(g, createdLvl.id);
          }
        }

        const fallbackDbLevelId =
          gradeToDbLevelId.get(1) ||
          Array.from(gradeToDbLevelId.values())[0] ||
          (
            await tx.level.create({
              data: { schoolId, level: 1, tuitionFee: 450 },
            })
          ).id;

        // 1. Collect unique parent phone numbers needing lookup
        const phoneToParentIdMap = new Map<string, string>();
        const phonesToLookup = Array.from(
          new Set(
            students
              .filter((s) => !s.parentId && s.parentPhone)
              .map((s) => String(s.parentPhone).trim().replace(/\s+/g, ""))
              .filter(Boolean)
          )
        );

        // 2. Batch lookup existing parents by phone
        if (phonesToLookup.length > 0) {
          const existingParents = await tx.parent.findMany({
            where: { schoolId, phone: { in: phonesToLookup } },
            select: { id: true, phone: true },
          });
          for (const p of existingParents) {
            phoneToParentIdMap.set(p.phone, p.id);
          }
        }

        // 3. Prepare any missing parents to create in batch
        const parentsToCreate: any[] = [];
        for (const s of students) {
          if (!s.parentId && s.parentPhone) {
            const cleanPhone = String(s.parentPhone).trim().replace(/\s+/g, "");
            if (cleanPhone && !phoneToParentIdMap.has(cleanPhone)) {
              const newParentId = crypto.randomUUID();
              const baseUser = (s.parentName || "parent").toLowerCase().replace(/[^a-z0-9]/g, "") || "parent";
              const randomSuffix = Math.floor(1000 + Math.random() * 9000);
              const uniqueUsername = `${baseUser}${randomSuffix}_${Date.now().toString(36).slice(-4)}`;
          
              parentsToCreate.push({
                schoolId,
                id: newParentId,
                username: uniqueUsername,
                name: s.parentName || "Parent",
                surname: s.parentSurname || s.surname || "Unknown",
                phone: cleanPhone,
                address: s.address || "Unknown",
              });
              phoneToParentIdMap.set(cleanPhone, newParentId);
            }
          }
        }

        // 4. Validate and construct student records with guaranteed uniqueness
        const seenUsernames = new Set<string>();
        const seenPhones = new Set<string>();

        const studentsToCreate = students.map((s, idx) => {
          let parentId = s.parentId || null;
          if (!parentId && s.parentPhone) {
            const cleanPhone = String(s.parentPhone).trim().replace(/\s+/g, "");
            parentId = phoneToParentIdMap.get(cleanPhone) || null;
          }

          const rawNationalId = normalizedIds[idx];

          const baseUser =
            ((s.name || "student") + "." + (s.surname || "")).toLowerCase().replace(/[^a-z0-9]/g, "") ||
            "student";
          const randomSuffix = Math.floor(1000 + Math.random() * 9000);

          let username = s.username || (rawNationalId ? `std_${rawNationalId}` : `${baseUser}_${randomSuffix}`);
          if (seenUsernames.has(username)) {
            username = `${username}_${idx}_${Math.floor(100 + Math.random() * 900)}`;
          }
          seenUsernames.add(username);

          let cleanStudentPhone = s.phone && String(s.phone).trim() ? String(s.phone).trim() : null;
          if (cleanStudentPhone && seenPhones.has(cleanStudentPhone)) {
            cleanStudentPhone = null;
          }
          if (cleanStudentPhone) seenPhones.add(cleanStudentPhone);

          const requestedGrade = s.levelId !== undefined && s.levelId !== null ? Number(s.levelId) : 1;
          const finalLevelId = gradeToDbLevelId.get(requestedGrade) || fallbackDbLevelId;

          return {
            schoolId,
            id: crypto.randomUUID(),
            username,
            name: s.name || "Élève",
            surname: s.surname || "",
            phone: cleanStudentPhone,
            address: s.address || "Tunis",
            bloodType: s.bloodType || "O+",
            birthday: studentBirthday(s.birthday),
            sex: s.sex === "FEMALE" ? UserSex.FEMALE : UserSex.MALE,
            parentId,
            classId: s.classId && s.classId !== "null" ? Number(s.classId) : null,
            levelId: finalLevelId,
            nationalId: rawNationalId,
          };
        });

        // 5. Write only after the school-scoped identifier check, in the same transaction
        if (parentsToCreate.length > 0) {
          await tx.parent.createMany({
            data: parentsToCreate,
            skipDuplicates: true,
          });
        }

        const CHUNK_SIZE = 100;
        for (let i = 0; i < studentsToCreate.length; i += CHUNK_SIZE) {
          const chunk = studentsToCreate.slice(i, i + CHUNK_SIZE);
          await tx.student.createMany({
            data: chunk,
            skipDuplicates: true,
          });
        }

      return studentsToCreate.length;
    });

    // 6. Single consolidated audit log
    await createAuditLog({
      action: "BULK_CREATE_STUDENT",
      entityType: "Student",
      entityId: null,
      description: `Bulk enrolled ${createdCount} student(s)`,
    });
    await syncStudentCharges(schoolId).catch(error=>console.warn('[Enrollment] Registration billing will retry during daily sync',error));

    invalidateTenantTags(schoolId, 'students', 'classes', 'dashboard', 'parents');
    revalidatePath("/list/students");
    return { success: true };
  } catch (err: any) {
    console.error("bulkCreateStudents error:", err);
    return { success: false, error: err?.message || "Failed to bulk create students." };
  }
};

export const updateStudent = async (
  id: string,
  data: Partial<{
    username: string;
    name: string;
    surname: string;
    phone: string | null;
    address: string;
    bloodType: string;
    birthday: string | null;
    sex: "MALE" | "FEMALE";
    parentId: string | null;
    classId: number | string | null;
    levelId?: number;
    customTuition?: number | null;
    nationalId?: string | null;
    img: string | null;
  }>
) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const student = await prisma.student.findFirst({ where: { id, schoolId }, select: { id: true } });
    if (!student) throw new Error("Student not found.");

    // Whitelist scalar profile fields; never accept a schoolId or relation payload.
    const updateData: Prisma.StudentUncheckedUpdateInput = {};
    for (const key of ["username", "name", "surname", "phone", "address", "bloodType", "sex", "customTuition", "img"] as const) {
      if (data[key] !== undefined) Object.assign(updateData, { [key]: data[key] });
    }
    if (data.nationalId !== undefined) updateData.nationalId = normalizeStudentNationalId(data.nationalId);
    if (data.birthday !== undefined) updateData.birthday = studentBirthday(data.birthday);

    if (data.levelId !== undefined) {
      const level = await prisma.level.findFirst({ where: { id: data.levelId, schoolId }, select: { id: true } });
      if (!level) throw new Error("Level not found.");
      updateData.levelId = level.id;
    }
    if (data.classId !== undefined) {
      if (data.classId && data.classId !== "null") {
        const classId = Number(data.classId);
        if (!Number.isSafeInteger(classId) || classId <= 0) throw new Error("Invalid class.");
        const targetClass = await prisma.class.findFirst({ where: { id: classId, schoolId }, select: { levelId: true } });
        if (!targetClass) throw new Error("Class not found.");
        updateData.classId = classId;
        updateData.levelId = targetClass.levelId;
      } else {
        updateData.classId = null;
      }
    }
    if (data.parentId !== undefined) {
      const parentId = data.parentId && data.parentId !== "null" ? data.parentId : null;
      if (parentId) {
        const parent = await prisma.parent.findFirst({ where: { id: parentId, schoolId }, select: { id: true } });
        if (!parent) throw new Error("Parent not found.");
      }
      updateData.parentId = parentId;
    }

    await withUniqueStudentIdentifiers(schoolId, [{ nationalId: normalizeStudentNationalId(data.nationalId), studentId: id }],
      tx => tx.student.update({ where: { id, schoolId }, data: updateData }));
    await createAuditLog({
      action: "UPDATE_STUDENT",
      entityType: "Student",
      entityId: id,
      description: `Updated student profile: ${id}`,
    });
    invalidateTenantTags(schoolId, 'students', 'classes', 'dashboard');
    revalidatePath("/list/students");
    revalidatePath(`/list/students/${id}`);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update student." };
  }
};

export const deleteStudent = async (id: string) => {
  try {
    const [schoolId, authenticatedUser] = await Promise.all([
      getStudentAdminSchool(),
      getAuthenticatedUser(),
    ]);
    const student = await prisma.student.findFirst({
      where: { id, schoolId },
      select: { id: true, name: true, surname: true },
    });

    if (!student) {
      return { success: false, error: "Student not found." };
    }

    await prisma.$transaction([
      prisma.attendance.deleteMany({ where: { studentId: id, schoolId } }),
      prisma.grade.deleteMany({ where: { studentId: id, schoolId } }),
      prisma.result.deleteMany({ where: { studentId: id, schoolId } }),
      prisma.payment.deleteMany({ where: { studentId: id, schoolId } }),
      prisma.notification.deleteMany({ where: { studentId: id, schoolId } }),
      prisma.notice.updateMany({
        where: { targetStudentId: id, schoolId },
        data: { targetStudentId: null },
      }),
      prisma.student.delete({ where: { id, schoolId } }),
      prisma.auditLog.create({
        data: {
          action: "DELETE_STUDENT",
          performedBy: authenticatedUser?.id || "system",
          entityType: "Student",
          entityId: id,
          description: `Deleted student: ${student.name} ${student.surname}`,
          schoolId,
        },
      }),
    ]);
    invalidateTenantTags(schoolId, 'students', 'classes', 'dashboard');
    revalidatePath("/list/students");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete student." };
  }
};

// ===================== STAFF =====================
export const createStaff = async (data: {
  username: string;
  name: string;
  surname: string;
  phone?: string;
  address?: string;
  bloodType?: string;
  birthday?: string;
  sex: "MALE" | "FEMALE";
  role: string;
  salary?: number;
}) => {
  try {
    const schoolId = await getStudentAdminSchool();

    if (data.phone) {
      const cleanPhone = data.phone.replace(/[\s\-\.\+]/g, "").trim();
      const existingStaff = await prisma.staff.findFirst({
        where: {
          OR: [
            { phone: cleanPhone },
            ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
            ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
          ],
        },
        select: { id: true, name: true, surname: true, schoolId: true },
      });
      if (existingStaff) {
        if (existingStaff.schoolId === schoolId) {
          return {
            success: false,
            error: `Ce numéro de téléphone est déjà enregistré dans cette école (${existingStaff.name} ${existingStaff.surname}).`,
          };
        }
        return {
          success: false,
          error: "Ce numéro de téléphone existe déjà dans le système.",
        };
      }
    }

    await prisma.staff.create({
      data: {
        schoolId,
        id: crypto.randomUUID(),
        username: data.username,
        name: data.name,
        surname: data.surname,
        phone: data.phone ? data.phone.replace(/[\s\-\.\+]/g, "").trim() : null,
        address: data.address || "",
        bloodType: data.bloodType || "Inconnu",
        birthday: data.birthday ? new Date(data.birthday) : new Date("1990-01-01"),
        role: data.role,
        salary: data.salary ?? 1500,
      },
    });
    invalidateTenantTags(schoolId, 'staff', 'dashboard');
    revalidatePath("/list/staff");
    return { success: true };
  } catch (err: any) {
    if (err?.code === "P2002" || err?.message?.includes("Unique constraint")) {
      return { success: false, error: "Ce numéro de téléphone existe déjà dans le système." };
    }
    return { success: false, error: err?.message || "Failed to create staff." };
  }
};

export const updateStaff = async (
  id: string,
  data: Partial<{
    username: string;
    name: string;
    surname: string;
    phone: string;
    address: string;
    bloodType: string;
    birthday: string;
    sex: "MALE" | "FEMALE";
    role: string;
    salary: number;
  }>
) => {
  try {
    const schoolId = await getStudentAdminSchool();
    data = editableFields(data, ['username', 'name', 'surname', 'phone', 'address', 'bloodType', 'birthday', 'sex', 'role', 'salary']);
    const cleanPhone = data.phone ? data.phone.replace(/[\s\-\.\+]/g, "").trim() : undefined;

    if (cleanPhone) {
      const existingStaff = await prisma.staff.findFirst({
        where: {
          OR: [
            { phone: cleanPhone },
            ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
            ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
          ],
          id: { not: id },
        },
        select: { id: true, name: true, surname: true, schoolId: true },
      });
      if (existingStaff) {
        if (existingStaff.schoolId === schoolId) {
          return {
            success: false,
            error: `Ce numéro de téléphone est déjà enregistré dans cette école (${existingStaff.name} ${existingStaff.surname}).`,
          };
        }
        return {
          success: false,
          error: "Ce numéro de téléphone existe déjà dans le système.",
        };
      }
    }

    const updateData: any = { ...data };
    if (cleanPhone !== undefined) {
      updateData.phone = cleanPhone;
    }
    if (data.birthday) {
      updateData.birthday = new Date(data.birthday);
    } else {
      delete updateData.birthday;
    }
    await prisma.staff.update({ where: { id, schoolId }, data: updateData });
    invalidateTenantTags(schoolId, 'staff', 'dashboard');
    revalidatePath("/list/staff");
    revalidatePath(`/list/staff/${id}`);
    return { success: true };
  } catch (err: any) {
    if (err?.code === "P2002" || err?.message?.includes("Unique constraint")) {
      return { success: false, error: "Ce numéro de téléphone existe déjà dans le système." };
    }
    return { success: false, error: err?.message || "Failed to update staff." };
  }
};

export const deleteStaff = async (id: string) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const staff = await prisma.staff.findUnique({ where: { id, schoolId } });
    await prisma.staff.delete({ where: { id, schoolId } });
    await createAuditLog({
      action: "DELETE_STAFF",
      entityType: "Staff",
      entityId: id,
      description: `Removed staff member: ${staff?.name} ${staff?.surname} (${staff?.username})`,
    });
    invalidateTenantTags(schoolId, 'staff', 'dashboard');
    revalidatePath("/list/staff");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete staff." };
  }
};

// ===================== PARENT =====================
// Parent has no sex column. Legacy callers can explicitly choose an avatar,
// but no choice must leave the image unset.
function parentAvatar(sex?: string) {
  if (sex === "FEMALE") return "/avatars/parent_female.jpg";
  if (sex === "MALE") return "/avatars/parent_male.jpg";
  return null;
}

export const createParent = async (data: {
  username?: string;
  name: string;
  surname: string;
  phone: string;
  address?: string;
  sex?: string;
  img?: string | null;
}) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const cleanPhone = data.phone.replace(/[\s\-\.\+]/g, "").trim();

    // 1. Global uniqueness check across ALL schools in database
    const existing = await prisma.parent.findFirst({
      where: {
        OR: [
          { phone: cleanPhone },
          ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
          ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
        ],
      },
      select: { id: true, name: true, surname: true, schoolId: true },
    });

    if (existing) {
      if (existing.schoolId === schoolId) {
        return {
          success: false,
          error: `Ce numéro de téléphone est déjà enregistré dans cette école (${existing.name} ${existing.surname}).`,
        };
      }
      // Privacy protection: do not leak name or school from another institution
      return {
        success: false,
        error: "Ce numéro de téléphone existe déjà dans le système.",
      };
    }

    const finalUsername = data.username || 
      `${data.name.toLowerCase()}.${data.surname.toLowerCase()}.${cleanPhone.slice(-4)}`;

    const defaultImg = parentAvatar(data.sex);

    await prisma.parent.create({
      data: {
        schoolId,
        id: crypto.randomUUID(),
        username: finalUsername,
        name: data.name,
        surname: data.surname,
        phone: cleanPhone,
        address: data.address || "",
        img: data.img || defaultImg,
      },
    });
    invalidateTenantTags(schoolId, 'parents', 'students');
    revalidatePath("/list/parents");
    return { success: true };
  } catch (err: any) {
    if (err?.code === "P2002" || err?.message?.includes("Unique constraint")) {
      return { success: false, error: "Ce numéro de téléphone existe déjà dans le système." };
    }
    console.error("[createParent] Error:", err);
    return { success: false, error: err?.message || "Failed to create parent." };
  }
};

export const updateParent = async (
  id: string,
  data: Partial<{
    username: string;
    name: string;
    surname: string;
    phone: string;
    address: string;
    sex: string;
    img: string | null;
  }>
) => {
  try {
    const schoolId = await getStudentAdminSchool();
    data = editableFields(data, ['username', 'name', 'surname', 'phone', 'address', 'sex', 'img']);
    const { sex, ...restData } = data as any;

    if (data.phone) {
      const cleanPhone = data.phone.replace(/[\s\-\.\+]/g, "").trim();
      const existing = await prisma.parent.findFirst({
        where: {
          OR: [
            { phone: cleanPhone },
            ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
            ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
          ],
          id: { not: id },
        },
        select: { id: true, name: true, surname: true, schoolId: true },
      });

      if (existing) {
        if (existing.schoolId === schoolId) {
          return {
            success: false,
            error: `Ce numéro de téléphone est déjà enregistré dans cette école (${existing.name} ${existing.surname}).`,
          };
        }
        return {
          success: false,
          error: "Ce numéro de téléphone existe déjà dans le système.",
        };
      }
      restData.phone = cleanPhone;
    }

    const chosenAvatar = parentAvatar(sex);
    if (chosenAvatar && (!restData.img || restData.img.startsWith("/avatars/parent_"))) {
      restData.img = chosenAvatar;
    }

    await prisma.parent.update({ where: { id, schoolId }, data: restData });
    invalidateTenantTags(schoolId, 'parents', 'students');
    revalidatePath("/list/parents");
    return { success: true };
  } catch (err: any) {
    if (err?.code === "P2002" || err?.message?.includes("Unique constraint")) {
      return { success: false, error: "Ce numéro de téléphone existe déjà dans le système." };
    }
    return { success: false, error: err?.message || "Failed to update parent." };
  }
};

export const deleteParent = async (id: string) => {
  try {
    const schoolId = await getStudentAdminSchool();
    await prisma.parent.delete({ where: { id, schoolId } });
    invalidateTenantTags(schoolId, 'parents', 'students');
    revalidatePath("/list/parents");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete parent." };
  }
};

// ===================== CLASS =====================
export const createClass = async (data: {
  name: string;
  capacity?: number;
  levelId?: number;
    customTuition?: number | null;
  supervisorId?: string;
}) => {
  try {
    const schoolId = await getStudentAdminSchool();
    await requireSchoolRelation('teacher', data.supervisorId, schoolId);
    
    // Auto-infer levelId from name (e.g., "1A" -> Level 1, "تحضيري أ" -> Level 0)
    let levelNumber: number;
    const trimmedName = data.name.trim();
    if (/^(تحضيري|préscolaire|prescolaire|ps[\s\-_]|0)/i.test(trimmedName)) {
      levelNumber = 0;
    } else {
      const levelNumStr = trimmedName.match(/^\d+/)?.[0];
      if (!levelNumStr) throw new Error("Invalid class name format. Must start with a grade number (e.g. 1A, 2B) or Préscolaire/تحضيري.");
      levelNumber = parseInt(levelNumStr, 10);
    }

    const targetLevel = await prisma.level.findUnique({
      where: {
        level_schoolId: {
          level: levelNumber,
          schoolId
        }
      }
    });

    if (!targetLevel) throw new Error(`Level ${levelNumber === 0 ? "Préscolaire (تحضيري)" : levelNumber} is not configured in settings.`);

    await prisma.class.create({
      data: {
        schoolId,
        name: data.name,
        // Kept only for schema compatibility. Enrollment is intentionally
        // unbounded and the UI displays the real student count instead.
        capacity: Number.isFinite(Number(data.capacity)) ? Number(data.capacity) : 0,
        levelId: targetLevel.id,
        supervisorId: data.supervisorId || null,
      },
    });
    revalidatePath("/list/classes");
    revalidatePath("/list/students");
    if (schoolId) {
      invalidateTenantTags(schoolId, 'classes', 'students');
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to create class." };
  }
};

export const updateClass = async (
  id: number,
  data: Partial<{
    name: string;
    capacity: number;
    levelId: number;
    supervisorId: string;
  }>
) => {
  try {
    const schoolId = await getStudentAdminSchool();
    await requireSchoolRelation('teacher', data.supervisorId, schoolId);
    data = editableFields(data, ['name', 'capacity', 'levelId', 'supervisorId']);
    const updateData: any = { ...data };
    
    if (data.capacity !== undefined) {
      updateData.capacity = Number(data.capacity);
    }

    if (data.name) {
      let levelNumber: number;
      const trimmedName = data.name.trim();
      if (/^(تحضيري|préscolaire|prescolaire|ps[\s\-_]|0)/i.test(trimmedName)) {
        levelNumber = 0;
      } else {
        const levelNumStr = trimmedName.match(/^\d+/)?.[0];
        if (!levelNumStr) throw new Error("Invalid class name format. Must start with a grade number (e.g. 1A, 2B) or Préscolaire/تحضيري.");
        levelNumber = parseInt(levelNumStr, 10);
      }

      const targetLevel = await prisma.level.findUnique({
        where: {
          level_schoolId: {
            level: levelNumber,
            schoolId
          }
        }
      });

      if (!targetLevel) throw new Error(`Level ${levelNumber === 0 ? "Préscolaire (تحضيري)" : levelNumber} is not configured in settings.`);
      updateData.levelId = targetLevel.id;
    }

    await requireSchoolRelation('level', updateData.levelId, schoolId);
    await prisma.class.update({ where: { id, schoolId }, data: updateData });
    revalidatePath("/list/classes");
    revalidatePath("/list/students");
    if (schoolId) {
      invalidateTenantTags(schoolId, 'classes', 'students');
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update class." };
  }
};

export const deleteClass = async (id: number) => {
  try {
    const schoolId = await getStudentAdminSchool();
    await prisma.class.delete({ where: { id, schoolId } });
    revalidatePath("/list/classes");
    revalidatePath("/list/students");
    if (schoolId) {
      invalidateTenantTags(schoolId, 'classes', 'students');
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete class." };
  }
};

// Remove a single student from a class (sets classId to null).
// The student remains in the system and appears in the students list.
export const removeStudentFromClass = async (studentId: string) => {
  try {
    const schoolId = await getStudentAdminSchool();
    // First verify the student belongs to this school (security check)
    const student = await prisma.student.findFirst({
      where: { id: studentId, schoolId },
      select: { id: true }
    });
    if (!student) {
      return { success: false, error: "Student not found." };
    }
    // Use update with primary key only — classId is valid in the unchecked update input
    await prisma.student.update({
      where: { id: studentId },
      data: { classId: null }
    });
    revalidatePath("/list/classes");
    revalidatePath("/list/students");
    if (schoolId) {
      invalidateTenantTags(schoolId, 'classes');
      invalidateTenantTags(schoolId, 'students');
    }
    return { success: true };
  } catch (err: any) {
    console.error("removeStudentFromClass error:", err);
    return { success: false, error: err?.message || "Failed to remove student from class." };
  }
};

export const assignStudentsToClass = async (classId: number, studentIds: string[]) => {
  try {
    const schoolId = await getStudentAdminSchool();

    const targetClass = await prisma.class.findFirst({
      where: { id: classId, schoolId },
      select: { levelId: true }
    });
    
    // 1. Unassign all students currently in this class who are not in the new selection
    await prisma.student.updateMany({
      where: {
        classId,
        schoolId,
        id: { notIn: studentIds }
      },
      data: {
        classId: null
      }
    });

    // 2. Assign selected students to this class (and keep levelId in sync with class)
    if (studentIds.length > 0) {
      await prisma.student.updateMany({
        where: {
          id: { in: studentIds },
          schoolId
        },
        data: {
          classId,
          ...(targetClass?.levelId ? { levelId: targetClass.levelId } : {})
        }
      });
    }

    revalidatePath("/list/classes");
    revalidatePath(`/list/classes/${classId}`);
    revalidatePath("/list/students");
    if (schoolId) {
      invalidateTenantTags(schoolId, 'classes');
      invalidateTenantTags(schoolId, 'students');
    }
    return { success: true };
  } catch (err: any) {
    console.error("assignStudentsToClass error:", err);
    return { success: false, error: err?.message || "Failed to assign students." };
  }
};

// ===================== SUBJECT =====================

export const seedDefaultSubjects = async () => {
  try {
    const schoolId = await getStudentAdminSchool();
    // Only seed if no subjects exist for this school
    const existing = await prisma.subject.count({ where: { schoolId } });
    if (existing > 0) return { success: true, seeded: false };

    await prisma.subject.createMany({
      data: DEFAULT_SUBJECTS.map((s) => ({ ...s, schoolId })),
      skipDuplicates: true,
    });
    revalidatePath("/list/subjects");
    return { success: true, seeded: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to seed subjects." };
  }
};

export const createSubject = async (data: { name: string; domain?: string }) => {
  try {
    const schoolId = await getStudentAdminSchool();
    await prisma.subject.create({
      data: {
        schoolId,
        name: data.name,
        domain: data.domain || "General",
      },
    });
    revalidatePath("/list/subjects");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to create subject." };
  }
};

export const updateSubject = async (
  id: number,
  data: Partial<{ name: string; domain: string }>
) => {
  try {
    const schoolId = await getStudentAdminSchool();
    await prisma.subject.update({ where: { id, schoolId }, data: { name: data.name, domain: data.domain } });
    revalidatePath("/list/subjects");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update subject." };
  }
};

export const deleteSubject = async (id: number) => {
  try {
    const schoolId = await getStudentAdminSchool();
    await prisma.subject.delete({ where: { id, schoolId } });
    revalidatePath("/list/subjects");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete subject." };
  }
};

// ===================== EXPENSE =====================
export const createExpense = async (data: {
  title: string;
  amount: number;
  category: string;
  date: string;
  img?: string;
}) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const amount = parseExpenseAmount(data.amount);
    if (amount === null) return { success: false, error: amountHint.fr };
    data = { ...data, amount };
    const expense = await prisma.expense.create({
      data: {
        schoolId,
        title: data.title,
        amount: data.amount,
        category: data.category,
        date: new Date(data.date),
        img: data.img || null,
      },
    });
    await createAuditLog({
      action: "GENERAL_EXPENSE",
      entityType: "School",
      entityId: expense.id.toString(),
      description: `Logged expense: ${data.title} ($${data.amount}) under ${data.category}`,
      amount: data.amount,
      type: "expense",
      effectiveDate: new Date(data.date),
    });
    invalidateTenantTags(schoolId, 'expenses', 'finance', 'dashboard');
    revalidatePath("/list/expenses");
    revalidatePath("/admin/finance");
    revalidatePath("/admin/audit");
    revalidatePath("/admin", "layout");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to create expense." };
  }
};

export const updateExpense = async (
  id: number,
  data: Partial<{
    title: string;
    amount: number;
    category: string;
    date: string;
    img: string;
  }>
) => {
  try {
    const schoolId = await getStudentAdminSchool();
    data = editableFields(data, ['title', 'amount', 'category', 'date', 'img']);
    if (data.amount !== undefined) {
      const amount = parseExpenseAmount(data.amount);
      if (amount === null) return { success: false, error: amountHint.fr };
      data.amount = amount;
    }
    const oldExpense = await prisma.expense.findUnique({ where: { id, schoolId } });
    
    const updateData: any = { ...data };
    if (data.date) {
      updateData.date = oldExpense && data.date === schoolDate(oldExpense.date)
        ? oldExpense.date
        : new Date(data.date);
    }
    await prisma.expense.update({ where: { id, schoolId }, data: updateData });

    const changes = [];
    if (data.title && data.title !== oldExpense?.title) changes.push(`Title: "${oldExpense?.title}" → "${data.title}"`);
    if (data.amount !== undefined && data.amount !== oldExpense?.amount) changes.push(`Amount: $${oldExpense?.amount} → $${data.amount}`);
    if (data.category && data.category !== oldExpense?.category) changes.push(`Category: "${oldExpense?.category}" → "${data.category}"`);

    await createAuditLog({
      action: "EDIT_EXPENSE",
      entityType: "Expense",
      entityId: id.toString(),
      description: `Updated expense ${id}. ${changes.join(", ")}`,
      amount: data.amount ?? oldExpense?.amount,
      type: "expense",
      effectiveDate: updateData.date ?? oldExpense?.date,
    });
    invalidateTenantTags(schoolId, 'expenses', 'finance', 'dashboard');
    revalidatePath("/list/expenses");
    revalidatePath("/admin/finance");
    revalidatePath("/admin/audit");
    revalidatePath("/admin", "layout");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update expense." };
  }
};

export const deleteExpense = async (id: number) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const oldExpense = await prisma.expense.findUnique({ where: { id, schoolId } });
    await prisma.expense.delete({ where: { id, schoolId } });
    await createAuditLog({
      action: "DELETE_EXPENSE",
      entityType: "Expense",
      entityId: id.toString(),
      description: `Deleted expense: ${oldExpense?.title} ($${oldExpense?.amount})`,
      amount: oldExpense?.amount,
      type: "expense",
    });
    invalidateTenantTags(schoolId, 'expenses', 'finance', 'dashboard');
    revalidatePath("/list/expenses");
    revalidatePath("/admin/finance");
    revalidatePath("/admin/audit");
    revalidatePath("/admin", "layout");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete expense." };
  }
};

// ===================== INCOME =====================
export const createIncome = async (data: {
  title: string;
  amount: number;
  category: string;
  date: string;
  img?: string;
}) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const amount = parseExpenseAmount(data.amount);
    if (amount === null) return { success: false, error: amountHint.fr };
    data = { ...data, amount };
    const now = new Date();
    const date = data.date === schoolDate(now) ? now : new Date(data.date);
    const income = await prisma.income.create({
      data: {
        schoolId,
        title: data.title,
        amount: data.amount,
        category: data.category,
        date,
        img: data.img || null,
      },
    });
    await createAuditLog({
      action: "GENERAL_INCOME",
      entityType: "School",
      entityId: income.id.toString(),
      description: `Logged income: ${data.title} ($${data.amount}) under ${data.category}`,
      amount: data.amount,
      type: "income",
      effectiveDate: date,
    });
    invalidateTenantTags(schoolId, 'incomes', 'finance', 'dashboard');
    revalidatePath("/list/incomes");
    revalidatePath("/admin/finance");
    revalidatePath("/admin/audit");
    revalidatePath("/admin", "layout");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to create income." };
  }
};

export const updateIncome = async (
  id: number,
  data: Partial<{
    title: string;
    amount: number;
    category: string;
    date: string;
    img: string;
  }>
) => {
  try {
    const schoolId = await getStudentAdminSchool();
    data = editableFields(data, ['title', 'amount', 'category', 'date', 'img']);
    if (data.amount !== undefined) {
      const amount = parseExpenseAmount(data.amount);
      if (amount === null) return { success: false, error: amountHint.fr };
      data.amount = amount;
    }
    const oldIncome = await prisma.income.findUnique({ where: { id, schoolId } });

    const updateData: any = { ...data };
    if (data.date) {
      updateData.date = oldIncome && data.date === schoolDate(oldIncome.date)
        ? oldIncome.date
        : new Date(data.date);
    }
    await prisma.income.update({ where: { id, schoolId }, data: updateData });

    const changes = [];
    if (data.title && data.title !== oldIncome?.title) changes.push(`Title: "${oldIncome?.title}" → "${data.title}"`);
    if (data.amount !== undefined && data.amount !== oldIncome?.amount) changes.push(`Amount: $${oldIncome?.amount} → $${data.amount}`);
    if (data.category && data.category !== oldIncome?.category) changes.push(`Category: "${oldIncome?.category}" → "${data.category}"`);

    await createAuditLog({
      action: "EDIT_INCOME",
      entityType: "Income",
      entityId: id.toString(),
      description: `Updated income ${id}. ${changes.join(", ")}`,
      amount: data.amount ?? oldIncome?.amount,
      type: "income",
      effectiveDate: updateData.date ?? oldIncome?.date,
    });
    invalidateTenantTags(schoolId, 'incomes', 'finance', 'dashboard');
    revalidatePath("/list/incomes");
    revalidatePath("/admin/finance");
    revalidatePath("/admin/audit");
    revalidatePath("/admin", "layout");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update income." };
  }
};

export const deleteIncome = async (id: number) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const oldIncome = await prisma.income.findUnique({ where: { id, schoolId } });
    await prisma.income.delete({ where: { id, schoolId } });
    await createAuditLog({
      action: "DELETE_INCOME",
      entityType: "Income",
      entityId: id.toString(),
      description: `Deleted income: ${oldIncome?.title} ($${oldIncome?.amount})`,
      amount: oldIncome?.amount,
      type: "income",
    });
    invalidateTenantTags(schoolId, 'incomes', 'finance', 'dashboard');
    revalidatePath("/list/incomes");
    revalidatePath("/admin/finance");
    revalidatePath("/admin/audit");
    revalidatePath("/admin", "layout");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete income." };
  }
};

// ===================== NOTICE / ANNOUNCEMENT =====================
async function checkNoticeAudience(schoolId: string, classId?: number | null, studentId?: string | null) {
  if (classId != null && (!Number.isSafeInteger(classId) || classId < 1)) throw new Error("Invalid class.");
  await requireSchoolRelation("class", classId, schoolId);
  if (!studentId) return;
  if (!classId || !await prisma.student.findFirst({ where: { id: studentId, classId, schoolId }, select: { id: true } })) {
    throw new Error("Élève absent de cette classe.");
  }
}

export const createNotice = async (data: {
  title: string;
  message: string;
  important: boolean;
  classId?: number | null;
  targetStudentId?: string | null;
  img?: string | null;
  pdfUrl?: string | null;
}) => {
  try {
    const schoolId = await getStudentAdminSchool();
    await checkNoticeAudience(schoolId, data.classId, data.targetStudentId);
    const notice = await prisma.notice.create({
      data: {
        schoolId,
        title: data.title,
        message: data.message,
        important: data.important,
        img: data.img || null,
        pdfUrl: data.pdfUrl || null,
        classId: data.classId || null,
        targetStudentId: data.targetStudentId || null,
      },
    });

    // Keep the server action alive until Expo has accepted the notification batch.
    const { createAnnouncementNotifications } = await import("@/lib/notifications");
    await createAnnouncementNotifications(notice.id);

    await createAuditLog({
      action: "CREATE_NOTICE",
      entityType: "Notice",
      entityId: notice.id.toString(),
      description: `Published announcement: ${data.title}${
        data.targetStudentId 
          ? ` (Targeted Student: ${data.targetStudentId})` 
          : data.classId 
            ? ` (Class ID: ${data.classId})` 
            : " (Global)"
      }`,
    });

    invalidateTenantTags(schoolId, 'institution');
    revalidatePath("/list/announcements");
    return { success: true };
  } catch (err: any) {
    console.error("createNotice error:", err);
    return { success: false, error: err?.message || "Failed to publish notice." };
  }
};

export const updateNotice = async (
  id: number,
  data: Partial<{
    title: string;
    message: string;
    important: boolean;
    classId: number | null;
    targetStudentId: string | null;
    img: string | null;
    pdfUrl: string | null;
  }>
) => {
  try {
    const schoolId = await getStudentAdminSchool();
    data = editableFields(data, ['title', 'message', 'important', 'classId', 'targetStudentId', 'img', 'pdfUrl']);
    const { classId, targetStudentId, ...otherData } = data;
    if (classId !== undefined || targetStudentId !== undefined) {
      const previous = await prisma.notice.findFirst({
        where: { id, schoolId }, select: { classId: true, targetStudentId: true },
      });
      if (!previous) throw new Error("Announcement unavailable.");
      await checkNoticeAudience(schoolId, classId === undefined ? previous.classId : classId,
        targetStudentId === undefined ? previous.targetStudentId : targetStudentId);
    }
    
    await prisma.notice.update({
      where: { id, schoolId },
      data: {
        ...otherData,
        class: classId 
          ? { connect: { id: classId, schoolId } }
          : classId === null 
            ? { disconnect: true } 
            : undefined,
        targetStudent: targetStudentId 
          ? { connect: { id: targetStudentId, schoolId } }
          : targetStudentId === null 
            ? { disconnect: true } 
            : undefined,
      },
    });

    await createAuditLog({
      action: "UPDATE_NOTICE",
      entityType: "Notice",
      entityId: id.toString(),
      description: `Updated announcement: ${id}`,
    });

    invalidateTenantTags(schoolId, 'institution');
    revalidatePath("/list/announcements");
    return { success: true };
  } catch (err: any) {
    console.error("updateNotice error:", err);
    return { success: false, error: err?.message || "Failed to update notice." };
  }
};

export const deleteNotice = async (id: number) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const notice = await prisma.notice.findUnique({ where: { id, schoolId } });
    await prisma.notice.delete({ where: { id, schoolId } });
    
    await createAuditLog({
      action: "DELETE_NOTICE",
      entityType: "Notice",
      entityId: id.toString(),
      description: `Removed announcement: ${notice?.title}`,
    });

    invalidateTenantTags(schoolId, 'institution');
    revalidatePath("/list/announcements");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete notice." };
  }
};

// ===================== TIMETABLE =====================
export const bulkUpdateTimetableSlots = async (classId: number, slots: any[], isDraft: boolean = false) => {
  try {
    const schoolId = await getStudentAdminSchool();
    await requireSchoolRelation('class', classId, schoolId);
    await Promise.all([
      requireSchoolRelations('subject', slots.filter(s => s.subjectId).map(s => Number(s.subjectId)), schoolId),
      requireSchoolRelations('teacher', slots.filter(s => s.teacherId).map(s => String(s.teacherId)), schoolId),
    ]);
    await prisma.$transaction(async (tx) => {
      // 1. Delete existing slots for this class
      await tx.timetableSlot.deleteMany({
        where: { classId, isDraft, schoolId },
      });

      // 2. Create new slots
      for (const slot of slots) {
        await tx.timetableSlot.create({
          data: {
            schoolId,
            day: slot.day,
            startTime: slot.startTime,
            endTime: slot.endTime,
            slotNumber: parseInt(String(slot.slotNumber)),
            room: slot.room || "TBA",
            subjectId: slot.subjectId ? parseInt(String(slot.subjectId)) : null,
            teacherId: slot.teacherId ? String(slot.teacherId) : null,
            classId: parseInt(String(classId)),
            isDraft: isDraft,
          },
        });
      }
    });

    await createAuditLog({
      action: isDraft ? "AI_GENERATE_TIMETABLE_DRAFT" : "AI_GENERATE_TIMETABLE",
      entityType: "Class",
      entityId: String(classId),
      description: isDraft 
        ? `AI Generated draft timetable for Class ID: ${classId} (${slots.length} slots)`
        : `AI Generated new timetable for Class ID: ${classId} (${slots.length} slots)`,
    });

    revalidatePath("/admin/timetable");
    return { success: true };
  } catch (err: any) {
    console.error("bulkUpdateTimetableSlots error:", err);
    return { success: false, error: err?.message || "Failed to update timetable." };
  }
};

// ===================== SECURITY =====================
export const resetParentPassword = async (parentId: string) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const existingParent = await prisma.parent.findFirst({
      where: { id: parentId, schoolId },
      select: { id: true, name: true, surname: true },
    });
    if (!existingParent) {
      return { success: false, error: "Parent account not found in this school." };
    }

    // The password changes on the same account. Student links and all related
    // school records remain untouched.
    const temporaryPassword = generateTemporaryParentPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    await prisma.parent.update({
      where: { id: parentId, schoolId },
      data: { password: passwordHash },
    });

    await createAuditLog({
      action: "RESET_PARENT_PASSWORD",
      entityType: "Parent",
      entityId: parentId,
      description: `Administrative password reset for: ${existingParent.name} ${existingParent.surname}`,
    });

    revalidatePath("/list/parents");
    return { success: true, temporaryPassword };
  } catch (err: any) {
    console.error("[SECURITY_ERROR] resetParentPassword failed:", err);
    
    // Return a more descriptive error if it's a Prisma record not found
    if (err.code === 'P2025') {
      return { success: false, error: "Account record not found in database." };
    }
    
    return { success: false, error: err?.message || "Database connection error." };
  }
};

export const resetTeacherPassword = async (teacherId: string) => {
  try {
    const schoolId = await getStudentAdminSchool();
    console.log(`[SECURITY] Initiating password reset for Teacher ID: ${teacherId}`);

    const teacher = await prisma.teacher.update({
      where: { id: teacherId, schoolId },
      data: { password: null }
    });

    await createAuditLog({
      action: "RESET_TEACHER_PASSWORD",
      entityType: "Teacher",
      entityId: teacherId,
      description: `Administrative password reset for: ${teacher.name} ${teacher.surname} (${teacher.phone || 'No phone'})`,
    });

    revalidatePath("/list/teachers");
    return { success: true };
  } catch (err: any) {
    console.error("[SECURITY_ERROR] resetTeacherPassword failed:", err);
    if (err.code === 'P2025') {
      return { success: false, error: "Account record not found in database." };
    }
    return { success: false, error: err?.message || "Database connection error." };
  }
};

// ===================== UNIFIED ENROLLMENT =====================
export const enrollFamily = async (parentData: any, children: any[]) => {
  try {
    const schoolId = await getStudentAdminSchool();
    const cleanPhone = parentData.phone ? parentData.phone.replace(/[\s\-\.\+]/g, "").trim() : "";

    const result = await prisma.$transaction(async (tx) => {
      // 1. Find or Create Parent (Smart lookup by phone OR username)
      let parent = await tx.parent.findFirst({
        where: { 
          OR: [
            ...(cleanPhone ? [
              { phone: cleanPhone },
              ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
              ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
            ] : []),
            ...(parentData.username ? [{ username: parentData.username }] : []),
          ]
        },
      });

      // Prevent attaching to a parent from another school (enforce global uniqueness & privacy)
      if (parent && parent.schoolId !== schoolId) {
        throw new Error("Ce numéro de téléphone existe déjà dans le système.");
      }

      const parentDefaultImg = parentAvatar(parentData.sex);

      if (!parent) {
        // Generate a clean username if not provided
        const genUsername = parentData.username || 
          `${parentData.name.toLowerCase()}.${parentData.surname.toLowerCase()}.${cleanPhone.slice(-4)}`;
          
        parent = await tx.parent.create({
          data: {
            schoolId,
            id: crypto.randomUUID(),
            username: genUsername,
            name: parentData.name,
            surname: parentData.surname,
            phone: cleanPhone,
            address: parentData.address?.trim() || "",
            img: parentData.img || parentDefaultImg,
          }
        });
      } else {
        // If parent already exists in this school but doesn't have an img, or has a default avatar
        if ((parentData.img || parentDefaultImg) && (!parent.img || parent.img.startsWith("/avatars/parent_"))) {
          await tx.parent.update({
            where: { id: parent.id },
            data: { img: parentData.img || parentDefaultImg }
          });
        }
      }

      // 2. Create Students (only if provided with at least a name)
      const validChildren = (children || []).filter(
        (c) => c && c.name && String(c.name).trim() !== ""
      );

      for (const child of validChildren) {
        let finalLevelId: number | undefined;
        let finalClassId = null;
        
        if (child.classId && child.classId !== "null" && child.classId !== "") {
          finalClassId = parseInt(child.classId);
          const targetClass = await tx.class.findUnique({
            where: { id: finalClassId, schoolId },
            select: { levelId: true }
          });
          if (!targetClass) throw new Error("Class not found in this school.");
          if (targetClass?.levelId) {
            finalLevelId = targetClass.levelId;
          }
        }
        
        if (!finalLevelId) {
          const firstLevel = await tx.level.findFirst({ where: { schoolId } });
          finalLevelId = firstLevel?.id || 1;
        }

        const studentUsername = child.username || 
          `${child.name.toLowerCase()}.${child.surname.toLowerCase()}.${Math.floor(Math.random() * 1000)}`;

        const childDefaultImg = (child.sex === "FEMALE" || child.sex === "female") ? "/avatars/student_female.jpg" : "/avatars/student_male.jpg";

        await tx.student.create({
          data: {
            schoolId,
            id: crypto.randomUUID(),
            username: studentUsername,
            name: child.name,
            surname: child.surname,
            phone: child.phone || null,
            address: parent.address, // inherit parent address
            bloodType: child.bloodType || "O+",
            birthday: studentBirthday(child.birthday),
            sex: child.sex,
            parentId: parent.id,
            classId: finalClassId,
            levelId: finalLevelId,
            img: child.img || childDefaultImg,
            customTuition: child.customTuition || null,
          },
        });
      }

      return parent;
    });

    await createAuditLog({
      action: "ENROLL_FAMILY",
      entityType: "Parent",
      entityId: result.id,
      description: `Unified Enrollment: Parent ${result.name} ${result.surname} + ${children.length} students.`,
    });
    await syncStudentCharges(schoolId).catch(error=>console.warn('[Enrollment] Registration billing will retry during daily sync',error));
    
    invalidateTenantTags(schoolId, "parents", "students", "dashboard");
    revalidatePath("/list/parents");
    revalidatePath("/list/students");
    return { success: true, parentId: result.id };
  } catch (err: any) {
    if (err?.code === "P2002" || err?.message?.includes("Unique constraint")) {
      return { success: false, error: "Ce numéro de téléphone existe déjà dans le système." };
    }
    console.error("enrollFamily error:", err);
    return { success: false, error: err?.message || "Failed to enroll family." };
  }
};

// ===================== ASSIGNMENT =====================
export const createAssignment = async (data: {
  title: string;
  description?: string;
  img?: string;
  startDate: string;
  dueDate: string;
  lessonId: number | string;
}) => {
  try {
    const access = await getAssignmentAccess();
    const { schoolId } = access;
    const assignment = await prisma.$transaction(async tx => {
      const lessonId = await resolveAssignmentLesson(tx, access, data.lessonId);
      return tx.assignment.create({
        data: {
          schoolId,
          title: data.title,
          description: data.description || null,
          img: data.img || null,
          startDate: new Date(data.startDate),
          dueDate: new Date(data.dueDate),
          lessonId,
        },
      });
    });

    await createAuditLog({
      action: "CREATE_ASSIGNMENT",
      entityType: "Assignment",
      entityId: assignment.id.toString(),
      description: `Created new assignment: ${data.title} (Lesson ID: ${assignment.lessonId})`,
    });

    // Trigger Notifications
    await createAssignmentNotification(assignment.id);

    invalidateTenantTags(schoolId, 'assignments');
    revalidatePath("/list/assignments");
    revalidatePath("/admin/attendance");
    return { success: true };
  } catch (err: any) {
    console.error("createAssignment error:", err);
    return { success: false, error: err?.message || "Failed to create assignment." };
  }
};

export const updateAssignment = async (
  id: number,
  data: Partial<{
    title: string;
    description: string;
    img: string;
    startDate: string;
    dueDate: string;
    lessonId: number | string;
  }>
) => {
  try {
    const access = await getAssignmentAccess();
    const { schoolId } = access;
    const updateData: any = {};
    if (data.title !== undefined) updateData.title = data.title;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.img !== undefined) updateData.img = data.img;
    if (data.startDate) updateData.startDate = new Date(data.startDate);
    if (data.dueDate) updateData.dueDate = new Date(data.dueDate);

    await prisma.$transaction(async tx => {
      const existing = await tx.assignment.findFirst({
        where: { id, schoolId, ...(access.teacherId ? { lesson: { teacherId: access.teacherId, schoolId } } : {}) },
        select: { id: true },
      });
      if (!existing) throw new Error("Assignment not found");
      if (data.lessonId !== undefined) updateData.lessonId = await resolveAssignmentLesson(tx, access, data.lessonId);
      await tx.assignment.update({ where: { id: existing.id }, data: updateData });
    });
    
    await createAuditLog({
      action: "UPDATE_ASSIGNMENT",
      entityType: "Assignment",
      entityId: id.toString(),
      description: `Updated assignment: ${id}`,
    });

    invalidateTenantTags(schoolId, 'assignments');
    revalidatePath("/list/assignments");
    revalidatePath("/admin/attendance");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update assignment." };
  }
};

export const deleteAssignment = async (id: number) => {
  try {
    const access = await getAssignmentAccess();
    const { schoolId } = access;
    const scope = { id, schoolId, lesson: { schoolId, ...(access.teacherId ? { teacherId: access.teacherId } : {}) } };
    const assignment = await prisma.assignment.findUnique({ where: scope });
    await prisma.assignment.delete({ where: scope });
    
    await createAuditLog({
      action: "DELETE_ASSIGNMENT",
      entityType: "Assignment",
      entityId: id.toString(),
      description: `Deleted assignment: ${assignment?.title}`,
    });

    invalidateTenantTags(schoolId, 'assignments');
    revalidatePath("/list/assignments");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete assignment." };
  }
};

type ResourceInput = { title: string; description?: string; url: string; lessonId: number | string };

export const createResource = async (data: ResourceInput) => {
  try {
    const access = await getAssignmentAccess();
    const { schoolId } = access;
    if (!data.title.trim() || !data.url.trim()) throw new Error("A title and document are required.");
    const resource = await prisma.$transaction(async tx => {
      const lessonId = await resolveAssignmentLesson(tx, access, data.lessonId);
      return tx.resource.create({ data: {
        schoolId, title: data.title.trim(), description: data.description?.trim() || null,
        url: data.url, lessonId,
      } });
    });
    await createAuditLog({ action: "CREATE_RESOURCE", entityType: "Resource",
      entityId: resource.id.toString(), description: `Uploaded course resource: ${data.title} (Lesson ID: ${resource.lessonId})` });
    await createResourceNotification(resource.id);
    invalidateTenantTags(schoolId, 'resources');
    revalidatePath("/list/resources");
    revalidatePath("/admin/attendance");
    return { success: true };
  } catch (err: any) {
    console.error("createResource error:", err);
    return { success: false, error: err?.message || "Failed to create resource." };
  }
};

export const updateResource = async (id: number, data: ResourceInput) => {
  try {
    const access = await getAssignmentAccess();
    const { schoolId } = access;
    if (!data.title.trim() || !data.url.trim()) throw new Error("A title and document are required.");
    await prisma.$transaction(async tx => {
      const resource = await tx.resource.findFirst({
        where: { id, schoolId, lesson: { schoolId, ...(access.teacherId ? { teacherId: access.teacherId } : {}) } },
        select: { id: true },
      });
      if (!resource) throw new Error("Resource not found.");
      const lessonId = await resolveAssignmentLesson(tx, access, data.lessonId);
      await tx.resource.update({ where: { id: resource.id, schoolId }, data: {
        title: data.title.trim(), description: data.description?.trim() || null, url: data.url, lessonId,
      } });
    });
    await createAuditLog({ action: "UPDATE_RESOURCE", entityType: "Resource", entityId: String(id), description: `Updated course resource: ${id}` });
    invalidateTenantTags(schoolId, 'resources');
    revalidatePath("/list/resources");
    revalidatePath("/admin/attendance");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update resource." };
  }
};

export const deleteResource = async (id: number) => {
  try {
    const access = await getAssignmentAccess();
    const { schoolId } = access;
    const scope = { id, schoolId, lesson: { schoolId, ...(access.teacherId ? { teacherId: access.teacherId } : {}) } };
    const resource = await prisma.resource.findUnique({ where: scope });
    await prisma.resource.delete({ where: scope });
    
    await createAuditLog({
      action: "DELETE_RESOURCE",
      entityType: "Resource",
      entityId: id.toString(),
      description: `Deleted resource: ${resource?.title}`,
    });

    invalidateTenantTags(schoolId, 'resources');
    revalidatePath("/list/resources");
    revalidatePath("/admin/attendance");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete resource." };
  }
};

// ===================== PHONE DUPLICATE CHECK =====================

export interface PhoneCheckResult {
  exists: boolean;
  isCurrentSchool?: boolean;
  parentName?: string;
  message?: string;
}

/**
 * Checks if a phone number already exists for another parent across ALL schools in the entire database.
 * 
 * Rules:
 * 1. If it does not exist anywhere -> returns { exists: false }
 * 2. If it already exists in the current school -> returns { exists: true, isCurrentSchool: true, parentName, message }
 * 3. If it exists but belongs to a parent from another school -> returns { exists: true, isCurrentSchool: false, message }
 *    (Privacy protection: NEVER exposes which school or parent it belongs to!)
 * 
 * Used in the Parent form for real-time duplicate detection as the user types.
 */
export const checkParentPhoneExists = async (
  phone: string,
  excludeParentId?: string
): Promise<PhoneCheckResult> => {
  try {
    const schoolId = await getStudentAdminSchool();
    if (!phone) return { exists: false };
    const cleanPhone = phone.replace(/[\s\-\.\+]/g, "").trim();
    if (cleanPhone.length < 6) return { exists: false };


    // Global lookup across the ENTIRE database (all schools)
    const existing = await prisma.parent.findFirst({
      where: {
        OR: [
          { phone: cleanPhone },
          ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
          ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
        ],
        ...(excludeParentId ? { id: { not: excludeParentId } } : {}),
      },
      select: {
        id: true,
        name: true,
        surname: true,
        schoolId: true,
      },
    });

    if (!existing) {
      return { exists: false };
    }

    if (existing.schoolId === schoolId) {
      const parentName = `${existing.name} ${existing.surname}`.trim();
      return {
        exists: true,
        isCurrentSchool: true,
        parentName,
        message: `Ce numéro est déjà enregistré dans cette école (${parentName}).`,
      };
    }

    // Belongs to another school: strictly conceal identity and school name
    return {
      exists: true,
      isCurrentSchool: false,
      message: "Ce numéro de téléphone existe déjà dans le système.",
    };
  } catch (error) {
    console.error("[checkParentPhoneExists] Error:", error);
    return { exists: false };
  }
};

/**
 * Checks if a teacher's phone number already exists across ALL schools in the entire database.
 * Used for real-time duplicate detection when adding or editing teachers.
 */
export const checkTeacherPhoneExists = async (
  phone: string,
  excludeTeacherId?: string
): Promise<PhoneCheckResult> => {
  try {
    const schoolId = await getStudentAdminSchool();
    if (!phone) return { exists: false };
    const cleanPhone = phone.replace(/[\s\-\.\+]/g, "").trim();
    if (cleanPhone.length < 6) return { exists: false };


    const existing = await prisma.teacher.findFirst({
      where: {
        OR: [
          { phone: cleanPhone },
          ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
          ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
        ],
        ...(excludeTeacherId ? { id: { not: excludeTeacherId } } : {}),
      },
      select: {
        id: true,
        name: true,
        surname: true,
        schoolId: true,
      },
    });

    if (!existing) {
      return { exists: false };
    }

    if (existing.schoolId === schoolId) {
      const teacherName = `${existing.name} ${existing.surname}`.trim();
      return {
        exists: true,
        isCurrentSchool: true,
        parentName: teacherName,
        message: `Ce numéro est déjà enregistré dans cette école (${teacherName}).`,
      };
    }

    return {
      exists: true,
      isCurrentSchool: false,
      message: "Ce numéro de téléphone existe déjà dans le système.",
    };
  } catch (error) {
    console.error("[checkTeacherPhoneExists] Error:", error);
    return { exists: false };
  }
};

/**
 * Checks if a staff member's phone number already exists across ALL schools in the entire database.
 * Used for real-time duplicate detection when adding or editing staff.
 */
export const checkStaffPhoneExists = async (
  phone: string,
  excludeStaffId?: string
): Promise<PhoneCheckResult> => {
  try {
    const schoolId = await getStudentAdminSchool();
    if (!phone) return { exists: false };
    const cleanPhone = phone.replace(/[\s\-\.\+]/g, "").trim();
    if (cleanPhone.length < 6) return { exists: false };


    const existing = await prisma.staff.findFirst({
      where: {
        OR: [
          { phone: cleanPhone },
          ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
          ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
        ],
        ...(excludeStaffId ? { id: { not: excludeStaffId } } : {}),
      },
      select: {
        id: true,
        name: true,
        surname: true,
        schoolId: true,
      },
    });

    if (!existing) {
      return { exists: false };
    }

    if (existing.schoolId === schoolId) {
      const staffName = `${existing.name} ${existing.surname}`.trim();
      return {
        exists: true,
        isCurrentSchool: true,
        parentName: staffName,
        message: `Ce numéro est déjà enregistré dans cette école (${staffName}).`,
      };
    }

    return {
      exists: true,
      isCurrentSchool: false,
      message: "Ce numéro de téléphone existe déjà dans le système.",
    };
  } catch (error) {
    console.error("[checkStaffPhoneExists] Error:", error);
    return { exists: false };
  }
};

export const linkStudentToParent = async (
  studentId: string,
  parentId: string | null
) => {
  try {
    const schoolId = await getStudentAdminSchool();
    await requireSchoolRelation('parent', parentId, schoolId);
    await prisma.student.update({
      where: { id: studentId, schoolId },
      data: { parentId },
    });

    invalidateTenantTags(schoolId, "students", "parents", "dashboard");
    revalidatePath("/list/students");
    return { success: true };
  } catch (err: any) {
    console.error("[linkStudentToParent] Error:", err);
    return { success: false, error: err?.message || "Failed to link student to parent." };
  }
};
