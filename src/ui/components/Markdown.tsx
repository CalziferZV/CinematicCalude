import { Fragment, type ReactNode } from 'react';

/** Markdown mínimo y seguro (sin innerHTML): títulos, listas, citas, negrita, cursiva y código. */
function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyBase}-${k++}`;
    if (tok.startsWith('**')) out.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith('`')) out.push(<code key={key}>{tok.slice(1, -1)}</code>);
    else out.push(<em key={key}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  let list: ReactNode[] = [];
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) {
      const key = `p${blocks.length}`;
      blocks.push(
        <p key={key} className="mb-2 last:mb-0">
          {inline(para.join(' '), key)}
        </p>,
      );
      para = [];
    }
  };
  const flushList = () => {
    if (list.length) {
      blocks.push(<ul key={`u${blocks.length}`}>{list}</ul>);
      list = [];
    }
  };
  lines.forEach((raw, i) => {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flushPara();
      flushList();
      return;
    }
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    const li = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
    const q = /^>\s?(.*)$/.exec(line);
    if (h) {
      flushPara();
      flushList();
      blocks.push(<h4 key={`h${i}`}>{inline(h[1], `h${i}`)}</h4>);
    } else if (li) {
      flushPara();
      list.push(<li key={`l${i}`}>{inline(li[1], `l${i}`)}</li>);
    } else if (q) {
      flushPara();
      flushList();
      blocks.push(<blockquote key={`q${i}`}>{inline(q[1], `q${i}`)}</blockquote>);
    } else {
      flushList();
      para.push(line.trim());
    }
  });
  flushPara();
  flushList();
  return <Fragment>{blocks}</Fragment>;
}
