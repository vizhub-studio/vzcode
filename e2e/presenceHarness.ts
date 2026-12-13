import {
  EditorSelection,
  EditorState,
} from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  activatePresence,
  deactivatePresence,
  json1PresenceBroadcast,
} from '../src/client/CodeEditor/json1PresenceBroadcast';
import {
  json1PresenceDisplay,
  PresenceWidget,
} from '../src/client/CodeEditor/json1PresenceDisplay';

const path = ['files', 'a', 'text'];
const payload = (
  from: number,
  to = from,
  username = 'Remote',
) => ({
  start: [...path, from],
  end: [...path, to],
  username,
});
const nextFrame = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => resolve()),
    ),
  );
const assert = (value: unknown, message: string) => {
  if (!value) throw new Error(message);
};
const same = (a: unknown, b: unknown, message: string) =>
  assert(
    JSON.stringify(a) === JSON.stringify(b),
    message +
      ': ' +
      JSON.stringify(a) +
      ' !== ' +
      JSON.stringify(b),
  );

class Emitter {
  listeners = new Map<
    string,
    Set<(...args: any[]) => void>
  >();
  on(event: string, cb: (...args: any[]) => void) {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(cb);
  }
  off(event: string, cb: (...args: any[]) => void) {
    this.listeners.get(event)?.delete(cb);
  }
  emit(event: string, ...args: any[]) {
    this.listeners.get(event)?.forEach((cb) => cb(...args));
  }
  count(event: string) {
    return this.listeners.get(event)?.size ?? 0;
  }
}
export async function runPresenceHarness() {
  const host = document.createElement('div');
  host.style.cssText =
    'position:fixed;top:0;left:0;width:500px;background:white;z-index:999999';
  document.body.appendChild(host);
  const connection = Object.assign(new Emitter(), {
    canSend: true,
  });
  const docPresence = Object.assign(new Emitter(), {
    connection,
    remotePresences: { initial: payload(2, 3) },
  });
  const submissions: unknown[] = [];
  let failNext = false;
  const localPresence = {
    connection,
    submit(
      value: unknown,
      callback: (error?: Error) => void,
    ) {
      submissions.push(value);
      const failed = failNext;
      failNext = false;
      callback(
        failed ? new Error('injected failure') : undefined,
      );
    },
  };
  const usernameRef = { current: 'Local' };
  const views: EditorView[] = [];
  const create = (display: boolean) => {
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: 'A😀BC',
        extensions: [
          EditorState.allowMultipleSelections.of(true),
          json1PresenceBroadcast({
            path,
            localPresence,
            usernameRef,
          }),
          ...(display
            ? json1PresenceDisplay({ path, docPresence })
            : []),
        ],
      }),
    });
    views.push(view);
    return view;
  };
  const widget = (view: EditorView, id: string) =>
    view.contentDOM.querySelector(
      '[data-presence-id="' + id + '"]',
    );
  try {
    const a = create(true);
    activatePresence(a);
    same(
      submissions.at(-1),
      payload(0, 0, 'Local'),
      'initial presence',
    );
    a.dispatch({
      selection: EditorSelection.create(
        [
          EditorSelection.range(0, 1),
          EditorSelection.range(3, 4),
        ],
        1,
      ),
    });
    await Promise.resolve();
    same(
      submissions.at(-1),
      payload(2, 3, 'Local'),
      'primary UTF-16 selection converted to wire coordinates',
    );
    const count = submissions.length;
    a.dispatch({ selection: a.state.selection });
    await Promise.resolve();
    same(
      submissions.length,
      count,
      'duplicate submission suppressed',
    );
    usernameRef.current = 'Renamed';
    activatePresence(a);
    same(
      submissions.at(-1),
      payload(2, 3, 'Renamed'),
      'username updates without a selection change',
    );

    // A rejected presence submission must not poison deduplication.
    failNext = true;
    a.dispatch({ selection: { anchor: 4 } });
    await Promise.resolve();
    const failedCount = submissions.length;
    activatePresence(a);
    same(
      submissions.length,
      failedCount + 1,
      'retry after submission error',
    );

    await nextFrame();
    assert(
      widget(a, 'initial'),
      'pre-existing remote presence hydrated',
    );
    const prior = widget(a, 'initial');
    docPresence.emit('receive', 'other', payload(0));
    await nextFrame();
    assert(
      widget(a, 'initial') === prior,
      'stationary cursor DOM reused when another collaborator changes',
    );
    docPresence.emit('receive', 'initial', payload(999));
    await nextFrame();
    assert(
      !widget(a, 'initial'),
      'out of bounds cursor removed without constructing invalid decoration',
    );
    docPresence.emit('receive', 'initial', {
      ...payload(1),
      end: ['files', 'b', 'text', 1],
    });
    await nextFrame();
    assert(
      !widget(a, 'initial'),
      'mismatched paths rejected',
    );
    // Presence can arrive before the matching editor transaction.
    docPresence.emit('receive', 'ahead', payload(5));
    await nextFrame();
    assert(
      !widget(a, 'ahead'),
      'ahead-of-document coordinate deferred',
    );
    a.dispatch({ changes: { from: 5, insert: 'D' } });
    await nextFrame();
    assert(
      widget(a, 'ahead'),
      'ahead-of-document coordinate becomes valid after edit',
    );
    // Presence arriving after a document change also uses the current text.
    a.dispatch({ changes: { from: 0, insert: '😀' } });
    docPresence.emit('receive', 'ahead', payload(6));
    await nextFrame();
    assert(
      widget(a, 'ahead'),
      'transformed presence rendered after edit',
    );
    docPresence.emit('receive', 'ahead', null);
    await nextFrame();
    assert(
      !widget(a, 'ahead'),
      'remote departure clears cursor',
    );

    const x = new PresenceWidget(
      'x',
      '1,2,3',
      'A',
      0,
      true,
    );
    assert(
      x.eq(new PresenceWidget('x', '1,2,3', 'A', 0, false)),
      'stable identity ignores transient fade flag',
    );
    assert(
      !x.eq(new PresenceWidget('y', '1,2,3', 'A', 0, true)),
      'distinct collaborators not equal',
    );
    assert(
      !x.eq(new PresenceWidget('x', '1,2,3', 'B', 0, true)),
      'username change detected',
    );

    const b = create(false);
    activatePresence(b);
    same(
      submissions.at(-1),
      payload(0, 0, 'Renamed'),
      'second view takes ownership',
    );
    const previous = submissions.length;
    a.dispatch({ selection: { anchor: 0 } });
    await Promise.resolve();
    same(
      submissions.length,
      previous,
      'inactive view cannot publish',
    );
    deactivatePresence(b);
    same(
      submissions.at(-1),
      null,
      'deactivation withdraws presence',
    );
    activatePresence(a);
    same(
      submissions.at(-1),
      payload(0, 0, 'Renamed'),
      'first view can reacquire presence',
    );

    connection.canSend = false;
    connection.emit('state', 'disconnected');
    await nextFrame();
    assert(
      !widget(a, 'other'),
      'disconnect removes remote decorations',
    );
    connection.canSend = true;
    connection.emit('state', 'connected');
    docPresence.emit('receive', 'new', payload(1));
    await nextFrame();
    assert(
      widget(a, 'new'),
      'new receive after reconnect is rendered',
    );

    docPresence.emit('receive', 'queued', payload(0));
    a.destroy();
    views.splice(views.indexOf(a), 1);
    await nextFrame();
    same(
      docPresence.count('receive'),
      0,
      'receive listener removed on destruction',
    );
    same(
      connection.count('state'),
      0,
      'connection listener removed on destruction',
    );
    return { submissions: submissions.length };
  } finally {
    views.forEach((view) => view.destroy());
    host.remove();
  }
}
