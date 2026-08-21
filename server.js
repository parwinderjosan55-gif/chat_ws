import http from 'node:http';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { URL } from 'node:url';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { WebSocketServer, WebSocket } from 'ws';

const port = Number.parseInt(process.env.PORT ?? '8080', 10);
const maxMessageLength = Number.parseInt(process.env.MAX_MESSAGE_LENGTH ?? '2000', 10);

function initializeFirebase() {
  if (getApps().length > 0) return getAuth();

  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const app = serviceAccountJson
    ? initializeApp({ credential: cert(JSON.parse(serviceAccountJson)) })
    : initializeApp();

  return getAuth(app);
}

const firebaseAuth = initializeFirebase();
const clients = new Set();

function getToken(requestUrl, request) {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith('Bearer ')) {
    return authorization.slice('Bearer '.length).trim();
  }

  return new URL(requestUrl, `http://${request.headers.host}`).searchParams.get('token');
}

function sendJson(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function broadcast(roomId, payload) {
  for (const client of clients) {
    if (client.roomId === roomId) sendJson(client.socket, payload);
  }
}

function closeWithError(socket, code, message) {
  sendJson(socket, { type: 'error', code, message });
  socket.close(1008, message);
}

const server = http.createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true }));
    return;
  }

  response.writeHead(404, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ error: 'Not found' }));
});

const webSocketServer = new WebSocketServer({ noServer: true });

server.on('upgrade', async (request, socket, head) => {
  try {
    const token = getToken(request.url, request);
    if (!token) throw new Error('Missing Firebase ID token');

    const user = await firebaseAuth.verifyIdToken(token);
    const requestUrl = new URL(request.url, `http://${request.headers.host}`);
    const roomId = requestUrl.searchParams.get('roomId') || 'general';

    webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
      webSocketServer.emit('connection', webSocket, { user, roomId });
    });
  } catch (error) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    console.warn(`WebSocket authentication failed: ${error.message}`);
  }
});

webSocketServer.on('connection', (socket, { user, roomId }) => {
  const client = { socket, uid: user.uid, roomId };
  clients.add(client);

  sendJson(socket, {
    type: 'connected',
    roomId,
    user: { uid: user.uid, displayName: user.name ?? null },
  });

  socket.on('message', (rawMessage) => {
    let message;
    try {
      message = JSON.parse(rawMessage.toString());
    } catch {
      closeWithError(socket, 'INVALID_JSON', 'Messages must be valid JSON.');
      return;
    }

    if (message.type !== 'message' || typeof message.text !== 'string') {
      sendJson(socket, { type: 'error', code: 'INVALID_MESSAGE', message: 'Use { type: "message", text: "..." }.' });
      return;
    }

    const text = message.text.trim();
    if (!text || text.length > maxMessageLength) {
      sendJson(socket, { type: 'error', code: 'INVALID_TEXT', message: `Text must be 1-${maxMessageLength} characters.` });
      return;
    }

    broadcast(roomId, {
      type: 'message',
      id: randomUUID(),
      roomId,
      text,
      sentAt: new Date().toISOString(),
      sender: { uid: user.uid, displayName: user.name ?? null },
    });
  });

  socket.on('close', () => clients.delete(client));
  socket.on('error', () => clients.delete(client));
});

server.listen(port, () => {
  console.log(`Chat WebSocket server listening on http://localhost:${port}`);
});
