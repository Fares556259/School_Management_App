import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { webText } from "@/lib/agent/webText";

export default function HniaMarkdown({ text }: { text: string }) {
  return (
    <div className="min-w-0 max-w-full space-y-2 [overflow-wrap:anywhere] [&_a]:underline [&_li]:ms-5 [&_li]:py-1 [&_ol]:list-decimal [&_ul]:list-disc [&_p]:whitespace-pre-line [&_th]:border [&_th]:p-2 [&_td]:border [&_td]:p-2 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
        img: () => null,
        pre: ({ children }) => (
          <pre dir="ltr" className="max-w-full overflow-x-auto whitespace-pre-wrap rounded-lg bg-ink-50 p-3 text-start text-sm [overflow-wrap:anywhere]">{children}</pre>
        ),
        table: ({ children }) => (
          <div className="max-w-full overflow-x-auto"><table>{children}</table></div>
        ),
      }}>
        {webText(text)}
      </ReactMarkdown>
    </div>
  );
}
