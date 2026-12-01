// A development-only DevTools Protocol client: launches headless Chrome, opens a tab, and speaks
// the protocol over a hand-rolled WebSocket with Node's standard library alone. Used by the
// screenshot driver and the browser play test; never shipped with the game.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { request } from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import path from 'node:path';

export const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function httpJson(port, method, pathname) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: pathname, method }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(new Error(`bad json from ${pathname}: ${body.slice(0, 160)}`));
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function waitForDevtools(port, deadline) {
  while (Date.now() < deadline) {
    try {
      return await httpJson(port, 'GET', '/json/version');
    } catch {
      await sleep(150);
    }
  }
  throw new Error('Chrome never opened its debugging port');
}

function encodeFrame(payload, opcode) {
  const mask = crypto.randomBytes(4);
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, 0x80 | length]);
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  const masked = Buffer.alloc(length);
  for (let i = 0; i < length; i += 1) masked[i] = payload[i] ^ mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}

class Socket {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.nextId = 1;
    this.pending = new Map();
    this.onEvent = () => {};
    socket.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.drain();
    });
  }

  static connect(url) {
    return new Promise((resolve, reject) => {
      const parsed = new URL(url);
      const socket = net.connect(Number(parsed.port), parsed.hostname);
      const key = crypto.randomBytes(16).toString('base64');
      let handshake = Buffer.alloc(0);
      let upgraded = false;
      const fail = (error) => reject(error);
      socket.once('error', fail);
      socket.once('connect', () => {
        socket.write(
          `GET ${parsed.pathname}${parsed.search} HTTP/1.1\r\nHost: ${parsed.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
        );
      });
      socket.on('data', function onHandshake(chunk) {
        if (upgraded) return;
        handshake = Buffer.concat([handshake, chunk]);
        const end = handshake.indexOf('\r\n\r\n');
        if (end === -1) return;
        const head = handshake.subarray(0, end).toString();
        if (!head.includes('101')) {
          socket.off('data', onHandshake);
          reject(new Error(`websocket refused: ${head.split('\r\n')[0]}`));
          return;
        }
        socket.off('data', onHandshake);
        socket.off('error', fail);
        upgraded = true;
        const client = new Socket(socket);
        client.buffer = handshake.subarray(end + 4);
        resolve(client);
        client.drain();
      });
    });
  }

  drain() {
    for (;;) {
      if (this.buffer.length < 2) return;
      const first = this.buffer[0];
      const second = this.buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        length = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskOffset = offset;
      if (masked) offset += 4;
      if (this.buffer.length < offset + length) return;
      const payload = Buffer.from(this.buffer.subarray(offset, offset + length));
      if (masked) {
        for (let i = 0; i < payload.length; i += 1) payload[i] ^= this.buffer[maskOffset + (i % 4)];
      }
      this.buffer = this.buffer.subarray(offset + length);
      if (opcode === 8) {
        this.socket.end();
        return;
      }
      if (opcode === 9) {
        this.socket.write(encodeFrame(payload, 0x0a));
        continue;
      }
      if (opcode === 1 || opcode === 0) {
        this.fragments.push(payload);
        if (fin) {
          const text = Buffer.concat(this.fragments).toString('utf8');
          this.fragments = [];
          this.handle(text);
        }
      }
    }
  }

  handle(text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (message.id && this.pending.has(message.id)) {
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else if (message.method) {
      this.onEvent(message);
    }
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.socket.write(encodeFrame(Buffer.from(JSON.stringify({ id, method, params })), 0x01));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`timed out: ${method}`));
      }, 30000);
    });
  }

  close() {
    this.socket.destroy();
  }
}

/** Start headless Chrome and return a handle that opens tabs and shuts it down. */
export async function launch({ width = 1280, height = 720 } = {}) {
  const port = 9400 + Math.floor(Math.random() * 300);
  const profile = path.resolve('shots-raw', `profile-${port}`);
  rmSync(profile, { recursive: true, force: true });
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--hide-scrollbars',
      `--window-size=${width},${height}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  await waitForDevtools(port, Date.now() + 20000);

  async function open(url) {
    const target = await httpJson(port, 'PUT', `/json/new?${encodeURIComponent('about:blank')}`);
    const socket = await Socket.connect(target.webSocketDebuggerUrl);
    const errors = [];
    socket.onEvent = (message) => {
      if (message.method === 'Runtime.exceptionThrown') {
        const detail = message.params.exceptionDetails;
        errors.push(detail.exception?.description || detail.text);
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        errors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '));
      }
    };
    // A tab can go away mid-run (a crash, a closed target): record it instead of letting the
    // net socket throw an unhandled 'error' that takes the whole tool down with it.
    socket.socket.on('error', (error) => {
      errors.push(`socket: ${error.message}`);
    });
    await socket.send('Page.enable');
    await socket.send('Runtime.enable');
    await socket.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await socket.send('Page.navigate', { url });
    return {
      socket,
      errors,
      evaluate: (expression) => evaluate(socket, expression),
      key: (code, key, keyCode) => press(socket, code, key, keyCode),
      close: async () => {
        socket.close();
        await httpJson(port, 'GET', `/json/close/${target.id}`).catch(() => {});
      },
    };
  }

  return {
    open,
    stop: async () => {
      chrome.kill();
      await sleep(400);
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

export async function evaluate(socket, expression) {
  const result = await socket.send('Runtime.evaluate', { expression, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'evaluate failed');
  return result.result.value;
}

/** A real key press: keyDown then keyUp, as the browser would deliver it. */
export async function press(socket, code, key, keyCode) {
  for (const type of ['keyDown', 'keyUp']) {
    await socket.send('Input.dispatchKeyEvent', {
      type,
      code,
      key,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
    });
  }
  await sleep(60);
}
