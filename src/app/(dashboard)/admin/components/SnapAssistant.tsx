"use client";

import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MessageCircle, X, Send, Sparkles, Minus, Maximize2, Camera } from 'lucide-react';
import Image from 'next/image';
import ReactMarkdown from 'react-markdown';
import { upsertConversation, isAIQuotaReached, getAIContext } from '../actions/aiActions';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/lib/translations/LanguageContext';
import { Lock, CheckCircle, AlertTriangle, Trash2, Settings, Receipt, HandCoins, LineChart, Megaphone, Check } from 'lucide-react';
import { sendHniaWebMessage, decideHniaWebAction, selectHniaWebStudent } from '../actions/hniaActions';
import type { ActionCardData } from '@/lib/agent/actionCards';
import remarkGfm from 'remark-gfm';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  image?: string;
  runtimeConversationId?: string;
  reviewedAction?: ActionCardData;
  studentChoices?: { readId: string; rows: { studentId: string; title: string; subtitle?: string }[] };
}

interface SnapAssistantProps {
  context: any;
  fullPage?: boolean;
  initialOpen?: boolean;
  onSaved?: (id: string, messages: Message[], title: string) => void;
  onBusyChange?: (busy: boolean) => void;
  sessionTitle?: string;
  onUsageUpdate?: () => void;
  initialMessages?: Message[];
  activeSessionId?: string;
  month?: number;
  year?: number;
}

const SnapAssistant: React.FC<SnapAssistantProps> = ({ 
  context, 
  fullPage = false,
  initialOpen = false,
  onSaved, onBusyChange, sessionTitle,
  onUsageUpdate,
  initialMessages = [],
  activeSessionId = "new",
  month = new Date().getMonth() + 1,
  year = new Date().getFullYear()
}) => {
  const router = useRouter();
  const { locale, t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(initialOpen || fullPage);
  const [isLocked, setIsLocked] = useState(false);
  const [activeContext, setActiveContext] = useState(context);
  const [isContextLoading, setIsContextLoading] = useState(false);
  
  const [quota, setQuota] = useState(10);
  const [isExecuting, setIsExecuting] = useState(false);

  const handleReviewedDecision = async (index: number, action: 'confirm' | 'cancel') => {
    const card = messages[index]?.reviewedAction;
    if (!card || isExecuting || isLoading) return;
    setIsExecuting(true);
    onBusyChange?.(true);
    try {
      const result = await decideHniaWebAction({ toolCallId: card.toolCallId, reviewFingerprint: card.reviewFingerprint, action });
      await saveTurn([
        ...messages.map((message, at) => at === index
          ? { ...message, reviewedAction: 'proposal' in result && result.proposal ? result.proposal : 'actionStatus' in result && result.actionStatus === 'PENDING' ? message.reviewedAction : undefined }
          : message),
        { role: 'assistant', content: result.message, runtimeConversationId: messages[index]?.runtimeConversationId },
      ]);
      if (result.success) router.refresh();
    } catch {
      setMessages(previous => [...previous, { role: 'assistant', content: 'Impossible de vérifier cette décision.' }]);
    } finally {
      setIsExecuting(false);
      onBusyChange?.(false);
    }
  };

  const handleStudentChoice = async (readId: string, studentId: string) => {
    if (isExecuting || isLoading) return;
    setIsExecuting(true);
    onBusyChange?.(true);
    try {
      const response = await selectHniaWebStudent({ readId, studentId, task: 'profile' });
      const entry: Message = { role: 'assistant', content: response.message,
        runtimeConversationId: 'conversationId' in response ? response.conversationId : undefined,
        reviewedAction: 'pendingConfirmation' in response ? response.pendingConfirmation : undefined };
      await saveTurn([...messages, entry]);
    } catch {
      setMessages(previous => [...previous, { role: 'assistant', content: 'Impossible de vérifier cette sélection.' }]);
    } finally {
      setIsExecuting(false);
      onBusyChange?.(false);
    }
  };

  const renderStudentChoices = (choices: NonNullable<Message['studentChoices']>) => (
    <ul className="mt-2">
      {choices.rows.map(row => (
        <li key={row.studentId}>
          <button type="button" disabled={isExecuting || isLoading} onClick={() => void handleStudentChoice(choices.readId, row.studentId)}>
            {row.title}{row.subtitle ? ` · ${row.subtitle}` : ''}
          </button>
        </li>
      ))}
    </ul>
  );

  const renderReviewedAction = (card: ActionCardData, index: number) => (
    <div className="mt-3 rounded-lg border p-3">
      <p className="font-semibold">{card.actionTitle}</p>
      {card.fields?.map(field => <p key={field.label}>{field.label} · {field.value}</p>)}
      <div className="mt-3 flex gap-3">
        <button type="button" disabled={isExecuting || isLoading} onClick={() => void handleReviewedDecision(index, 'confirm')}>Confirmer</button>
        <button type="button" disabled={isExecuting || isLoading} onClick={() => void handleReviewedDecision(index, 'cancel')}>Annuler</button>
      </div>
    </div>
  );


  const [messages, setMessages] = useState<Message[]>(
    initialMessages.length > 0 
      ? initialMessages 
      : [{ role: 'assistant', content: t.zbiba.welcome }]
  );
  
  const [currentSessionId, setCurrentSessionId] = useState(activeSessionId);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const compressImage = (dataUrl: string, maxWidth = 1024): Promise<string> => {
    return new Promise((resolve) => {
      const img = new window.Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height *= maxWidth / width;
            width = maxWidth;
          }
        } else {
          if (height > maxWidth) {
            width *= maxWidth / height;
            height = maxWidth;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = dataUrl;
    });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading, selectedImage]);

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const compressed = await compressImage(reader.result as string);
        setSelectedImage(compressed);
      };
      reader.readAsDataURL(file);
    }
  };

  const saveTurn = async (next: Message[]) => {
    setMessages(next);
    const first = next.find(message => message.role === 'user')?.content || 'Hnia';
    const title = sessionTitle || (first.length > 30 ? first.slice(0, 30) + '…' : first);
    // Never persist inline uploads, including a previous turn whose upload failed.
    const history = next.map(message => message.image?.startsWith('data:')
      ? { ...message, image: undefined } : message);
    try {
      const saved = await upsertConversation({
        id: currentSessionId === 'new' ? undefined : currentSessionId,
        title, messages: history, month, year,
      });
      if (!saved.success || !saved.conversation) throw new Error('History unavailable');
      setCurrentSessionId(saved.conversation.id);
      onSaved?.(saved.conversation.id, history, title);
    } catch {
      setMessages(previous => [...previous, { role: 'assistant', content: 'Historique non enregistré. La réponse reste visible ici.' }]);
    }
  };

  const handleSend = async () => {
    if (isExecuting || isLocked || (!input.trim() && !selectedImage) || isLoading) return;

    const userMessage = input.trim();
    const currentImage = selectedImage; // Store locally for this async operation
    const imageBase64 = currentImage ? currentImage.split(',')[1] : undefined;

    setMessages(prev => [...prev, { 
      role: 'user', 
      content: userMessage || "Sent an image for analysis.",
      image: currentImage || undefined 
    }]);

    setInput('');
    setIsLoading(true);
    onBusyChange?.(true);
    setSelectedImage(null);

    let uploadedUrl: string | undefined = undefined;
    if (currentImage) {
      try {
        const fetchRes = await fetch(currentImage);
        const blob = await fetchRes.blob();
        
        // Supabase Storage Upload
        const supabase = (await import('@/utils/supabase/client')).createClient();
        const fileExt = 'jpg';
        const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 15)}.${fileExt}`;
        const filePath = `assistant/${fileName}`;

        const { data, error: uploadError } = await supabase.storage
          .from('uploads')
          .upload(filePath, blob, {
            contentType: 'image/jpeg',
            cacheControl: '3600',
            upsert: false
          });

        if (uploadError) throw uploadError;

        if (data) {
          const { data: { publicUrl } } = supabase.storage
            .from('uploads')
            .getPublicUrl(filePath);
            
          uploadedUrl = publicUrl;
          
        }
      } catch {
        // The runtime accepts the inline image even when storage is unavailable.
        uploadedUrl = undefined;
      }
    }

    try {
      const runtimeConversationId = [...messages].reverse().find(message => message.runtimeConversationId)?.runtimeConversationId;
      const result = await sendHniaWebMessage({ message: userMessage, conversationId: runtimeConversationId, imageBase64, language: locale });

      {
        onUsageUpdate?.();
        const data = result.widget?.type === 'school_records' ? result.widget.data as { kind: string; rows?: NonNullable<Message['studentChoices']>['rows'] } : null;
        const readId = result.evidence?.toolCallId;
        const assistantMsgObj: Message = {
          role: 'assistant',
          content: result.message,
          runtimeConversationId: result.conversationId || runtimeConversationId,
          studentChoices: readId && data?.kind === 'get_students' && data.rows
            ? { readId, rows: data.rows.filter(row => row.studentId) } : undefined,
          reviewedAction: result.pendingConfirmation && !Array.isArray(result.pendingConfirmation) ? result.pendingConfirmation : undefined,
        };

        await saveTurn([
          ...messages,
          { role: 'user', content: userMessage || "Sent an image for analysis.", image: uploadedUrl || currentImage || undefined },
          assistantMsgObj,
        ]);
      }
    } catch (err) {
      setMessages(prev => [...prev, { role: 'assistant', content: "❌ **Error**: Connection failed." }]);
    }

    setIsLoading(false);
    onBusyChange?.(false);
  };

  if (fullPage) {
    return (
      <div className="w-full h-full bg-white rounded-[32px] shadow-sm border border-slate-100 overflow-hidden flex flex-col relative">
        {isLocked && (
          <div className="absolute inset-0 z-50 bg-white/20 backdrop-blur-md flex flex-col items-center justify-center p-8 text-center animate-in fade-in duration-500">
             <div className="w-20 h-20 rounded-full bg-indigo-600 flex items-center justify-center text-white mb-6 shadow-2xl shadow-indigo-200 ring-8 ring-indigo-50">
                <Lock size={32} />
             </div>
             <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tighter mb-4">Intelligence Limitée</h3>
             <p className="text-base font-bold text-slate-500 leading-relaxed mb-8 max-w-sm">
                Vous avez utilisé vos **{quota} messages** quotidiens. <br/>
                Débloquez la puissance illimitée de Zbiba avec le plan **Premium**.
             </p>
             <button className="px-10 py-5 bg-indigo-600 text-white text-xs font-black uppercase tracking-widest rounded-3xl hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100 font-black flex items-center gap-3 active:scale-95">
                <Sparkles size={20} />
                Passer à Premium
             </button>
          </div>
        )}
        {/* Header - Clean & Minimal */}
        <div className="bg-white p-3 md:p-6 border-b border-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-slate-50 rounded-2xl flex items-center justify-center overflow-hidden border border-slate-100 relative">
              <Image 
                src={isLoading ? "/zbiba-thinking.png" : selectedImage ? "/zbiba-reports.png" : "/zbiba.png"} 
                alt="zbiba" 
                fill
                className={`object-cover ${isLoading ? 'animate-pulse' : ''}`} 
              />
            </div>
            <div>
              <h3 className="text-slate-900 font-black tracking-tight text-2xl leading-none">Hnia</h3>
              <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mt-1">Intelligence Opérationnelle</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
              <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-600 rounded-full border border-emerald-100/50">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-[10px] font-black uppercase tracking-widest">En Ligne</span>
              </div>
          </div>
        </div>

        {/* Chat Area - Immersive Slate BG */}
        <div className="flex-1 overflow-y-auto p-3 md:p-8 flex flex-col gap-6 scroll-smooth bg-slate-50/20 relative">
          <div className={isLocked ? 'blur-md select-none pointer-events-none grayscale-[0.5]' : ''}>
            {messages.map((m, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div 
                  className={`max-w-[75%] p-5 rounded-[28px] text-base leading-relaxed ${
                    m.role === 'user' 
                      ? 'bg-indigo-600 text-white rounded-tr-none shadow-xl shadow-indigo-100' 
                      : 'bg-white text-slate-700 border border-slate-100 rounded-tl-none shadow-sm shadow-slate-200/50'
                  }`}
                >
                  <div className="prose prose-indigo prose-sm max-w-none font-medium custom-markdown">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {m.content}
                      </ReactMarkdown>
                      {m.image && (
                        <div className="mt-4 rounded-2xl overflow-hidden border border-slate-100 shadow-sm relative min-h-[200px]">
                          <Image src={m.image} alt="Uploaded" fill className="object-contain bg-slate-50" />
                        </div>
                      )}
                      {m.studentChoices && renderStudentChoices(m.studentChoices)}
                          {m.reviewedAction && renderReviewedAction(m.reviewedAction, i)}
                      
                  </div>
                </div>
              </motion.div>
            ))}
            <div ref={messagesEndRef} />
            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-white p-5 rounded-[28px] rounded-tl-none border border-slate-100 shadow-sm flex gap-1.5 items-center">
                  <span className="w-2 h-2 bg-indigo-400 rounded-full animate-bounce [animation-delay:-0.3s]" />
                  <span className="w-2 h-2 bg-indigo-400 rounded-full animate-bounce [animation-delay:-0.15s]" />
                  <span className="w-2 h-2 bg-indigo-400 rounded-full animate-bounce" />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Input Area - Centered & Premium */}
        <div className="p-3 md:p-8 bg-white border-t border-slate-50">
          <div className="max-w-4xl mx-auto">
            {selectedImage && (
              <div className="mb-4 relative inline-block group">
                <div className="relative rounded-2xl overflow-hidden border-4 border-indigo-500 shadow-2xl w-32 h-32 relative">
                  <Image src={selectedImage!} alt="Preview" fill className="object-cover" />
                </div>
                <button 
                  onClick={() => setSelectedImage(null)}
                  className="absolute -top-3 -right-3 bg-rose-500 text-white rounded-full p-2 shadow-xl hover:bg-rose-600 transition-colors z-10"
                >
                  <X size={18} />
                </button>
              </div>
            )}
            
            <div className="relative flex items-center gap-4">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleImageSelect}
                accept="image/*"
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="p-2 md:p-5 bg-slate-50 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-2xl transition-all border border-slate-100 flex items-center justify-center shrink-0 group active:scale-90"
              >
                <Camera size={28} className="group-hover:scale-110 transition-transform" />
              </button>
              <div className="relative min-w-0 flex-1">
                <input
                  type="text"
                  aria-label="Message à Hnia"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                  disabled={isLocked}
                  placeholder={isLocked ? "Limite atteinte..." : selectedImage ? t.zbiba.describeImage : t.zbiba.askZbiba}
                  className="w-full p-5 pr-20 bg-slate-50/50 border-2 border-transparent focus:border-indigo-500/10 focus:bg-white rounded-[30px] text-lg focus:ring-8 focus:ring-indigo-500/5 transition-all placeholder:text-slate-400 font-bold disabled:opacity-50"
                />
                <button
                  onClick={handleSend}
                  aria-label="Envoyer le message"
                  disabled={isExecuting || isLoading || (!input.trim() && !selectedImage)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-4 bg-indigo-600 text-white rounded-[22px] shadow-lg shadow-indigo-100 hover:bg-indigo-700 hover:shadow-indigo-200 disabled:opacity-50 disabled:scale-100 active:scale-95 transition-all"
                >
                  <Send size={24} />
                </button>
              </div>
            </div>
          </div>
          <p className="text-[10px] text-slate-300 font-black uppercase tracking-[0.2em] mt-6 text-center">
            {t.zbiba.poweredBy} • {t.zbiba.contextAware}
          </p>
        </div>
      </div>
    );
  }

  const isRtl = locale === 'ar';

  return (
    <div className={`fixed bottom-6 z-[9999] font-sans ${isRtl ? 'left-6' : 'right-6'}`}>
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="mb-4 w-[380px] h-[550px] bg-white/90 backdrop-blur-xl rounded-[32px] shadow-2xl border border-white/20 overflow-hidden flex flex-col relative"
          >
            {isLocked && (
              <div className="absolute inset-x-0 bottom-0 top-[88px] z-50 bg-white/20 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-500">
                <div className="w-14 h-14 rounded-full bg-indigo-600 flex items-center justify-center text-white mb-4 shadow-xl shadow-indigo-200 ring-8 ring-indigo-50">
                    <Lock size={20} />
                </div>
                <h3 className="text-base font-black text-slate-800 uppercase tracking-tighter mb-2">Limite Atteinte</h3>
                <p className="text-[11px] font-bold text-slate-500 leading-relaxed mb-6 max-w-[220px]">
                    Vous avez utilisé vos **{quota} messages**. <br/> Passez à **Premium** pour continuer.
                </p>
                <button className="px-6 py-3 bg-indigo-600 text-white text-[10px] font-black uppercase tracking-widest rounded-xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100 font-black active:scale-95">
                    Mode Premium
                </button>
              </div>
            )}
            {/* Header */}
            <div className="bg-gradient-to-r from-indigo-600 to-violet-600 p-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="relative">
                  <div className="absolute -inset-1 bg-white/40 rounded-2xl blur-sm opacity-25"></div>
                  <div className="relative w-12 h-12 bg-white rounded-2xl flex items-center justify-center shadow-inner overflow-hidden border border-white/50">
                    <Image 
                      src={isLoading ? "/zbiba-thinking.png" : selectedImage ? "/zbiba-reports.png" : "/zbiba.png"} 
                      alt="zbiba" 
                      fill
                      className={`object-cover ${isLoading ? 'animate-pulse' : ''}`} 
                    />
                  </div>
                </div>
                <div>
                  <h3 className="text-white font-black tracking-tight text-lg leading-none">Hnia</h3>
                  <p className="text-indigo-100/70 text-[10px] font-black uppercase tracking-widest mt-1">AI Intelligence Layer</p>
                </div>
              </div>
              <button 
                onClick={() => setIsOpen(false)}
                className="p-2 hover:bg-white/10 rounded-full transition-colors group"
              >
                <X className="w-5 h-5 text-white group-hover:scale-110 transition-transform" />
              </button>
            </div>

            {/* Chat Area */}
            <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-4 scroll-smooth relative">
              <div className={isLocked ? 'blur-sm select-none pointer-events-none grayscale-[0.5]' : ''}>
                {messages.map((m, i) => (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, x: m.role === 'user' ? 10 : -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div 
                      className={`max-w-[85%] p-4 rounded-[24px] text-sm leading-relaxed ${
                        m.role === 'user' 
                          ? 'bg-indigo-600 text-white rounded-tr-none shadow-lg shadow-indigo-100' 
                          : 'bg-slate-50 text-slate-700 border border-slate-100 rounded-tl-none'
                      }`}
                    >
                      <div className="prose prose-sm font-medium custom-markdown">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                              {m.content}
                          </ReactMarkdown>
                          {m.image && (
                            <div className="mt-2 rounded-lg overflow-hidden border border-slate-200 shadow-sm relative h-48">
                              <Image src={m.image} alt="Uploaded" fill className="object-cover" />
                            </div>
                          )}
                          {m.studentChoices && renderStudentChoices(m.studentChoices)}
                          {m.reviewedAction && renderReviewedAction(m.reviewedAction, i)}

                      </div>
                    </div>
                  </motion.div>
                ))}
                {isContextLoading && messages.length === 1 && (
                  <div className="flex justify-start">
                    <div className="bg-indigo-50/50 p-3 rounded-2xl flex gap-1.5 items-center">
                      <span className="w-1.5 h-1.5 bg-indigo-300 rounded-full animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 bg-indigo-300 rounded-full animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 bg-indigo-300 rounded-full animate-bounce" />
                      <span className="text-[10px] font-black text-indigo-400 uppercase tracking-widest ml-1">Synchronizing Intelligence...</span>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
                {isLoading && (
                  <div className="flex justify-start">
                    <div className="bg-indigo-50 p-4 rounded-[24px] rounded-tl-none flex gap-1 items-center">
                      <span className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce" />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Input Area */}
            <div className="p-4 border-t border-slate-100 bg-white">
              {selectedImage && (
                <div className="mb-3 relative inline-block group">
                  <div className="relative rounded-xl overflow-hidden border-2 border-indigo-500 shadow-lg w-20 h-20">
                    <Image src={selectedImage} alt="Preview" fill className="object-cover" />
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/40 transition-colors" />
                  </div>
                  <button 
                    onClick={() => setSelectedImage(null)}
                    className="absolute -top-2 -right-2 bg-rose-500 text-white rounded-full p-1 shadow-md hover:bg-rose-600 transition-colors z-10"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}
              
            <div className="relative flex items-center gap-3">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleImageSelect}
                accept="image/*"
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="p-3 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 rounded-2xl transition-all shadow-sm border border-indigo-100 flex items-center justify-center shrink-0 group"
                title="Snap a photo of Receipt/Invoice"
              >
                <Camera size={22} className="group-hover:scale-110 transition-transform" />
              </button>
              <div className="relative min-w-0 flex-1">
                <input
                  type="text"
                  aria-label="Message à Hnia"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                  placeholder={selectedImage ? t.zbiba.describeImage : t.zbiba.askZbiba}
                  className="w-full p-4 pr-12 bg-slate-50 border-2 border-transparent focus:border-indigo-500/20 rounded-[22px] text-sm focus:ring-4 focus:ring-indigo-500/5 transition-all placeholder:text-slate-400 font-medium"
                />
                <button
                  onClick={handleSend}
                  aria-label="Envoyer le message"
                  disabled={isExecuting || isLoading || (!input.trim() && !selectedImage)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-indigo-600 text-white rounded-xl shadow-lg shadow-indigo-100 hover:bg-indigo-700 disabled:opacity-50 disabled:scale-100 active:scale-95 transition-all"
                >
                  <Send size={18} />
                </button>
              </div>
            </div>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-tighter mt-3 text-center">
                {t.zbiba.poweredBy}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        whileHover={{ scale: 1.05, y: -4 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setIsOpen(!isOpen)}
        className={`relative flex items-center justify-center transition-all duration-500 ${
          isOpen 
            ? 'w-14 h-14 bg-rose-500 rounded-full' 
            : 'w-16 h-16 bg-white rounded-[24px] shadow-[0_10px_40px_-10px_rgba(79,70,229,0.4)]'
        } border border-slate-200/50 group`}
      >
        <AnimatePresence mode="wait">
          {isOpen ? (
            <motion.div
              key="close"
              initial={{ opacity: 0, rotate: -90 }}
              animate={{ opacity: 1, rotate: 0 }}
              exit={{ opacity: 0, rotate: 90 }}
            >
              <X size={24} className="text-white" />
            </motion.div>
          ) : (
            <motion.div
              key="open"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="relative p-2 w-12 h-12"
            >
              <Image src="/zbiba.png" fill className="object-contain" alt="zbiba" />
              {/* Minimalist Live Indicator */}
              <div className="absolute bottom-0 right-0 w-4 h-4 bg-emerald-500 rounded-full border-2 border-white shadow-sm ring-4 ring-emerald-500/20 animate-pulse" />
            </motion.div>
          )}
        </AnimatePresence>
        
        {/* Sleek Tooltip */}
        {!isOpen && (
          <div className={`absolute ${isRtl ? 'left-full ml-4 -translate-x-4' : 'right-full mr-4 translate-x-4'} px-3 py-1.5 bg-slate-900 text-white text-[10px] font-bold rounded-xl opacity-0 group-hover:opacity-100 transition-all duration-300 group-hover:translate-x-0 pointer-events-none whitespace-nowrap uppercase tracking-widest shadow-xl`}>
            {t.zbiba.askZbiba}
            <div className={`absolute top-1/2 -translate-y-1/2 w-2 h-2 bg-slate-900 rotate-45 ${isRtl ? '-left-1' : '-right-1'}`} />
          </div>
        )}
      </motion.button>
    </div>
  );
};

export default SnapAssistant;
