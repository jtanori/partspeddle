import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { prisma } from '@partspeddle/db';
import axios from 'axios';

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: "*" } });

const CENSOR_ENGINE_URL = process.env.CENSOR_ENGINE_URL || 'http://localhost:5003';

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('join_conversation', (conversationId) => {
    socket.join(conversationId);
  });

  socket.on('send_message', async (data) => {
    const { conversationId, senderId, text } = data;

    // 1. Call Rust Censor Engine
    const censorRes = await axios.post(`${CENSOR_ENGINE_URL}/check`, { text });
    const { sanitized_text, is_censored } = censorRes.data;

    // 2. Save to DB
    const message = await prisma.message.create({
      data: {
        conversationId,
        senderId,
        text, // Original for admin review
        sanitizedText: sanitized_text,
        isCensored: is_censored
      }
    });

    // 3. Emit Sanitized message to the room
    io.to(conversationId).emit('new_message', {
        ...message,
        text: sanitized_text // Buyers/Sellers ONLY see sanitized version
    });
  });
});

httpServer.listen(4006, () => {
  console.log('💬 Chat Service running on port 4006');
});
