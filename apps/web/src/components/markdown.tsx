"use client";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/** Markdown with [[wiki links]] (opened as notes) and [n] citations (linked to sources). */
export function Markdown({
  children,
  className,
  resolveLink,
  citationHref,
}: {
  children: string;
  className?: string;
  resolveLink?: (title: string) => string | null;
  citationHref?: (n: number) => string | null;
}) {
  let text = children.replace(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (_m, t: string, alias?: string) => {
    const id = resolveLink?.(t.trim());
    const label = (alias ?? t).trim();
    return id ? `[${label}](/notes/?id=${id})` : `[${label}](#missing:${encodeURIComponent(t.trim())})`;
  });
  if (citationHref) text = text.replace(/\[(\d{1,2})\](?!\()/g, (m, n: string) => {
    const href = citationHref(Number(n));
    return href ? `[\\[${n}\\]](${href})` : m;
  });
  return (
    <div className={cn("prose-sb", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href = "", children: c }) =>
            href.startsWith("#missing:") ? (
              <span className="text-subtle underline decoration-dotted underline-offset-4" title="No note with this title yet">{c}</span>
            ) : href.startsWith("/") ? (
              <Link href={href}>{c}</Link>
            ) : (
              <a href={href} target="_blank" rel="noreferrer">{c}</a>
            ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
