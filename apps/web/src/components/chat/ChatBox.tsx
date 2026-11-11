'use client';
import { useState, useEffect } from 'react';
import { io } from 'socket.io-client';

const socket = io('http://localhost:4006');

export default function ChatBox({ conversationId, userId }: { conversationId: string, userId: string }) {
  const [messages, setMessages] = useState<any[]>([]);
  const [input, setInput] = useState('');

  useEffect(() => {
    socket.emit('join_conversation', conversationId);
    socket.on('new_message', (msg) => {
      setMessages((prev) => [...prev, msg]);
    });
    return () => { socket.off('new_message'); };
  }, [conversationId]);

  const sendMessage = () => {
    socket.emit('send_message', { conversationId, senderId: userId, text: input });
    setInput('');
  };

  return (
    <div className="border rounded p-4 h-96 flex flex-col">
      <div className="flex-1 overflow-y-auto space-y-2">
        {messages.map((m, i) => (
          <div key={i} className={`p-2 rounded ${m.senderId === userId ? 'bg-blue-100 self-end' : 'bg-gray-100'}`}>
            <p className="text-sm">{m.text}</p>
            {m.isCensored && <span className="text-[10px] text-red-500 font-bold">⚠️ CONTACT INFO REMOVED</span>}
          </div>
        ))}
      </div>
      <div className="flex mt-2">
        <input 
          value={input} 
          onChange={(e) => setInput(e.target.value)}
          className="flex-1 border p-2 rounded-l" 
          placeholder="Ask about part condition..."
        />
        <button onClick={sendMessage} className="bg-black text-white px-4 rounded-r">Send</button>
      </div>
    </div>
  );
}
