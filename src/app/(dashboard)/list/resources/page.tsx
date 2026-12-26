import { getAuthenticatedUser } from "@/utils/supabase/server";
import { notFound } from "next/navigation";
import { getRole } from "@/lib/role";
import FormModal from "@/components/FormModal";
import Pagination from "@/components/Pagination";
import Table from "@/components/Table";
import prisma from "@/lib/prisma";
import { ITEM_PER_PAGE } from "@/lib/settings";
import { Resource, Prisma } from "@prisma/client";
import { getSchoolId } from "@/lib/school";
import { getCachedTenantData } from "@/lib/cache";
import { cookies } from "next/headers";
import { translations, Locale } from "@/lib/translations";
import { BookOpen, Pencil, Plus, Trash2 } from "lucide-react";
import ResourceDetailsModal from "@/components/ResourceDetailsModal";
import OperationsListShell from "@/components/operations/OperationsListShell";
import OperationsFilters from "@/components/operations/OperationsFilters";
import { getSubjectName } from "@/lib/utils";

type ResourceList = Resource & {
  lesson: {
    teacherId: string;
    classId: number;
    subject: { name: string };
    class: { name: string };
    teacher: { name: string; surname: string };
  };
};


const ResourceListPage = async (
  props: {
    searchParams?: Promise<{ [key: string]: string | undefined }>;
  }
) => {
  const searchParams = await props.searchParams;
  const role = await getRole();
  const user = await getAuthenticatedUser();
  if (!user || !role || !["admin", "teacher", "student", "parent"].includes(role)) return notFound();
  const safeSearchParams = searchParams || {};
  const { page, ...queryParams } = safeSearchParams;
  const p = page ? parseInt(page) : 1;

  const schoolId = await getSchoolId();

  const cookieStore = await cookies();
  const rawLocale = cookieStore.get("NEXT_LOCALE")?.value || "en";
  const locale = (["en", "fr", "ar"].includes(rawLocale) ? rawLocale : "en") as Locale;
  const t = translations[locale] || translations.en;

  const columns = [
    {
      header: t.resourcesPage?.table?.title || "Title",
      accessor: "title",
    },
    {
      header: t.resourcesPage?.table?.subject || "Subject",
      accessor: "subject",
    },
    {
      header: t.resourcesPage?.table?.class || "Class",
      accessor: "class",
      className: "hidden md:table-cell",
    },
    {
      header: t.resourcesPage?.table?.teacher || "Teacher",
      accessor: "teacher",
      className: "hidden lg:table-cell",
    },
    {
      header: t.resourcesPage?.table?.date || "Date",
      accessor: "date",
      className: "hidden md:table-cell",
    },
    {
      header: t.resourcesPage?.table?.actions || "Actions",
      accessor: "action",
    },
  ];

  // URL QUERY PARAMS CONDITION
  const { classId, teacherId, search } = queryParams;
  const chosenClass = classId && /^[1-9]\d*$/.test(classId) && Number(classId) <= 2147483647 ? Number(classId) : -1;
  const classScope: Prisma.ClassWhereInput = {
    schoolId,
    ...(role === "parent" ? { students: { some: { schoolId, parentId: user.id } } }
      : role === "student" ? { students: { some: { schoolId, id: user.id } } } : {}),
  };
  const query: Prisma.ResourceWhereInput = {
    schoolId,
    lesson: {
      schoolId, class: classScope, teacher: { schoolId }, subject: { schoolId },
      ...(classId ? { classId: chosenClass } : {}), ...(teacherId ? { teacherId } : {}),
    },
  };
  if (search) query.OR = [
    { title: { contains: search, mode: "insensitive" } },
    { lesson: { subject: { name: { contains: search, mode: "insensitive" } } } },
  ];

  const renderRow = (item: ResourceList) => (
    <tr
      key={item.id}
      className="text-sm text-slate-600 transition-colors hover:bg-slate-50"
    >
      <td className="px-6 py-4">
        <div className="flex flex-col">
          <span className="font-medium text-slate-900">{item.title}</span>
        </div>
      </td>
      <td className="px-6 py-4">{getSubjectName(item.lesson.subject.name, locale)}</td>
      <td className="hidden px-6 py-4 md:table-cell">{item.lesson.class.name}</td>
      <td className="hidden px-6 py-4 lg:table-cell">
        {item.lesson.teacher?.name + " " + item.lesson.teacher?.surname}
      </td>
      <td className="hidden px-6 py-4 md:table-cell">
        {new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(item.createdAt))}
      </td>
      <td className="px-6 py-4">
        <div className="flex items-center justify-end gap-2">
          <ResourceDetailsModal item={item} />
          {(role === "admin" || (role === "teacher" && user.id === item.lesson.teacherId)) && (
            <>
              <FormModal
                table="resource"
                type="update"
                data={item}
                trigger={
                  <button aria-label={t.announcementsPage.actions.edit} className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-900">
                    <Pencil size={14} strokeWidth={2} />
                  </button>
                }
              />
              <FormModal
                table="resource"
                type="delete"
                id={item.id}
                trigger={
                  <button aria-label={t.announcementsPage.actions.delete} className="group flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-rose-500 transition hover:border-rose-200 hover:bg-rose-50">
                    <Trash2 size={16} strokeWidth={2} className="group-hover:text-rose-600" />
                  </button>
                }
              />
            </>
          )}
        </div>
      </td>
    </tr>
  );

  const fetchResources = () => Promise.all([
    prisma.resource.findMany({
      where: query,
      include: { lesson: { select: {
        classId: true, teacherId: true,
        subject: { select: { name: true } }, class: { select: { name: true } },
        teacher: { select: { name: true, surname: true } },
      } } },
      orderBy: { createdAt: "desc" }, take: ITEM_PER_PAGE, skip: ITEM_PER_PAGE * (p - 1),
    }),
    prisma.resource.count({ where: query }),
  ]);
  const [data, count] = role === "admin" || role === "teacher"
    ? await getCachedTenantData(schoolId, "resources", ["resources_v2", p, JSON.stringify(queryParams)], fetchResources, 300)
        .catch(() => fetchResources())
    : await fetchResources();

  const classes = await prisma.class.findMany({
    where: classScope, select: { id: true, name: true }, orderBy: { name: "asc" },
  }).catch(() => [] as Array<{ id: number; name: string }>);

  return (
    <OperationsListShell
      icon={<BookOpen size={21} />}
      title={t.resourcesPage?.title || "Course Resources"}
      subtitle={t.resourcesPage.form.subtitle}
      count={count}
      totalLabel={t.announcementsPage.total}
      action={(role === "admin" || role === "teacher") ? <FormModal table="resource" type="create" trigger={
        <button className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition hover:bg-blue-700">
          <Plus size={17} />{t.resourcesPage.form.createTitle}
        </button>
      } /> : undefined}
      filters={<OperationsFilters classes={classes} defaultSearch={queryParams.search} defaultClass={queryParams.classId} searchPlaceholder={t.navbar.search} allClassesLabel={t.assignmentsPage.modal.allClasses} />}
      pagination={<Pagination page={p} count={count} />}
    >
      <Table columns={columns} renderRow={renderRow} data={data} emptyState={<div><BookOpen className="mx-auto mb-3 text-slate-300" size={30} /><p className="text-sm text-slate-500">{t.resourcesPage.empty}</p></div>} />
    </OperationsListShell>
  );
};

export default ResourceListPage;
