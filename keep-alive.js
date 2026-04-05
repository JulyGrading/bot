/**
 * X8 Discord Bot - Keep Alive & Presence
 * Connects to Discord Gateway to show the bot as "Online"
 * with status: Watching x8dma.com
 *
 * Run: node keep-alive.js
 * Stop: Ctrl+C
 */

const WebSocket = require('ws');
const http = require('http');

const BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
if (!BOT_TOKEN) {
    console.error('ERROR: Set DISCORD_BOT_TOKEN environment variable');
    process.exit(1);
}

const PORT = process.env.PORT || 3000;
const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';

let ws;
let heartbeatInterval = null;
let lastSequence = null;
let sessionId = null;
let resumeUrl = null;
let reconnectAttempts = 0;

function log(msg) {
    console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);
}

function connect(resume = false) {
    const url = resume && resumeUrl ? `${resumeUrl}/?v=10&encoding=json` : GATEWAY_URL;
    ws = new WebSocket(url);

    ws.on('open', () => {
        log('Connected to Discord Gateway');
        reconnectAttempts = 0;
    });

    ws.on('message', (data) => {
        const payload = JSON.parse(data);
        const { op, t, s, d } = payload;

        if (s) lastSequence = s;

        switch (op) {
            // Dispatch
            case 0:
                if (t === 'READY') {
                    sessionId = d.session_id;
                    resumeUrl = d.resume_gateway_url;
                    log(`Bot online as ${d.user.username}#${d.user.discriminator} (${d.user.id})`);
                }
                if (t === 'RESUMED') {
                    log('Session resumed successfully');
                }
                break;

            // Heartbeat request
            case 1:
                sendHeartbeat();
                break;

            // Reconnect
            case 7:
                log('Server requested reconnect');
                ws.close();
                setTimeout(() => connect(true), 1000);
                break;

            // Invalid Session
            case 9:
                log(`Invalid session (resumable: ${d})`);
                sessionId = null;
                setTimeout(() => connect(false), 5000);
                break;

            // Hello
            case 10:
                startHeartbeat(d.heartbeat_interval);
                if (resume && sessionId) {
                    sendResume();
                } else {
                    sendIdentify();
                }
                break;

            // Heartbeat ACK
            case 11:
                break;
        }
    });

    ws.on('close', (code) => {
        log(`Disconnected (code: ${code})`);
        clearInterval(heartbeatInterval);

        // Don't reconnect on authentication failure
        if (code === 4004) {
            log('Invalid bot token! Check your DISCORD_BOT_TOKEN.');
            process.exit(1);
        }

        reconnectAttempts++;
        const delay = Math.min(reconnectAttempts * 2000, 30000);
        log(`Reconnecting in ${delay / 1000}s...`);
        setTimeout(() => connect(!!sessionId), delay);
    });

    ws.on('error', (err) => {
        log(`WebSocket error: ${err.message}`);
    });
}

function sendHeartbeat() {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ op: 1, d: lastSequence }));
    }
}

function startHeartbeat(interval) {
    clearInterval(heartbeatInterval);
    // First heartbeat with jitter
    setTimeout(() => {
        sendHeartbeat();
        heartbeatInterval = setInterval(sendHeartbeat, interval);
    }, interval * Math.random());
}

function sendIdentify() {
    ws.send(JSON.stringify({
        op: 2,
        d: {
            token: BOT_TOKEN,
            intents: 0, // No intents needed — we only set presence
            properties: {
                os: 'windows',
                browser: 'x8-bot',
                device: 'x8-bot'
            },
            presence: {
                activities: [{
                    name: 'x8dma.com',
                    type: 3 // 0=Playing, 1=Streaming, 2=Listening, 3=Watching
                }],
                status: 'online',
                afk: false
            }
        }
    }));
    log('Sent IDENTIFY with presence: Watching x8dma.com');
}

function sendResume() {
    ws.send(JSON.stringify({
        op: 6,
        d: {
            token: BOT_TOKEN,
            session_id: sessionId,
            seq: lastSequence
        }
    }));
    log('Sent RESUME');
}

// Graceful shutdown
process.on('SIGINT', () => {
    log('Shutting down...');
    if (ws) ws.close(1000);
    process.exit(0);
});

log('Starting X8 Bot keep-alive...');
connect();

// Health check HTTP server (keeps Render from sleeping)
const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(`x8 bot online | session: ${sessionId ? 'active' : 'connecting'}`);
});
server.listen(PORT, () => log(`Health server listening on port ${PORT}`));
