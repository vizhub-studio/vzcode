import { useContext, useEffect, useState } from 'react';
import ShareDBClient from 'sharedb-client-browser/dist/sharedb-client-umd.cjs';
import { json1Presence } from '../../ot';
import { Username } from '../../types';
// @ts-ignore
import PrettierWorker from '../usePrettier/worker?worker';
// @ts-ignore
import {
  LiveKitRoom,
  RoomAudioRenderer,
} from '@livekit/components-react';
import { v4 } from 'uuid';
import { SplitPaneResizeProvider } from '../SplitPaneResizeContext';
import {
  VZCodeContext,
  VZCodeProvider,
} from '../VZCodeContext';
import { VZLeft } from '../VZLeft';
import { VZMiddle } from '../VZMiddle';
import { VZResizer } from '../VZResizer';
import { VZRight } from '../VZRight';
import { PortableVizPanel } from '../PortableVizPanel';
import type { PortableVizInfo } from '../../server/portableVizSession.js';
import { WorkspaceConflictBanner } from '../WorkspaceConflictBanner';
import {
  useInitialUsername,
  usePersistUsername,
} from '../usernameLocalStorage';
import './style.scss';
import { useShareDB } from './useShareDB';
import { useESLint } from '../useESLint';
import { enableLiveKit } from '../featureFlags';
import { getInitialSidebarViewFromSearch } from './initialSidebarView';
import { useAIChatAvailability } from './useAIChatAvailability';

// Instantiate the Prettier worker.
const prettierWorker = new PrettierWorker();

// Register our custom JSON1 OT type that supports presence.
// See https://github.com/vizhub-core/json1-presence
ShareDBClient.types.register(json1Presence.type);

// Establish the singleton ShareDB connection over WebSockets.
// TODO consider using reconnecting WebSocket
const { Connection } = ShareDBClient;
const wsProtocol =
  window.location.protocol === 'https:'
    ? 'wss://'
    : 'ws://';
const socket = new WebSocket(
  wsProtocol + window.location.host + '/ws',
);
const connection = new Connection(socket);

// Stores the username to local storage.
// TODO consider if there's a cleaner pattern for this.
// This makes sense in VZCode itself, but for an app with
// authentication that wraps VZCode, it is not required.
const PersistUsername = () => {
  const { username } = useContext(VZCodeContext);
  usePersistUsername(username);
  return null;
};

function App() {
  // Do not mount an auto-running preview while session mode is unknown.
  const [portable, setPortable] =
    useState<PortableVizInfo | null>();
  const [statusError, setStatusError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/portable-viz/status', {
      signal: AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(5000),
      ]),
    })
      .then((response) => {
        if (!response.ok)
          throw new Error('Session unavailable');
        return response.json();
      })
      .then((info) => {
        if (!controller.signal.aborted) setPortable(info);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setStatusError(true);
      });
    return () => controller.abort();
  }, []);
  const {
    shareDBDoc,
    content,
    localPresence,
    docPresence,
    submitOperation,
    connected,
    pending,
  } = useShareDB({
    connection,
  });

  //state for the voice channel
  const [liveKitToken, setLiveKitToken] =
    useState(undefined);
  const [liveKitRoomName, setLiveKitRoomName] =
    useState(v4()); //default room name will be an arbitrary uuid
  const [liveKitConnection, setLiveKitConnection] =
    useState(false);
  const { esLintSource } = useESLint();
  // Get the initial username from localStorage.
  const initialUsername: Username = useInitialUsername();

  const aiChat = useAIChatAvailability();
  const canUseAIChat =
    portable === null && aiChat?.enabled === true;

  //@ts-ignore
  const serverUrl = import.meta.env.VITE_LIVEKIT_URL; //Vite only parses VITE_ prefixed environment variables

  // Feature flag for enabling the right-side panel.
  // Useful for debugging dual split pane functionality.
  // We may want to add this as an actual VZCode feature,
  // for running the code that the VZCode user is developing
  // in the same browser window as the VZCode editor,
  // so that multiple browser windows are not required.
  const enableRightPanel = true;

  // TODO: enable this when the AI copilot is ready
  // Currently it's glitchy and frustrating to use.
  // It appears to be bugs in the upstream CodeMirror copilot code.
  // Ghost text appears after just moving the cursor, not typing.
  // It's hard to figure out how to dismiss it.
  // Clicking on it accepts it but should not.
  const enableCopilot = false;

  // The editor UI itself. Rendered with or without the LiveKit
  // provider around it, so that LiveKit (and its audio capture) is
  // only mounted when explicitly enabled.
  const appContent = (
    <>
      <WorkspaceConflictBanner />
      <div className="app">
        <VZLeft
          enableAIChat={canUseAIChat}
          portable={!!portable}
        />
        <VZMiddle
          enableAIChat={canUseAIChat}
          aiCopilotEndpoint={
            enableCopilot ? '/ai-copilot' : null
          }
          esLintSource={esLintSource}
        />
        {portable === undefined ? (
          <p role="status">
            {statusError
              ? 'Unable to determine session mode. Preview disabled.'
              : 'Loading session…'}
          </p>
        ) : portable ? (
          <PortableVizPanel
            info={portable}
            connected={connected}
            pending={pending}
          />
        ) : enableRightPanel ? (
          <VZRight />
        ) : null}
        <VZResizer side="left" />
        {enableRightPanel ? (
          <VZResizer side="right" />
        ) : null}
      </div>
      <PersistUsername />
    </>
  );

  // The first view depends on this, so wait instead of switching views.
  if (!aiChat || (portable === undefined && !statusError)) {
    return <p role="status">Loading session…</p>;
  }

  return (
    <SplitPaneResizeProvider>
      <VZCodeProvider
        content={content}
        shareDBDoc={shareDBDoc}
        submitOperation={submitOperation}
        localPresence={localPresence}
        docPresence={docPresence}
        prettierWorker={prettierWorker}
        initialUsername={initialUsername}
        initialSidebarView={getInitialSidebarViewFromSearch(
          window.location.search,
          canUseAIChat,
        )}
        connected={connected}
        pending={pending}
        liveKitRoomName={liveKitRoomName}
        setLiveKitRoom={setLiveKitRoomName}
        liveKitToken={liveKitToken}
        setLiveKitToken={setLiveKitToken}
        liveKitConnection={liveKitConnection}
        setLiveKitConnection={setLiveKitConnection}
        aiChatEndpoint={
          canUseAIChat ? '/ai-chat-message' : undefined
        }
        aiChatOptions={{}}
        aiChatModelConfig={
          canUseAIChat ? aiChat.modelConfig : undefined
        }
      >
        {enableLiveKit && portable === null ? (
          <LiveKitRoom
            audio={true}
            token={liveKitToken}
            serverUrl={serverUrl}
            connect={liveKitConnection}
            style={{ height: '100%' }}
          >
            {appContent}
            <RoomAudioRenderer />
          </LiveKitRoom>
        ) : (
          appContent
        )}
      </VZCodeProvider>
    </SplitPaneResizeProvider>
  );
}

export default App;
