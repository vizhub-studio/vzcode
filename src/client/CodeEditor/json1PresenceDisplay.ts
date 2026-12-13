import {
  ViewPlugin,
  EditorView,
  WidgetType,
  Decoration,
  ViewUpdate,
  DecorationSet,
} from '@codemirror/view';
import { Annotation } from '@codemirror/state';
import { assignUserColor } from '../presenceColor';
import { editorPresence } from './presencePositions';

const presenceAnnotation = Annotation.define<boolean>();
const timers = new WeakMap<HTMLElement, number>();

// ShareDB document presence emits already-transformed positions. Coalesce
// events to the next frame, after the editor has received the matching op;
// never transform an incoming wire position a second time.
export const json1PresenceDisplay = ({
  path,
  docPresence,
}: {
  path: Array<string>;
  docPresence: any;
}) => [
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none;
      private remote = new Map<string, unknown>();
      private previous = new Map<string, number>();
      private frame: number | null = null;
      private destroyed = false;
      private view: EditorView;
      private receive: (id: string, value: unknown) => void;
      private stateChanged: (state: string) => void;
      constructor(view: EditorView) {
        this.view = view;
        this.receive = (id, value) => {
          if (docPresence.connection?.canSend === false)
            return;
          if (value == null) {
            this.remote.delete(id);
            this.previous.delete(id);
          } else this.remote.set(id, value);
          this.schedule();
        };
        this.stateChanged = (state) => {
          if (state !== 'connected') {
            this.remote.clear();
            this.previous.clear();
            this.schedule();
          }
        };
        docPresence.connection?.on(
          'state',
          this.stateChanged,
        );
        docPresence.on('receive', this.receive);
        for (const [id, value] of Object.entries(
          docPresence.remotePresences ?? {},
        ))
          this.receive(id, value);
      }
      private schedule() {
        if (this.frame !== null || this.destroyed) return;
        this.frame = requestAnimationFrame(() => {
          this.frame = null;
          if (this.destroyed) return;
          const text = this.view.state.doc.toString();
          const ranges = [];
          for (const [id, value] of this.remote) {
            const selection = editorPresence(
              value,
              path,
              text,
            );
            if (!selection) {
              this.previous.delete(id);
              continue;
            }
            const { from, to, username } = selection;
            const color = assignUserColor(username);
            const moved = this.previous.get(id) !== from;
            ranges.push(
              Decoration.widget({
                side: -1,
                widget: new PresenceWidget(
                  id,
                  color,
                  username,
                  from,
                  moved,
                ),
              }).range(from),
            );
            if (from !== to)
              ranges.push(
                Decoration.mark({
                  class: 'cm-json1-presence',
                  attributes: {
                    style:
                      'background-color: rgba(' +
                      color +
                      ', 0.75); mix-blend-mode: luminosity;',
                  },
                }).range(from, to),
              );
            this.previous.set(id, from);
          }
          this.decorations = Decoration.set(ranges, true);
          // Detached cached views still retain current decoration state.
          this.view.dispatch({
            annotations: presenceAnnotation.of(true),
          });
        });
      }
      update(update: ViewUpdate) {
        if (update.docChanged) {
          // Keep previously rendered ranges valid until authoritative
          // ShareDB presence arrives. Rebuild from raw wire state, not these
          // mapped decorations, so we never double-transform a position.
          this.decorations = this.decorations.map(
            update.changes,
          );
          this.schedule();
        }
      }
      destroy() {
        this.destroyed = true;
        docPresence.off('receive', this.receive);
        docPresence.connection?.off(
          'state',
          this.stateChanged,
        );
        if (this.frame !== null)
          cancelAnimationFrame(this.frame);
        this.remote.clear();
        this.previous.clear();
      }
    },
    { decorations: (v) => v.decorations },
  ),
  EditorView.baseTheme({
    '.cm-json1-presence': { position: 'relative' },
    '.cm-json1-presence > div': {
      position: 'absolute',
      top: '0',
      bottom: '0',
      left: '0',
      right: '0',
    },
  }),
];

export class PresenceWidget extends WidgetType {
  constructor(
    readonly id: string,
    readonly color: string,
    readonly username: string,
    readonly position: number,
    readonly moved: boolean,
  ) {
    super();
  }
  eq(other: PresenceWidget) {
    return (
      other.id === this.id &&
      other.color === this.color &&
      other.username === this.username &&
      other.position === this.position
    );
  }
  private renderLabel(span: HTMLElement) {
    const label = span.children[1] as HTMLElement;
    label.textContent = this.username;
    label.style.width = this.username.length * 12 + 'px';
    label.style.backgroundColor =
      'rgba(' + this.color + ')';
    (span.children[0] as HTMLElement).style.borderLeft =
      '1px solid rgba(' + this.color + ')';
    if (!this.moved) return;
    window.clearTimeout(timers.get(span));
    label.style.opacity = '1';
    timers.set(
      span,
      window.setTimeout(() => {
        label.style.opacity = '0.3';
        timers.delete(span);
      }, 2000),
    );
  }
  toDOM(view: EditorView) {
    const doc = view.dom.ownerDocument;
    const span = doc.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    span.className = 'cm-json1-presence';
    span.dataset.presenceId = this.id;
    span.appendChild(doc.createElement('div'));
    const label = doc.createElement('div');
    label.className = 'remote-cursor-username';
    label.style.top = '-20px';
    label.style.height = '20px';
    label.style.color = 'black';
    label.style.opacity = '0.3';
    span.appendChild(label);
    this.renderLabel(span);
    return span;
  }
  updateDOM(dom: HTMLElement) {
    if (dom.dataset.presenceId !== this.id) return false;
    this.renderLabel(dom);
    return true;
  }
  destroy(dom: HTMLElement) {
    window.clearTimeout(timers.get(dom));
    timers.delete(dom);
  }
  ignoreEvent() {
    return false;
  }
}
