import prisma from "@/lib/prisma";
import { getCachedTenantData } from "@/lib/cache";
import { supabaseAdmin } from "@/utils/supabase/admin";

import { getRole } from "@/lib/role";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import TableSearch from "@/components/TableSearch";
import Pagination from "@/components/Pagination";
import { ITEM_PER_PAGE } from "@/lib/settings";
import AuditFilter from "@/components/AuditFilter";
import Image from "next/image";
import AuditLogTableClient from "./AuditLogTableClient";
import { cookies } from "next/headers";
import { translations, Locale } from "@/lib/translations";

// Re-defining columns to match the high-fidelity version
const getColumns = (t: any) => [
  { header: t.auditLogPage.table.action, accessor: "action" },
  { header: t.auditLogPage.table.performedBy, accessor: "performedBy", className: "hidden md:table-cell" },
  { header: t.auditLogPage.table.entity, accessor: "entityType", className: "hidden md:table-cell" },
  { header: t.auditLogPage.table.description, accessor: "description" },
  { header: t.auditLogPage.table.amount, accessor: "amount", className: "hidden md:table-cell text-right" },
  { header: t.auditLogPage.table.logTime, accessor: "timestamp", className: "hidden lg:table-cell whitespace-nowrap" },
];

const AuditPage = async (
  props: {
    searchParams?: Promise<{ [key: string]: string | undefined }>;
  }
) => {
  const searchParams = await props.searchParams;
  const rawLocale = (await cookies()).get("NEXT_LOCALE")?.value || "en";
  const locale = (["en", "fr", "ar"].includes(rawLocale) ? rawLocale : "en") as Locale;
  const t = translations[locale] || translations.en;
  const role = await getRole();
  if (role !== "admin") redirect(`/${role || "sign-in"}`);

  const safeSearchParams = searchParams || {};
  const { page, search, user: filterUser, action: actionType, from, to } = safeSearchParams;
  const requestedPage = Number(page ?? 1);
  const p = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  // URL QUERY PARAMS CONDITION
  const { getSchoolId } = await import("@/lib/school");
  const schoolId = await getSchoolId();

  const query: Prisma.AuditLogWhereInput = {
    schoolId,
  };

  if (search) {
    query.OR = [
      { action: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } },
      { entityType: { contains: search, mode: "insensitive" } },
      { performedBy: { contains: search, mode: "insensitive" } },
    ];
  }

  if (filterUser) query.performedBy = { contains: filterUser, mode: "insensitive" };
  if (actionType) query.action = actionType;
  if (from || to) {
    query.timestamp = {
      ...(from && { gte: new Date(from) }),
      ...(to && { lte: new Date(to + "T23:59:59") }),
    };
  }

  const cached = await getCachedTenantData(
    schoolId,
    "dashboard",
    [p, search, actionType, filterUser, from, to, schoolId],
    () => prisma.$transaction([
      prisma.auditLog.findMany({
        where: query,
        take: ITEM_PER_PAGE,
        skip: ITEM_PER_PAGE * (p - 1),
        orderBy: { timestamp: "desc" },
      }),
      prisma.auditLog.count({ where: query }),
    ]),
    120
  ).catch(() => null);

  const [logs, count] = Array.isArray(cached) && cached.length === 2 ? cached : await prisma.$transaction([
    prisma.auditLog.findMany({
      where: query,
      take: ITEM_PER_PAGE,
      skip: ITEM_PER_PAGE * (p - 1),
      orderBy: { timestamp: "desc" },
    }),
    prisma.auditLog.count({ where: query }),
  ]);

  if (p > Math.max(1, Math.ceil(count / ITEM_PER_PAGE))) {
    const filters = new URLSearchParams();
    for (const [key, value] of Object.entries(safeSearchParams)) {
      if (key !== "page" && value) filters.set(key, value);
    }
    const queryString = filters.toString();
    redirect(queryString ? `/admin/audit?${queryString}` : "/admin/audit");
  }

  // Resolve Performer IDs to Human-Readable Names and Roles
  const uniqueIds = Array.from(new Set(logs.map((l) => l.performedBy).filter((id) => id && id !== "unknown")));
  const performerMap: Record<string, any> = {};

  performerMap["system"] = {
    name: "Système",
    email: "Automatique",
    role: "Système",
    avatar: null,
  };

  // Pre-resolve AI / Telegram performers
  uniqueIds.forEach((uid) => {
    const lower = uid.toLowerCase();
    if (
      lower.includes("telegram") ||
      lower.includes("hnia") ||
      lower.includes("snapschool ai") ||
      lower.includes("ai (")
    ) {
      const adminMatch = uid.match(/\((?:Telegram \/ )?(.*?)\)/i);
      const adminName = adminMatch ? adminMatch[1] : null;

      performerMap[uid] = {
        name: "Hnia AI (Telegram)",
        email: adminName ? `Par ${adminName}` : "Assistant Telegram",
        role: "Assistant IA",
        avatar: "/hnia_mascot_icon.png",
        isAI: true,
        adminName,
      };
    }
  });

  if (uniqueIds.length > 0) {
    try {
      // 1. Check Prisma tables for matching profiles
      const [dbAdmins, dbTeachers, dbParents, dbStaff] = await Promise.all([
        prisma.admin.findMany({
          where: { id: { in: uniqueIds }, schoolId },
          select: { id: true, name: true, surname: true, username: true, email: true, img: true },
        }),
        prisma.teacher.findMany({
          where: { id: { in: uniqueIds }, schoolId },
          select: { id: true, name: true, surname: true, username: true, phone: true, img: true },
        }),
        prisma.parent.findMany({
          where: { id: { in: uniqueIds }, schoolId },
          select: { id: true, name: true, surname: true, username: true, phone: true, img: true },
        }),
        prisma.staff.findMany({
          where: { id: { in: uniqueIds }, schoolId },
          select: { id: true, name: true, surname: true, username: true, role: true, img: true },
        }),
      ]);

      dbAdmins.forEach((a) => {
        const fullName = [a.name, a.surname].filter(Boolean).join(" ").trim();
        performerMap[a.id] = {
          name: fullName || a.username || (a.email ? a.email.split("@")[0] : "Administrateur"),
          email: a.email || "Administrateur",
          role: "Administrateur",
          avatar: a.img || null,
        };
      });

      dbTeachers.forEach((t) => {
        const fullName = [t.name, t.surname].filter(Boolean).join(" ").trim();
        performerMap[t.id] = {
          name: fullName || t.username || "Enseignant",
          email: t.phone || "Enseignant",
          role: "Enseignant",
          avatar: t.img || null,
        };
      });

      dbParents.forEach((p) => {
        const fullName = [p.name, p.surname].filter(Boolean).join(" ").trim();
        performerMap[p.id] = {
          name: fullName || p.username || "Parent",
          email: p.phone || "Parent",
          role: "Parent",
          avatar: p.img || null,
        };
      });

      dbStaff.forEach((s) => {
        const fullName = [s.name, s.surname].filter(Boolean).join(" ").trim();
        performerMap[s.id] = {
          name: fullName || s.username || "Personnel",
          email: s.role || "Personnel",
          role: s.role || "Personnel",
          avatar: s.img || null,
        };
      });

      // 2. Query Supabase Auth Admin for remaining unresolved IDs
      const unresolvedIds = uniqueIds.filter((uid) => !performerMap[uid] && uid !== "system");

      if (unresolvedIds.length > 0) {
        await Promise.all(
          unresolvedIds.map(async (uid) => {
            try {
              const res = await supabaseAdmin.auth.admin.getUserById(uid);
              const user = res.data?.user;
              if (user) {
                const meta = user.user_metadata || {};
                const nameFromMeta =
                  [meta.firstName, meta.lastName].filter(Boolean).join(" ").trim() ||
                  meta.name ||
                  meta.full_name ||
                  meta.username;
                const email = user.email || "";
                const nameFromEmail = email ? email.split("@")[0] : null;

                performerMap[uid] = {
                  name: nameFromMeta || nameFromEmail || "Administrateur",
                  email: email || "Administrateur",
                  avatar: meta.imageUrl || meta.avatar_url || null,
                  role: (meta.role as string) || "Administrateur",
                };
                return;
              }
            } catch (err) {
              // Ignore single resolution failure
            }

            performerMap[uid] = {
              name: "Administrateur",
              email: "Admin",
              role: "Administrateur",
              avatar: null,
            };
          })
        );
      }
    } catch (e) {
      console.error("Performer resolution error:", e);
    }
  }

  return (
    <section className="ss-panel min-w-0 p-4 sm:p-6 lg:mx-4">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="min-w-0 space-y-1">
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-800">
            {t.auditLogPage.pageTitle}
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">{count}</span>
          </h1>
          <p className="text-sm text-slate-500 font-medium mt-1">{t.auditLogPage.pageDesc}</p>
        </div>
        <div className="flex max-w-full flex-wrap items-center justify-end gap-3">
          <TableSearch />
          <div className="flex items-center gap-3 self-end md:self-auto">
            <AuditFilter />
            <div className="w-px h-6 bg-slate-200 hidden md:block" />
            <button className="w-9 h-9 flex items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors shadow-sm">
              <Image src="/sort.png" alt="" width={14} height={14} className="opacity-70" />
            </button>
          </div>
        </div>
      </div>
      {logs.length ? (
        <div className="overflow-hidden rounded-xl border border-slate-100">
          <AuditLogTableClient logs={logs} performerMap={performerMap} columns={getColumns(t)} locale={locale} />
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
          {locale === "fr" ? "Aucune entrée dans le journal d’audit." : locale === "ar" ? "لا توجد سجلات تدقيق." : "No audit entries found."}
        </p>
      )}
      {count > ITEM_PER_PAGE && <Pagination page={p} count={count} />}
    </section>
  );
};

export default AuditPage;
