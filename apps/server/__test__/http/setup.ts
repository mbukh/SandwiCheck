import { type ChildProcess, spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    port: number;
    mongoUri: string;
    dbName: string;
    uploadsDir: string;
    mailDir: string;
    logFile: string;
  }
}

const SERVER_DIR = path.join(import.meta.dirname, '..', '..');

const listen = async (server: net.Server): Promise<number> => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as net.AddressInfo).port;
};

const getFreePort = async (): Promise<number> => {
  const probe = net.createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  return port;
};

// The smallest mail server the app can talk to: every message becomes a file. It takes its time for `slow-...`.
const createMailServer = (mailDir: string): net.Server => {
  let count = 0;
  return net.createServer((socket) => {
    let buffer = '';
    let inMessage = false;
    socket.on('error', () => {});
    socket.write('220 test\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      for (;;) {
        const end = buffer.indexOf(inMessage ? '\r\n.\r\n' : '\r\n');
        if (end === -1) {
          return;
        }
        const text = buffer.slice(0, end);
        buffer = buffer.slice(end + (inMessage ? 5 : 2));
        if (inMessage) {
          inMessage = false;
          const reply = (): unknown => socket.write('250 ok\r\n');
          void fs
            .writeFile(path.join(mailDir, `${String(++count).padStart(5, '0')}.eml`), text)
            .then(() => (/^to: slow-/im.test(text) ? setTimeout(reply, 1000) : reply()));
        } else if (/^DATA/i.test(text)) {
          inMessage = true;
          socket.write('354 go\r\n');
        } else if (/^QUIT/i.test(text)) {
          socket.end('221 bye\r\n');
        } else {
          socket.write('250 ok\r\n');
        }
      }
    });
  });
};

const waitForServer = async (server: ChildProcess, port: number): Promise<boolean> => {
  for (let attempt = 0; attempt < 100 && server.exitCode === null; attempt++) {
    const isOpen = await new Promise<boolean>((resolve) => {
      const socket = net.connect(port, '127.0.0.1', () => resolve(true));
      socket.on('error', () => resolve(false));
      socket.on('connect', () => socket.destroy());
    });
    if (isOpen) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
};

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const mongoUri = process.env.TEST_MONGO_URI;
  if (!mongoUri) {
    throw new Error('TEST_MONGO_URI is not set. Point it at a local MongoDB, e.g. mongodb://127.0.0.1:27018');
  }
  // These tests create and drop a database, so they never run against a remote server.
  if (!['127.0.0.1', 'localhost'].includes(new URL(mongoUri).hostname)) {
    throw new Error('TEST_MONGO_URI must point at this machine');
  }

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sandwicheck-http-'));
  const uploadsDir = path.join(root, 'uploads');
  const mailDir = path.join(root, 'mail');
  const logFile = path.join(root, 'server.log');
  for (const folder of ['ingredients', 'sandwiches', 'profile-pictures', 'unsorted_images']) {
    await fs.mkdir(path.join(uploadsDir, folder), { recursive: true });
  }
  await fs.mkdir(mailDir);

  const mailServer = createMailServer(mailDir);
  const mailPort = await listen(mailServer);
  const port = await getFreePort();
  const dbName = `sandwicheck-http-${process.pid}`;

  const server = spawn(process.execPath, ['--import', './__test__/http/fakeInternet.ts', 'server.ts'], {
    cwd: SERVER_DIR,
    // Only what is listed here: nothing from the developer's own settings.
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      PORT: String(port),
      MONGO_URI: mongoUri,
      MONGO_DB_NAME: dbName,
      UPLOADS_DIR: uploadsDir,
      CLIENT_URL: 'https://sandwicheck.app',
      BCRYPT_SALT_ROUNDS: '4',
      GOOGLE_CLIENT_ID: 'test-client',
      GOOGLE_CLIENT_SECRET: 'test-client-password',
      GOOGLE_REDIRECT_URI: 'https://api.sandwicheck.app/api/v1/auth/google/callback',
      LOG_LEVEL: 'debug',
      MAIL_HOST: '127.0.0.1',
      MAIL_PORT: String(mailPort),
      EMAIL_FROM: 'test@sandwicheck.app',
      MAX_UPLOAD_SIZE_IN_BYTES: '10485760',
      USER_IMAGE_WIDTH: '48',
      USER_IMAGE_HEIGHT: '48',
      PROFILE_IMAGE_EXTENSION: 'jpeg',
      INGREDIENTS_IMAGE_EXTENSION: 'png',
    },
  });
  const log = createWriteStream(logFile);
  server.stdout.pipe(log);
  server.stderr.pipe(log);
  // Listen from the start: an exit that nobody saw would keep the end of the run waiting.
  const exit = new Promise<number | string | null>((resolve) => {
    server.once('close', (code, signal) => resolve(code ?? signal));
  });

  const stop = async (): Promise<{ result: number | string | null; logText: string }> => {
    server.kill('SIGTERM');
    const result = await exit;
    mailServer.close();
    const logText = await fs.readFile(logFile, 'utf8');
    await fs.rm(root, { recursive: true });
    return { result, logText };
  };

  if (!(await waitForServer(server, port))) {
    throw new Error(`The server did not start:\n${(await stop()).logText}`);
  }

  for (const [key, value] of Object.entries({ port, mongoUri, dbName, uploadsDir, mailDir, logFile })) {
    project.provide(key as 'port', value as number);
  }

  return async () => {
    const { result, logText } = await stop();

    const connection = await mongoose.createConnection(mongoUri, { dbName }).asPromise();
    await connection.dropDatabase();
    await connection.close();

    if (result !== 0) {
      // Vitest only prints an error from here and would still report success.
      process.exitCode = 1;
      throw new Error(`The server must stop cleanly on SIGTERM, but it ended with ${result}:\n${logText.slice(-2000)}`);
    }
  };
}
