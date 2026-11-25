// The WebSocket link to the fifine Control Deck (StreamDock) app. It starts the plugin as
// `node index.mjs -port <port> -pluginUUID <uuid> -registerEvent <event> -info <json>`.
import WebSocket from 'ws';

function arg(name) {
  const i = process.argv.indexOf(`-${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

// `onEvent(message)` gets every event the app sends: willAppear, keyUp, didReceiveSettings, ...
export function connect(onEvent) {
  const ws = new WebSocket(`ws://127.0.0.1:${arg('port')}`);
  ws.on('open', () => ws.send(JSON.stringify({ event: arg('registerEvent'), uuid: arg('pluginUUID') })));
  ws.on('close', () => process.exit(0));
  ws.on('message', raw => {
    try { onEvent(JSON.parse(raw.toString())); } catch (e) { console.error(e); }
  });
  const send = msg => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));
  return {
    setImage: (context, image) => send({ event: 'setImage', context, payload: { image, target: 0 } }),
    setTitle: (context, title) => send({ event: 'setTitle', context, payload: { title, target: 0 } }),
  };
}
