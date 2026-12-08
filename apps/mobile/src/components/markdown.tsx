import { Fragment, type ReactNode } from "react";
import { Linking, Platform, Text as RNText, View } from "react-native";
import { useTheme } from "@/lib/theme";

/**
 * Lightweight Markdown renderer for notes and AI answers: headings, lists, task lists, quotes,
 * code blocks, bold/italic/code, links, [[wiki links]] and [n] citations.
 */
export function Markdown({ children, onWikiLink, onCitation }: { children: string; onWikiLink?: (title: string) => void; onCitation?: (n: number) => void }) {
  const t = useTheme();
  const mono = Platform.select({ ios: "Menlo", default: "monospace" });
  const lines = children.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  const inline = (text: string): ReactNode[] => {
    const out: ReactNode[] = [];
    const re = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\)|\[\d{1,2}\])/g;
    let last = 0;
    let m: RegExpExecArray | null;
    let k = 0;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const tok = m[0];
      if (tok.startsWith("**") || tok.startsWith("__")) out.push(<RNText key={k++} style={{ fontWeight: "700" }}>{tok.slice(2, -2)}</RNText>);
      else if (tok.startsWith("`")) out.push(<RNText key={k++} style={{ fontFamily: mono, fontSize: 14, backgroundColor: t.c.background }}>{tok.slice(1, -1)}</RNText>);
      else if (tok.startsWith("[[")) {
        const [title, alias] = tok.slice(2, -2).split("|");
        out.push(<RNText key={k++} style={{ color: t.c.accent }} onPress={() => onWikiLink?.(title!.trim())}>{(alias ?? title)!.trim()}</RNText>);
      } else if (/^\[\d{1,2}\]$/.test(tok)) {
        const n = Number(tok.slice(1, -1));
        out.push(<RNText key={k++} style={{ color: t.c.accent, fontWeight: "600", fontSize: 13 }} onPress={() => onCitation?.(n)}>[{n}]</RNText>);
      } else if (tok.startsWith("[")) {
        const mm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        out.push(<RNText key={k++} style={{ color: t.c.accent, textDecorationLine: "underline" }} onPress={() => mm && void Linking.openURL(mm[2]!)}>{mm?.[1] ?? tok}</RNText>);
      } else out.push(<RNText key={k++} style={{ fontStyle: "italic" }}>{tok.slice(1, -1)}</RNText>);
      last = m.index + tok.length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  };

  const para = { fontSize: 16, lineHeight: 24, color: t.c.text } as const;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith("```")) code.push(lines[i++]!);
      i++;
      blocks.push(
        <View key={key++} style={{ backgroundColor: t.c.background, borderRadius: 10, padding: 12, borderWidth: 0.5, borderColor: t.c.border }}>
          <RNText style={{ fontFamily: mono, fontSize: 13, color: t.c.text }}>{code.join("\n")}</RNText>
        </View>,
      );
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const size = h[1]!.length === 1 ? 24 : h[1]!.length === 2 ? 20 : 17;
      blocks.push(<RNText key={key++} style={{ fontSize: size, fontWeight: "700", letterSpacing: -0.3, color: t.c.text, marginTop: 6 }}>{inline(h[2]!)}</RNText>);
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) q.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      blocks.push(
        <View key={key++} style={{ borderLeftWidth: 2, borderColor: t.c.borderStrong, paddingLeft: 12 }}>
          <RNText style={{ ...para, color: t.c.textMuted }}>{inline(q.join(" "))}</RNText>
        </View>,
      );
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const items: ReactNode[] = [];
      let n = 0;
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i]!)) {
        const raw = lines[i++]!;
        const ordered = /^\s*\d+[.)]/.test(raw);
        n++;
        let body = raw.replace(/^\s*([-*+]|\d+[.)])\s+/, "");
        let bullet = ordered ? `${n}.` : "•";
        const task = body.match(/^\[( |x|X)\]\s+(.*)$/);
        if (task) {
          bullet = task[1] === " " ? "☐" : "☑";
          body = task[2]!;
        }
        items.push(
          <View key={n} style={{ flexDirection: "row", gap: 8 }}>
            <RNText style={{ ...para, color: t.c.textMuted, minWidth: 14 }}>{bullet}</RNText>
            <RNText style={{ ...para, flex: 1 }}>{inline(body)}</RNText>
          </View>,
        );
      }
      blocks.push(<View key={key++} style={{ gap: 4 }}>{items}</View>);
      continue;
    }
    const p: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,6}\s|```|\s*>|\s*([-*+]|\d+[.)])\s)/.test(lines[i]!)) p.push(lines[i++]!);
    blocks.push(<RNText key={key++} style={para}>{inline(p.join("\n"))}</RNText>);
  }
  return <View style={{ gap: 12 }}>{blocks.map((b, idx) => <Fragment key={idx}>{b}</Fragment>)}</View>;
}
