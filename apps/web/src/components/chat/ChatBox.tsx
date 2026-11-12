'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  /** Server-side sanitized copy — the only text buyers/sellers ever receive. */
  text: string;
  isCensored: boolean;
  createdAt: string;
}

interface ChatBoxProps {
  conversationId: string;
  userId: string;
  /** Defaults to NEXT_PUBLIC_CHAT_URL, then the local gateway. */
  chatUrl?: string;
  placeholder?: string;
  censoredLabel?: string;
}

export default function ChatBox({
  conversationId,
  userId,
  chatUrl = process.env.NEXT_PUBLIC_CHAT_URL ?? 'http://localhost:4006',
  placeholder = 'Ask the yard about fitment...',
  censoredLabel = '⚠️ Contact info removed',
}: ChatBoxProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    // One socket per mounted chat — never share a module-level connection.
    const socket = io(chatUrl, { autoConnect: true });
    socketRef.current = socket;

    socket.emit('join_conversation', conversationId);

    const onMessage = (msg: ChatMessage) => {
      if (msg.conversationId !== conversationId) return;
      setMessages((prev) => [...prev, msg]);
    };

    socket.on('new_message', onMessage);

    return () => {
      socket.off('new_message', onMessage);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [conversationId, chatUrl]);

  const sendMessage = useCallback(() => {
    const text = input.trim();
    if (!text || !socketRef.current) return;

    socketRef.current.emit('send_message', { conversationId, senderId: userId, text });
    setInput('');
  }, [conversationId, input, userId]);

  return (
    <div className="flex h-96 flex-col rounded border p-4">
      <div className="flex-1 space-y-2 overflow-y-auto" aria-live="polite">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded p-2 ${m.senderId === userId ? 'bg-blue-100' : 'bg-gray-100'}`}
          >
            <p className="text-sm">{m.text}</p>
            {m.isCensored && (
              <span className="text-[10px] font-bold text-red-500">{censoredLabel}</span>
            )}
          </div>
        ))}
      </div>
      <div className="mt-2 flex">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
          className="flex-1 rounded-l border p-2"
          placeholder={placeholder}
          aria-label={placeholder}
        />
        <button onClick={sendMessage} className="rounded-r bg-black px-4 text-white">
          Send
        </button>
      </div>
    </div>
  );
}
