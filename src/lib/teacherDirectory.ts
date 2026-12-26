import type { Prisma } from "@prisma/client";

type Named = { id: number; name: string };
type Assignment = { class?: Named | null; subject?: Named | null; isDraft?: boolean };
type DirectoryEntry = {
  name: string;
  surname: string;
  phone?: string | null;
  classes?: Named[];
  subjects?: Named[];
  timetable?: Assignment[];
  lessons?: Assignment[];
};

// Keep direct (supervised) classes separate from teaching associations in the edit form.
// The row, search, counters and filters all use the deduplicated union.
export function teachingAssignments(item: DirectoryEntry) {
  const classes = new Map(item.classes?.map(c => [c.id, c]));
  const subjects = new Map(item.subjects?.map(s => [s.id, s]));
  for (const slot of [...(item.timetable ?? []), ...(item.lessons ?? [])]) {
    if (slot.isDraft) continue;
    if (slot.class) classes.set(slot.class.id, slot.class);
    if (slot.subject) subjects.set(slot.subject.id, slot.subject);
  }
  return { classes: [...classes.values()], subjects: [...subjects.values()] };
}

export function matchesTeacher(item: DirectoryEntry, classFilter: string, search: string) {
  const { classes, subjects } = teachingAssignments(item);
  if (classFilter === "unassigned" ? classes.length > 0 : classFilter && !classes.some(c => String(c.id) === classFilter)) return false;
  const query = search.trim().toLowerCase();
  return !query || [item.name + " " + item.surname, item.phone, ...subjects.map(s => s.name)]
    .some(field => field?.toLowerCase().includes(query));
}

export function teacherDirectorySelect(schoolId: string, role: string) {
  const named = { id: true, name: true } as const;
  const links = { class: { select: named }, subject: { select: named } };
  return {
    ...named, code: true, surname: true, activated: true, img: true, sex: true, phone: true,
    classes: { where: { schoolId }, select: named },
    subjects: { where: { schoolId }, select: named },
    timetable: {
      where: { schoolId, class: { schoolId }, isDraft: false, OR: [{ subjectId: null }, { subject: { schoolId } }] },
      select: links,
    },
    lessons: { where: { schoolId, class: { schoolId }, subject: { schoolId } }, select: links },
    ...(role === "admin" ? {
      username: true, address: true, bloodType: true, birthday: true,
      salary: true, hourlyRate: true, hoursPerMonth: true,
      payments: {
        where: { schoolId, userType: "TEACHER" as const },
        select: { id: true, month: true, year: true, status: true, paidAt: true, missedHours: true, amount: true, overtimeHours: true, overtimeRate: true, overtimeFixedAmount: true, img: true },
      },
    } : {}),
  } satisfies Prisma.TeacherSelect;
}
