# Firebase-authenticated chat WebSocket

A small WebSocket chat server that authenticates every connection with a Firebase ID token.

## Setup

1. Install Node.js 18 or newer.
2. Create Firebase Admin credentials using one of these methods:
   - Set `GOOGLE_APPLICATION_CREDENTIALS` to a service-account JSON path.
   - Set `FIREBASE_SERVICE_ACCOUNT_JSON` to the service-account JSON string.
   - In Google Cloud/Firebase hosting, use the platform's default credentials.
3. Install dependencies:

```bash
npm install
```

4. Start the server:

```bash
npm start
```

The health check is available at `http://localhost:8080/health`.

## Client connection

The preferred browser-compatible connection is to pass the Firebase ID token in the URL:

```js
const token = await user.getIdToken();
const socket = new WebSocket(
  `ws://localhost:8080?roomId=general&token=${encodeURIComponent(token)}`,
);
```

Non-browser clients may instead send `Authorization: Bearer <token>` during the WebSocket handshake.

Send messages as JSON:

```json
{"type":"message","text":"Hello"}
```

Messages are broadcast only to authenticated clients in the same `roomId`. The server sends `connected`, `message`, and `error` events. Never use a Firebase client token as the Admin SDK credential; the server must use a service account or trusted platform credentials to verify it.
