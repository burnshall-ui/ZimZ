"use client";

import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const link = "text-cyan-300 underline underline-offset-2 hover:text-cyan-200";

const components: Components = {
  p: ({ children }) => <p>{children}</p>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noreferrer" className={link}>
      {children}
    </a>
  ),
  // Never load remote images on their own: a reply can contain text from foreign
  // pages, and an image address is enough to send data to a stranger.
  img: ({ alt, src }) => (
    <a href={typeof src === "string" ? src : undefined} target="_blank" rel="noreferrer" className={link}>
      {alt || "Open image"}
    </a>
  ),
  h1: ({ children }) => <p className="font-semibold text-slate-50">{children}</p>,
  h2: ({ children }) => <p className="font-semibold text-slate-50">{children}</p>,
  h3: ({ children }) => <p className="font-semibold text-slate-50">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-slate-50">{children}</strong>,
  ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className="list-decimal space-y-1 pl-5">
      {children}
    </ol>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-slate-600 pl-3 text-slate-300">{children}</blockquote>
  ),
  code: ({ children }) => (
    <code className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[0.85em]">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="overflow-x-auto rounded-lg border border-slate-700/70 bg-slate-950 p-3 text-xs leading-relaxed [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-[1em]">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table className="text-left text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-slate-600 py-1 pr-4 font-semibold text-slate-50">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-slate-800 py-1 pr-4 align-top">{children}</td>,
};

/** A reply as the agent meant it: lists, bold, code and links. Raw HTML stays text. */
export default function ReplyText({ text }: { text: string }) {
  return (
    <div className="space-y-2.5 break-words text-sm leading-relaxed text-slate-200">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </Markdown>
    </div>
  );
}
