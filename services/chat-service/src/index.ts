/**
 * Chat service (:4006) — real-time messaging with mandatory censorship.
 *
 * Issue #9: every inbound message is screened by the Rust censor-engine
 * (:5003) before it is persisted or emitted. The raw text is kept only for
 * admin/dispute review; buyers and sellers only ever receive sanitized text.
 */
import express from 'express';
import { createServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { prisma } from '@partspeddle/db';
import { CensorClient } from './censor-client';
import { handleIncomingMessage, type PersistedMessage, type SendMessagePayload } from './handler';

const app: express.Express = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: process.env.NODE_ENV === 'production' ? ['https://partspeddle.com'] : true,
  },
});

const censor = new CensorClient({
  baseUrl: process.env.CENSOR_ENGINE_URL ?? 'http://localhost:5003',
  onFallback: (error) => console.warn('⚠️ censor-engine unavailable, using local rules:', error),
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'chat-service' });
});

io.on('connection', (socket: Socket) => {
  console.log('User connected:', socket.id);

  socket.on('join_conversation', (conversationId: string) => {
    if (typeof conversationId !== 'string' || conversationId.length === 0) return;
    socket.join(conversationId);
  });

  socket.on('send_message', async (data: SendMessagePayload, ack?: (m: unknown) => void) => {
    try {
      const message = await handleIncomingMessage(data, {
        censor,
        persist: (m: Omit<PersistedMessage, 'id' | 'createdAt'>) =>
          prisma.message.create({
            data: {
              conversationId: m.conversationId,
              senderId: m.senderId,
              text: m.text,
              sanitizedText: m.sanitizedText,
              isCensored: m.isCensored,
            },
          }) as unknown as Promise<PersistedMessage>,
      });

      io.to(message.conversationId).emit('new_message', message);
      ack?.(message);
    } catch (error) {
      console.error('Failed to handle message:', error);
      ack?.({ error: 'MESSAGE_FAILED' });
    }
  });
});

const port = Number(process.env.CHAT_SERVICE_PORT ?? 4006);
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`💬 Chat Service running on port ${port}`);
});

export { app, httpServer, io };
