import React from "react";

import { cn } from "@/lib/utils";

// Renderer markdown sederhana tanpa dependensi: heading, list (termasuk
// checkbox), ordered list, code fence, paragraf, serta inline bold/italic/code.
// Aman dipakai di Server Component maupun Client Component (pure function).

function renderInline(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

type ListItem = { text: string; checkbox: "none" | "checked" | "unchecked" };

function renderListItem(item: ListItem, key: number) {
  if (item.checkbox === "none") {
    return <li key={key}>{renderInline(item.text)}</li>;
  }
  return (
    <li key={key} className="flex items-start gap-2">
      <input
        type="checkbox"
        checked={item.checkbox === "checked"}
        readOnly
        disabled
        className="mt-1 accent-primary"
      />
      <span
        className={cn(
          item.checkbox === "checked" && "text-muted-foreground line-through",
        )}
      >
        {renderInline(item.text)}
      </span>
    </li>
  );
}

export function MeetingMarkdown({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === "") {
      i++;
      continue;
    }

    // Code fence
    if (line.trimStart().startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) {
        code.push(lines[i]);
        i++;
      }
      i++; // lewati penutup ```
      blocks.push(
        <pre
          key={key++}
          className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-sm"
        >
          {code.join("\n")}
        </pre>,
      );
      continue;
    }

    // Heading
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = renderInline(heading[2]);
      const headingClass = [
        "text-xl font-semibold",
        "text-lg font-semibold",
        "text-base font-semibold",
        "text-sm font-semibold",
        "text-sm font-medium",
        "text-sm font-medium",
      ][level - 1];
      blocks.push(
        React.createElement(
          `h${level}`,
          { key: key++, className: headingClass },
          text,
        ),
      );
      i++;
      continue;
    }

    // Unordered list (termasuk checkbox - [ ] / - [x])
    if (/^\s*[-*]\s+/.test(line)) {
      const items: ListItem[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const raw = lines[i].replace(/^\s*[-*]\s+/, "");
        const checkbox = /^\[[xX]\]\s+/.test(raw)
          ? "checked"
          : /^\[ \]\s+/.test(raw)
            ? "unchecked"
            : "none";
        items.push({
          text: raw.replace(/^\[[xX ]\]\s+/, ""),
          checkbox,
        });
        i++;
      }
      blocks.push(
        <ul key={key++} className="ml-5 list-disc space-y-1 [&>li.flex]:list-none [&>li.flex]:-ml-5">
          {items.map((item, j) => renderListItem(item, j))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={key++} className="ml-5 list-decimal space-y-1">
          {items.map((item, j) => (
            <li key={j}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraf: kumpulkan sampai baris kosong / awal blok lain
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !lines[i].trimStart().startsWith("```")
    ) {
      para.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={key++} className="whitespace-pre-wrap leading-relaxed">
        {renderInline(para.join("\n"))}
      </p>,
    );
  }

  if (blocks.length === 0) return null;

  return <div className={cn("space-y-3 text-sm", className)}>{blocks}</div>;
}
