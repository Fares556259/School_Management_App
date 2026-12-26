/** Existing attachments are a comma-separated list of URLs. Never send private documents to a third-party viewer. */
export function attachmentInfo(raw: string) {
  const url = raw.trim();
  if (!/^(https?:\/\/|\/(?!\/))/i.test(url) || /[\\\u0000-\u001f]/.test(url)) return null;
  try {
    const path = new URL(url, "https://local.invalid").pathname;
    const name = decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
    if (!name) return null;
    const extension = name.match(/\.([a-z0-9]{1,10})$/i)?.[1]?.toLowerCase();
    const kind = extension === "pdf" ? "pdf"
      : extension && ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp"].includes(extension)
        ? "image" : "document";
    return { url, name, extension, kind } as const;
  } catch {
    return null;
  }
}

export async function downloadAttachment(url: string) {
  const file = attachmentInfo(url);
  if (!file) throw new Error("invalid-attachment");
  const response = await fetch(file.url);
  if (!response.ok) throw new Error("unavailable-attachment");
  const blob = await response.blob();
  if (!blob.size || /^text\/html/i.test(blob.type)) throw new Error("invalid-attachment");
  return { blob, name: file.name };
}

export const attachmentCopy = {
  fr: { download: "Télécharger", failed: "Fichier inaccessible. Vérifiez vos droits ou réessayez.", preview: "Aperçu indisponible", open: "Ouvrir le fichier", all: "Tout voir", missing: "Aucun fichier joint", file: "Fichier", close: "Fermer", next: "Suivant", previous: "Précédent" },
  en: { download: "Download", failed: "File unavailable. Check your access or try again.", preview: "Preview unavailable", open: "Open file", all: "View all", missing: "No files attached", file: "File", close: "Close", next: "Next", previous: "Previous" },
  ar: { download: "تنزيل", failed: "تعذّر الوصول إلى الملف. تحقق من الصلاحيات أو أعد المحاولة.", preview: "المعاينة غير متاحة", open: "فتح الملف", all: "عرض الكل", missing: "لا توجد مرفقات", file: "ملف", close: "إغلاق", next: "التالي", previous: "السابق" },
};
