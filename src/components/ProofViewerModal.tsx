"use client";

import { useEffect, useState } from "react";
import { attachmentInfo, attachmentCopy, downloadAttachment } from "@/lib/attachment";
import { useLanguage } from "@/lib/translations/LanguageContext";
import { motion, AnimatePresence } from "framer-motion";
import { Download, X, ChevronLeft, ChevronRight, FileText, FileX } from "lucide-react";

interface ProofViewerModalProps {
  urls: string[];
  initialIndex?: number;
  isOpen: boolean;
  onClose: () => void;
}

export function ProofViewerModal({
  urls,
  initialIndex = 0,
  isOpen,
  onClose,
}: ProofViewerModalProps) {
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const [broken, setBroken] = useState("");
  const [failed, setFailed] = useState("");
  const { locale } = useLanguage();
  const copy = attachmentCopy[locale];
  useEffect(() => {
    if (isOpen) {
      setActiveIndex(initialIndex);
      setBroken("");
      setFailed("");
    }
  }, [isOpen, initialIndex]);

  if (!isOpen || urls.length === 0) return null;

  const safeIndex = Math.min(Math.max(0, activeIndex), urls.length - 1);
  const currentUrl = urls[safeIndex];
  if (!currentUrl) return null;

  const file = attachmentInfo(currentUrl);
  const handleDownload = async (url: string) => {
    setFailed("");
    try {
      const { blob, name: filename } = await downloadAttachment(url);
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    } catch {
      setFailed(url);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-md flex items-center justify-center"
        onClick={onClose}
      >
        {/* Top Controls Bar */}
        <div
          className="absolute top-0 left-0 right-0 p-6 flex justify-between items-center z-20"
          onClick={(e) => e.stopPropagation()}
        >
          <div dir="ltr" className="text-white/80 font-medium text-sm bg-black/40 px-3.5 py-1.5 rounded-lg backdrop-blur-md border border-white/10 shadow-lg">
            {safeIndex + 1} / {urls.length}
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void handleDownload(currentUrl);
              }}
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center backdrop-blur-sm transition-all shadow-md"
              title={copy.download} disabled={!file}
            >
              <Download size={20} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center backdrop-blur-sm transition-all shadow-md"
              title={copy.close}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Navigation Arrows */}
        {urls.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveIndex((prev) => (prev - 1 + urls.length) % urls.length);
              }}
              className="absolute left-6 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-md transition-all z-20 shadow-lg"
              title={copy.previous}
            >
              <ChevronLeft size={24} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveIndex((prev) => (prev + 1) % urls.length);
              }}
              className="absolute right-6 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-md transition-all z-20 shadow-lg"
              title={copy.next}
            >
              <ChevronRight size={24} />
            </button>
          </>
        )}

        {/* Content Display */}
        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.95, opacity: 0 }}
          className="w-full h-full max-w-6xl max-h-[88vh] p-8 md:p-16 flex items-center justify-center z-10"
          onClick={(e) => e.stopPropagation()}
        >
          {failed === currentUrl && <p role="alert" className="absolute bottom-4 rounded bg-rose-50 px-4 py-2 text-sm text-rose-800">{copy.failed}</p>}
          {!file ? <p role="alert" className="text-white">{copy.failed}</p>
            : file.kind === "document" || broken === currentUrl ? (
              <div className="flex max-w-sm flex-col items-center gap-3 rounded-xl bg-white p-6 text-center text-slate-800">
                <FileText aria-hidden="true" size={34} />
                <bdi className="max-w-full break-all text-sm font-medium">{file.name}</bdi>
                <p className="text-sm text-slate-500">{copy.preview}</p>
                <button type="button" className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white" onClick={() => void handleDownload(currentUrl)}>{copy.download}</button>
                <a href={file.url} rel="noopener noreferrer" target="_blank" className="text-sm text-blue-700 underline">{copy.open}</a>
              </div>
            ) : file.kind === "pdf" ? (
            <iframe
              src={currentUrl}
              className="w-full h-full bg-white rounded-xl shadow-2xl border border-white/20"
              title={copy.file + " PDF"} onError={() => setBroken(currentUrl)}
            />
          ) : (
            <img
              src={currentUrl}
              alt={file.name} onError={() => setBroken(currentUrl)}
              style={{
                maxWidth: "100%",
                maxHeight: "85vh",
                objectFit: "contain",
              }}
              className="rounded-xl shadow-2xl border border-white/10"
            />
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}

export function ProofViewerButton({
  proofUrl,
  viewText = "View Proof",
  missingText = "Missing Proof",
}: {
  proofUrl?: string | null;
  viewText?: string;
  missingText?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  const urls = proofUrl ? proofUrl.split(",").filter(Boolean) : [];

  if (urls.length === 0) {
    return (
      <div className="flex items-center gap-1.5 text-rose-500 bg-rose-50 border border-rose-100 px-2.5 py-1 rounded-md w-max">
        <FileX className="w-3.5 h-3.5 opacity-70" />
        <span className="text-xs font-semibold">{missingText}</span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setActiveIdx(0);
          setIsOpen(true);
        }}
        className="flex items-center gap-1.5 text-emerald-600 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md w-max hover:bg-emerald-100 hover:shadow-sm transition-all"
      >
        <FileText className="w-3.5 h-3.5" />
        <span className="text-xs font-semibold">
          {viewText} {urls.length > 1 ? `(${urls.length})` : ""}
        </span>
      </button>

      <ProofViewerModal
        urls={urls}
        initialIndex={activeIdx}
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
      />
    </>
  );
}
