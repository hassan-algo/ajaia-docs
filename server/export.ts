import TurndownService from 'turndown';
import { parseDocument, DomUtils } from 'htmlparser2';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, LevelFormat, AlignmentType, type IRunOptions } from 'docx';

type DomNode = ReturnType<typeof parseDocument>['children'][number];
interface Container {
  children: DomNode[];
}
type Marks = Pick<IRunOptions, 'bold' | 'italics' | 'underline' | 'strike'>;

export type ExportFormat = 'md' | 'html' | 'docx';
export const EXPORT_FORMATS: Record<ExportFormat, { ext: string; type: string }> = {
  md: { ext: 'md', type: 'text/markdown; charset=utf-8' },
  html: { ext: 'html', type: 'text/html; charset=utf-8' },
  docx: { ext: 'docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
};

// Safe ASCII filename from the document title.
export function exportFilename(title: string, ext: string): string {
  const base = String(title || 'document')
    .normalize('NFKD')
    .replace(/[^\w\s.-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return `${base || 'document'}.${ext}`;
}

const escapeHtml = (s: string): string =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function toMarkdown(_title: string, html: string): string {
  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', emDelimiter: '*' });
  td.addRule('underline', { filter: ['u'], replacement: (c) => `<u>${c}</u>` });
  return `${td.turndown(html || '')}\n`;
}

export function toHtml(title: string, html: string): string {
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;line-height:1.6;color:#222}</style>
</head><body>\n${html || ''}\n</body></html>\n`;
}

// Maps the editor's small, sanitised HTML vocabulary to Word paragraphs.
export async function toDocx(title: string, html: string): Promise<Buffer> {
  const dom = parseDocument(html || '');
  const paragraphs: Paragraph[] = [];

  function runs(node: Container, marks: Marks = {}): TextRun[] {
    const out: TextRun[] = [];
    for (const child of node.children) {
      if (DomUtils.isText(child)) {
        if (child.data) out.push(new TextRun({ text: decode(child.data), ...marks }));
      } else if (DomUtils.isTag(child)) {
        const n = child.name;
        if (n === 'br') out.push(new TextRun({ text: '', break: 1 }));
        else if (n === 'ul' || n === 'ol')
          continue; // nested lists handled by block()
        else
          out.push(
            ...runs(child, {
              ...marks,
              ...(n === 'strong' || n === 'b' ? { bold: true } : {}),
              ...(n === 'em' || n === 'i' ? { italics: true } : {}),
              ...(n === 'u' ? { underline: {} } : {}),
              ...(n === 's' ? { strike: true } : {}),
            }),
          );
      }
    }
    return out;
  }

  function block(node: Container, listInfo?: { level: number }): void {
    for (const el of node.children) {
      if (DomUtils.isText(el)) {
        if (el.data.trim()) paragraphs.push(new Paragraph({ children: [new TextRun(decode(el.data))] }));
        continue;
      }
      if (!DomUtils.isTag(el)) continue;
      const n = el.name;
      if (n === 'h1' || n === 'h2' || n === 'h3') {
        const heading = { h1: HeadingLevel.HEADING_1, h2: HeadingLevel.HEADING_2, h3: HeadingLevel.HEADING_3 }[n];
        paragraphs.push(new Paragraph({ heading, children: runs(el) }));
      } else if (n === 'ul' || n === 'ol') {
        const level = listInfo ? listInfo.level + 1 : 0;
        const isList = (c: DomNode) => DomUtils.isTag(c) && (c.name === 'ul' || c.name === 'ol');
        for (const li of el.children.filter((c) => DomUtils.isTag(c) && c.name === 'li')) {
          if (!DomUtils.isTag(li)) continue;
          const inline = { children: li.children.filter((c) => !isList(c)) };
          // <li><p>text</p></li> is common from the editor: flatten paragraphs into the list item
          const flat = {
            children: inline.children.flatMap((c) => (DomUtils.isTag(c) && c.name === 'p' ? c.children : [c])),
          };
          paragraphs.push(
            new Paragraph({
              children: runs(flat),
              ...(n === 'ul' ? { bullet: { level } } : { numbering: { reference: 'numbered', level } }),
            }),
          );
          block({ children: li.children.filter(isList) }, { level });
        }
      } else if (n === 'blockquote' || n === 'div') {
        block(el, listInfo);
      } else {
        paragraphs.push(new Paragraph({ children: runs(el) }));
      }
    }
  }

  block(dom);
  const doc = new Document({
    title,
    numbering: {
      config: [
        {
          reference: 'numbered',
          levels: [0, 1, 2].map((level) => ({
            level,
            format: LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ children: paragraphs.length ? paragraphs : [new Paragraph('')] }],
  });
  return Packer.toBuffer(doc);
}

function decode(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}
