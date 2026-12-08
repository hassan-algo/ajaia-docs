import { Extension } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// Find in document: highlights every case-insensitive match of a query with
// decorations (the document itself is never changed) and marks the current one.
export const findKey = new PluginKey('find');

function findAll(doc, query) {
  const hits = [];
  const needle = query.toLowerCase();
  if (!needle) return hits;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = '';
    const map = [];
    node.forEach((child, offset) => {
      if (child.isText) {
        for (let i = 0; i < child.text.length; i++) map.push(pos + 1 + offset + i);
        text += child.text;
      } else {
        map.push(pos + 1 + offset);
        text += '￼';
      }
    });
    const hay = text.toLowerCase();
    let i = hay.indexOf(needle);
    while (i !== -1) {
      hits.push({ from: map[i], to: map[i + needle.length - 1] + 1 });
      i = hay.indexOf(needle, i + needle.length);
    }
    return false;
  });
  return hits;
}

function build(doc, query, index) {
  const hits = findAll(doc, query);
  const current = hits.length ? ((index % hits.length) + hits.length) % hits.length : 0;
  const decos = hits.map((h, i) => Decoration.inline(h.from, h.to, { class: i === current ? 'find-hit is-current' : 'find-hit' }));
  return { query, index: current, count: hits.length, decorations: DecorationSet.create(doc, decos) };
}

export const Find = Extension.create({
  name: 'find',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: findKey,
        state: {
          init: () => ({ query: '', index: 0, count: 0, decorations: DecorationSet.empty }),
          apply(tr, prev, _old, state) {
            const meta = tr.getMeta(findKey);
            if (meta) return build(state.doc, meta.query ?? prev.query, meta.index ?? prev.index);
            if (tr.docChanged && prev.query) return build(state.doc, prev.query, prev.index);
            return prev;
          },
        },
        props: {
          decorations: (state) => findKey.getState(state).decorations,
        },
      }),
    ];
  },
});

export function setFind(editor, patch) {
  editor.view.dispatch(editor.state.tr.setMeta(findKey, patch));
  return findKey.getState(editor.state);
}
