import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {syncStudentCharges} from '@/lib/studentCharges';
import { getParentAccessAdmin } from "@/lib/parentAccessAdmin";
import { createAuditLog } from "@/lib/audit";

export async function GET() {
  if (process.env.ENABLE_LEGACY_PARENT_JOIN !== "true") {
    return NextResponse.json({ error: "Legacy parent requests are disabled." }, { status: 410 });
  }
  try {
    const admin = await getParentAccessAdmin();
    if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const schoolId = admin.schoolId;

    const requests = await prisma.parentRegistrationRequest.findMany({
      where: {
        schoolId,
        status: "PENDING",
      },
      orderBy: { createdAt: "desc" },
    });

    const allClassIds = new Set<number>();
    requests.forEach((r) => {
      if (r.classId) allClassIds.add(r.classId);
      if (Array.isArray(r.childrenData)) {
        (r.childrenData as any[]).forEach((c) => {
          if (c.classId) allClassIds.add(parseInt(c.classId, 10));
        });
      }
    });

    const classes = await prisma.class.findMany({
      where: { id: { in: Array.from(allClassIds) }, schoolId },
      select: { id: true, name: true },
    });
    const classMap = new Map(classes.map((c) => [c.id, c.name]));

    const enrichedRequests = requests.map((r) => ({
      ...r,
      className: classMap.get(r.classId) || `Classe #${r.classId}`,
      childrenList: Array.isArray(r.childrenData)
        ? (r.childrenData as any[]).map((c) => ({
            ...c,
            className: classMap.get(parseInt(c.classId, 10)) || classMap.get(r.classId) || "Classe",
          }))
        : [],
    }));

    return NextResponse.json({ requests: enrichedRequests });
  } catch (error: any) {
    console.error("GET /api/parent-requests error:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (process.env.ENABLE_LEGACY_PARENT_JOIN !== "true") {
    return NextResponse.json({ error: "Legacy parent requests are disabled." }, { status: 410 });
  }
  try {
    const admin = await getParentAccessAdmin();
    if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const schoolId = admin.schoolId;
    const body = await request.json();
    const { requestId, action } = body; // action: "APPROVE" | "REJECT"

    if (!requestId || !action) {
      return NextResponse.json({ error: "Champs requis manquants" }, { status: 400 });
    }

    const regRequest = await prisma.parentRegistrationRequest.findUnique({
      where: { id: requestId },
    });

    if (!regRequest || regRequest.schoolId !== schoolId) {
      return NextResponse.json({ error: "Demande non trouvée" }, { status: 404 });
    }

    if (action === "REJECT") {
      await prisma.parentRegistrationRequest.update({
        where: { id: requestId },
        data: { status: "REJECTED" },
      });
      return NextResponse.json({ success: true, message: "Demande d'inscription refusée." });
    }

    if (action === "APPROVE") {
      const children = Array.isArray(regRequest.childrenData) ? (regRequest.childrenData as any[]) : [];
      const classIds = children.map((child) => Number(child.classId ?? regRequest.classId));
      if (classIds.some((id) => !Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647)) {
        return NextResponse.json({ error: "Classe non valide." }, { status: 400 });
      }
      const classes = await prisma.class.findMany({
        where: { id: { in: classIds }, schoolId, level: { schoolId } },
        select: { id: true, levelId: true },
      });
      const classesById = new Map(classes.map((item) => [item.id, item]));
      if (classIds.some((id) => !classesById.has(id))) {
        return NextResponse.json({ error: "Classe non trouvée." }, { status: 404 });
      }

      const phoneClean = regRequest.parentPhone.replace(/\s+/g, "");

      // 1. Find or create Parent in Prisma
      let parent = await prisma.parent.findFirst({
        where: {
          phone: phoneClean,
        },
      });

      // Prevent a single phone number from being used across different schools
      if (parent && parent.schoolId !== schoolId) {
        return NextResponse.json(
          { error: "Ce numéro de téléphone est déjà utilisé dans un autre établissement." },
          { status: 400 }
        );
      }

      const parentFirstName = regRequest.parentName.trim();
      const parentLastName = regRequest.parentSurname?.trim() || "Parent";

      if (!parent) {
        const parentId = `parent_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const username = `parent_${phoneClean.slice(-6)}`;

        parent = await prisma.parent.create({
          data: {
            id: parentId,
            username,
            name: parentFirstName,
            surname: parentLastName,
            phone: phoneClean,
            address: regRequest.address || "Non renseignée",
            schoolId,
          },
        });
      }

      // 2. Create Students for each child in childrenData
      const createdStudentNames: string[] = [];

      for (const [index, child] of children.entries()) {
        const childName = (child.name || "").trim();
        const childSurname = (child.surname || parentLastName).trim();
        const childSex = child.sex === "FEMALE" ? "FEMALE" : "MALE";
        const childBirthday = child.birthday ? new Date(child.birthday) : new Date("2016-01-01");
        const targetClass = classesById.get(classIds[index])!;

        const studentId = crypto.randomUUID();
        const username = `${childName.toLowerCase()}.${childSurname.toLowerCase()}.${Math.floor(Math.random() * 1000)}`;

        await prisma.student.create({
          data: {
            id: studentId,
            schoolId,
            username,
            name: childName,
            surname: childSurname,
            address: regRequest.address || "Non renseignée",
            bloodType: "O+",
            birthday: childBirthday,
            sex: childSex,
            parentId: parent.id,
            classId: targetClass.id,
            levelId: targetClass.levelId,
          },
        });

        createdStudentNames.push(`${childName} ${childSurname}`);
      }

      // 3. Mark request as APPROVED
      await prisma.parentRegistrationRequest.update({
        where: { id: requestId },
        data: { status: "APPROVED" },
      });

      await createAuditLog({
        action: "APPROVE_PARENT_REGISTRATION",
        entityType: "Parent",
        entityId: parent.id,
        description: `Approuvé parent ${parent.name} ${parent.surname} avec ${children.length} enfant(s): ${createdStudentNames.join(", ")}`,
      });
      await syncStudentCharges(schoolId).catch(error=>console.warn('[Enrollment] Registration billing will retry during daily sync',error));

      return NextResponse.json({
        success: true,
        message: `Parent ${parent.name} ${parent.surname} approuvé et ${children.length} enfant(s) inscrit(s) avec succès !`,
      });
    }

    return NextResponse.json({ error: "Action invalide" }, { status: 400 });
  } catch (error: any) {
    console.error("POST /api/parent-requests error:", error);
    return NextResponse.json({ error: error.message || "Erreur serveur lors de l'approbation" }, { status: 500 });
  }
}
