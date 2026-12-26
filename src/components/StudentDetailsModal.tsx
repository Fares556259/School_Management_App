"use client";

import { useLanguage } from "@/lib/translations/LanguageContext";
import { useState } from "react";
import { Eye, X, ExternalLink } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import Image from "next/image";
import Link from "next/link";
import PaymentTimeline from "@/components/PaymentTimeline";
import { getUserAvatar } from "@/lib/avatar";

interface StudentDetailsModalProps {
  student: {
    id: string;
    username: string;
    name: string;
    surname: string;
    phone: string | null;
    address: string;
    img: string | null;
    birthday: Date | string | null;
    sex: "MALE" | "FEMALE";
    bloodType: string;
    createdAt: Date | string;
    nationalId?: string | null;
    parent?: {
      name: string;
      surname: string;
      phone: string;
      username?: string | null;
      address?: string | null;
    } | null;
    payments?: any[];
  };
  className: string;
  schoolName?: string;
  adminName?: string;
}

export default function StudentDetailsModal({
  student,
  className,
  schoolName,
  adminName,
}: StudentDetailsModalProps) {
  const [open, setOpen] = useState(false);

  const { locale, t } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;

  // Dates of birth are UTC calendar dates, enrollment timestamps use school time.
  const formatDate = (dateVal: Date | string | null, birthday = false) => {
    if (!dateVal) return "—";
    try {
      const d = new Date(dateVal);
      return new Intl.DateTimeFormat(locale === "ar" ? "ar-TN" : locale === "fr" ? "fr-FR" : "en-GB", { timeZone: birthday ? "UTC" : "Africa/Tunis" }).format(d);
    } catch {
      return "-";
    }
  };

  return (
    <>
      {/* TRIGGER EYE ICON BUTTON */}
      <button
        onClick={() => setOpen(true)}
        className="w-8 h-8 flex items-center justify-center rounded-[6px] bg-[#ffffff] border border-[#dddddd] shadow-sm hover:bg-[#f8fafc] transition-colors text-[#41454d]"
        title={tr("Fiche de l’élève", "Student details", "تفاصيل التلميذ")}
      >
        <Eye size={16} strokeWidth={2} />
      </button>

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4" lang={locale} dir={locale === "ar" ? "rtl" : "ltr"}>
            {/* BACKDROP */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              className="absolute inset-0 bg-[#181d26]/40 backdrop-blur-sm"
            />

            {/* MODAL WINDOW */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-[12px] w-full max-w-3xl shadow-xl flex flex-col max-h-[90vh] overflow-hidden z-10 text-start"
            >
              {/* HEADER */}
              <div className="px-6 py-4 border-b border-[#dddddd] flex items-center justify-between">
                <div>
                  <h3 className="text-[20px] font-medium text-[#181d26] tracking-tight leading-none mb-1.5">
                    {tr("Fiche de l’élève", "Student details", "تفاصيل الطالب")}
                  </h3>
                  <div className="flex items-center gap-2 text-[13px] font-normal text-[#41454d]">
                    <span>{tr("Élèves", "Students", "الطلاب")}</span>
                    <span className="text-[#9297a0]">/</span>
                    <Link
                      href={`/list/students/${student.id}`}
                      className="text-blue-600 hover:underline flex items-center gap-1 font-medium"
                    >
                      <span>{student.name} {student.surname}</span>
                      <ExternalLink size={12} />
                    </Link>
                  </div>
                </div>
                <button
                  onClick={() => setOpen(false)}
                  aria-label={t.crud.cancel}
                  className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-[#f8fafc] text-[#181d26] transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              {/* CARD SPLIT CONTENT AREA */}
              <div className="flex-1 overflow-y-auto bg-white custom-scrollbar">
                <div className="p-5 flex flex-col md:flex-row gap-5 min-h-full items-stretch">
                
                  {/* RIGHT CARD: ABOUT ME (In RTL this appears on the right) */}
                  <div className="flex-1 bg-[#f8fafc] p-5 rounded-[12px] flex flex-col gap-5">
                  <div className="flex items-center gap-4">
                    <div className="w-16 h-16 rounded-full overflow-hidden relative border border-[#dddddd] bg-white shrink-0">
                      <Image
                        src={getUserAvatar(student.img, "student", student.sex)}
                        alt={`${student.name} ${student.surname}`}
                        fill
                        className="object-cover"
                      />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[20px] font-medium text-[#181d26] leading-tight">
                        {student.name} {student.surname}
                      </span>
                      <span className="text-[13px] font-normal text-[#41454d] mt-1">
                        {tr("Élève /", "Student /", "طالب /")} {className}
                      </span>
                    </div>
                  </div>

                  <div className="border-t border-[#dddddd] pt-5">
                    <h4 className="text-[18px] font-medium text-[#181d26] mb-5">
                      {tr("Informations générales", "General information", "معلومات عامة")}
                    </h4>
                    
                    <div className="grid grid-cols-2 gap-y-5 gap-x-5">
                      <div className="flex flex-col">
                        <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Prénom", "First name", "الاسم")}</span>
                        <span className="text-[14px] font-medium text-[#181d26]">{student.name}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Nom de famille", "Last name", "اللقب")}</span>
                        <span className="text-[14px] font-medium text-[#181d26]">{student.surname}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Date de naissance", "Date of birth", "تاريخ الولادة")}</span>
                        <span className="text-[14px] font-medium text-[#181d26]">{formatDate(student.birthday, true)}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Sexe", "Sex", "الجنس")}</span>
                        <span className="text-[14px] font-medium text-[#181d26] capitalize">{student.sex === "MALE" ? tr("Garçon", "Male", "ذكر") : tr("Fille", "Female", "أنثى")}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Classe", "Class", "القسم")}</span>
                        <span className="text-[14px] font-medium text-[#181d26]">{className}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Date d’inscription", "Enrollment date", "تاريخ التسجيل")}</span>
                        <span className="text-[14px] font-medium text-[#181d26]">{formatDate(student.createdAt)}</span>
                      </div>
                      {student.nationalId && (
                        <div className="flex flex-col col-span-2 bg-blue-50/70 p-3 rounded-lg border border-blue-200">
                          <span className="text-[12px] font-bold text-blue-800 mb-0.5">{tr("Identifiant unique", "National student ID", "المعرف التربوي (الوطني)")}</span>
                          <span className="text-[15px] font-mono font-bold text-blue-900 tracking-wider">
                            🆔 {student.nationalId}
                          </span>
                        </div>
                      )}
                      <div className="flex flex-col">
                        <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Identifiant élève", "Student ID", "معرف الطالب")}</span>
                        <span className="text-[14px] font-medium text-[#181d26] truncate" title={student.id}>
                          {student.id.substring(0, 8)}...
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* LEFT CARD: CONTACT INFORMATION */}
                <div className="flex-1 bg-[#f8fafc] p-5 rounded-[12px] flex flex-col gap-5">
                  <div>
                    <h4 className="text-[18px] font-medium text-[#181d26] mb-1">
                      {tr("Coordonnées", "Contact details", "معلومات الاتصال")}
                    </h4>
                    <span className="text-[13px] font-normal text-[#41454d]">
                      {tr("Moyens de contact", "Contact information", "قنوات الاتصال الأساسية")}
                    </span>
                  </div>

                  <div className="border-t border-[#dddddd] pt-5 flex flex-col gap-5">
                    <div className="grid grid-cols-2 gap-y-5 gap-x-5">
                      <div className="flex flex-col col-span-2">
                        <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Téléphone de l’élève", "Student phone", "هاتف الطالب")}</span>
                        <span className="text-[14px] font-medium text-[#181d26]" dir="ltr" style={{textAlign: locale === "ar" ? "right" : "left"}}>{student.phone || "-"}</span>
                      </div>
                      <div className="flex flex-col col-span-2">
                        <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Adresse", "Home address", "عنوان السكن")}</span>
                        <span className="text-[14px] font-medium text-[#181d26] leading-snug">{student.address || "-"}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[12px] font-medium text-[#41454d] mb-2">{tr("Identifiant", "Username", "اسم المستخدم")}</span>
                        <span className="font-medium text-[#1b61c9] bg-[#f8fafc] border border-[#dddddd] px-2.5 py-1 rounded-[6px] text-[13px] w-fit" dir="ltr">
                          @{student.username}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                </div>

                {/* ROW 2: PARENT INFORMATION */}
                <div className="px-5 pb-5">
                  <div className="bg-[#f8fafc] p-5 rounded-[12px] flex flex-col gap-5">
                    <div>
                      <h4 className="text-[18px] font-medium text-[#181d26] mb-1">{tr("Parent", "Guardian", "الولي")}</h4>
                      <span className="text-[13px] font-normal text-[#41454d]">{tr("Coordonnées du parent", "Guardian contact details", "تفاصيل الاتصال بالولي")}</span>
                    </div>
                    <div className="border-t border-[#dddddd] pt-5">
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-y-5 gap-x-5">
                        <div className="flex flex-col">
                          <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Nom complet", "Full name", "الاسم الكامل")}</span>
                          <span className="text-[14px] font-medium text-[#181d26]">{student.parent ? `${student.parent.name} ${student.parent.surname}` : tr("Non renseigné", "Not provided", "غير مدرج")}</span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Téléphone", "Phone", "رقم الهاتف")}</span>
                          <span className="text-[14px] font-medium text-[#181d26]" dir="ltr" style={{textAlign: locale === "ar" ? "right" : "left"}}>{student.parent?.phone || "-"}</span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Identifiant", "Username", "اسم المستخدم")}</span>
                          <span className="text-[14px] font-medium text-[#181d26]" dir="ltr" style={{textAlign: locale === "ar" ? "right" : "left"}}>{student.parent?.username ? `@${student.parent.username}` : "-"}</span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[12px] font-medium text-[#41454d] mb-1">{tr("Adresse", "Address", "العنوان")}</span>
                          <span className="text-[14px] font-medium text-[#181d26]">{student.parent?.address || "-"}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* ROW 3: PAYMENT TIMELINE */}
                <div className="px-5 pb-5">
                  <div className="bg-[#f8fafc] p-5 rounded-[12px] flex flex-col gap-5">
                    <div>
                      <h4 className="text-[18px] font-medium text-[#181d26] mb-1">{tr("Historique des paiements", "Payment history", "السجل المالي")}</h4>
                      <span className="text-[13px] font-normal text-[#41454d]">{tr("Échéancier de l’année scolaire en cours", "Current school year installments", "الجدول الزمني للأقساط للسنة الدراسية الحالية")}</span>
                    </div>
                    <div className="overflow-x-auto border-t border-[#dddddd] pt-5">
                      {student.payments && student.payments.length > 0 ? (
                        <PaymentTimeline 
                          payments={student.payments} 
                          student={student} 
                          schoolName={schoolName}
                          adminName={adminName}
                        />
                      ) : (
                        <span className="text-[14px] text-[#41454d]">{tr("Aucun paiement enregistré.", "No payments recorded.", "لم يتم العثور على سجلات دفع.")}</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* FOOTER */}
              <div className="px-6 py-4 border-t border-[#dddddd] flex items-center justify-between gap-3 bg-white">
                <Link
                  href={`/list/students/${student.id}`}
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-[10px] text-[13px] font-medium transition-colors shadow-sm flex items-center gap-2"
                >
                  <span>{tr("Profil complet", "Full profile", "الملف الشخصي الكامل")}</span>
                  <ExternalLink size={15} />
                </Link>
                <button
                  onClick={() => setOpen(false)}
                  className="px-5 py-2.5 bg-[#181d26] text-white hover:bg-[#0d1218] rounded-[10px] text-[14px] font-medium transition-colors shadow-sm"
                >
                  {tr("Fermer", "Close", "إغلاق")}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
