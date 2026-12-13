import {
  EditorView,
  ViewPlugin,
  ViewUpdate,
} from '@codemirror/view';
import { toPresencePosition } from './presencePositions';

type Publisher = (force?: boolean) => void;
const publishers = new WeakMap<EditorView, Publisher>();
const deactivators = new WeakMap<EditorView, () => void>();
const owners = new WeakMap<object, EditorView>();

// A cached view is inactive until mounted/activated. Only one view owns
// the shared LocalPresence, even if a host renders multiple panes.
export const activatePresence = (
  view: EditorView,
  force = false,
) => publishers.get(view)?.(force);
export const deactivatePresence = (view: EditorView) =>
  deactivators.get(view)?.();

export const json1PresenceBroadcast = ({
  path,
  localPresence,
  usernameRef,
}) =>
  ViewPlugin.fromClass(
    class {
      private last = '';
      private destroyed = false;
      private queued = false;
      private view: EditorView;
      constructor(view: EditorView) {
        this.view = view;
        publishers.set(view, (force) => {
          if (!view.dom.isConnected || this.destroyed)
            return;
          if (force || owners.get(localPresence) !== view)
            this.last = '';
          owners.set(localPresence, view);
          this.publish();
        });
        deactivators.set(view, () => this.release());
      }
      private publish() {
        if (
          this.destroyed ||
          !this.view.dom.isConnected ||
          localPresence.connection?.canSend === false ||
          owners.get(localPresence) !== this.view
        )
          return;
        const { state } = this.view;
        const { from, to } = state.selection.main;
        const text = state.doc.toString();
        const start = toPresencePosition(text, from),
          end = toPresencePosition(text, to);
        if (start === undefined || end === undefined)
          return;
        const payload = {
          start: [...path, start],
          end: [...path, end],
          username: usernameRef.current,
        };
        const key = JSON.stringify(payload);
        if (key === this.last) return;
        this.last = key;
        try {
          localPresence.submit(payload, (error) => {
            if (error && this.last === key) this.last = '';
          });
        } catch {
          this.last = '';
        }
      }
      update(update: ViewUpdate) {
        if (
          update.focusChanged &&
          update.view.hasFocus &&
          update.view.dom.isConnected
        ) {
          owners.set(localPresence, update.view);
          this.last = '';
        }
        if (
          !(
            update.focusChanged ||
            update.selectionSet ||
            update.docChanged
          ) ||
          this.queued
        )
          return;
        // Let the synchronous JSON1 binding submit the document edit first.
        this.queued = true;
        queueMicrotask(() => {
          this.queued = false;
          this.publish();
        });
      }
      private release() {
        if (owners.get(localPresence) === this.view) {
          owners.delete(localPresence);
          this.last = '';
          try {
            localPresence.submit(null, () => {});
          } catch {
            /* connection closed */
          }
        }
      }
      destroy() {
        this.destroyed = true;
        publishers.delete(this.view);
        deactivators.delete(this.view);
        this.release();
      }
    },
  );
