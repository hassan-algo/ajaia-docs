import sanitizeHtml from 'sanitize-html';
import mammoth from 'mammoth';
import { marked } from 'marked';

export const IMPORT_TYPES: readonly string[] = ['.txt', '.md', '.docx'];
export const MAX_IMPORT_BYTES = 1024 * 1024; // 1 MB

// Allowlist matching what the editor can produce. Everything else (scripts,
// event handlers, iframes, javascript: URLs, styles) is stripped server-side.
const SANITIZE: sanitizeHtml.IOptions = {
  allowedTags: [
    'p',
    'br',
    'h1',
    'h2',
    'h3',
    'strong',
    'b',
    'em',
    'i',
    'u',
    's',
    'ul',
    'ol',
    'li',
    'blockquote',
    'code',
    'pre',
    'hr',
    'a',
  ],
  allowedAttributes: { a: ['href', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  transformTags: { a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer nofollow', target: '_blank' }) },
};

export function sanitizeDocHtml(html: string): string {
  return sanitizeHtml(html, SANITIZE);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function importFileToHtml(ext: string, buffer: Buffer): Promise<string> {
  if (ext === '.docx') {
    const { value } = await mammoth.convertToHtml({ buffer });
    return value;
  }
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (text.includes('\u0000')) throw new Error('binary file');
  if (ext === '.md') return marked.parse(text, { async: false });
  // .txt: blank lines separate paragraphs, single newlines become line breaks
  return text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\r?\n/g, '<br>')}</p>`)
    .join('');
}
