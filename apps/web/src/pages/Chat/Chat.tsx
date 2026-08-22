import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store.js';
import { ArrowLeft, Send, AlertCircle } from 'lucide-react';

interface Message {
  id: number;
  senderId: number;
  text: string;
  createdAt: string;
}

interface RecipientDetails {
  id: number;
  displayName: string;
  avatarUrl: string | null;
}

export default function Chat() {
  const { id } = useParams<{ id: string }>();
  const conversationId = parseInt(id || '0', 10);

  const navigate = useNavigate();
  const { user: currentUser } = useAuthStore();

  // States
  const [messages, setMessages] = useState<Message[]>([]);
  const [recipient, setRecipient] = useState<RecipientDetails | null>(null);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  // References
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isInitialLoadRef = useRef(true);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: isInitialLoadRef.current ? 'auto' : 'smooth' });
  };

  const fetchMessagesAndRecipient = async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      // 1. Fetch messages
      const msgRes = await axios.get(`/conversations/${conversationId}/messages`);
      setMessages(msgRes.data.data);

      // 2. Fetch conversations list to identify recipient details
      // (a fast way to grab name/avatar without adding extra endpoints)
      const convsRes = await axios.get('/conversations');
      const currentChat = convsRes.data.data.find((c: any) => c.id === conversationId);
      if (currentChat?.recipient) {
        setRecipient(currentChat.recipient);
      }
      setError(null);
    } catch (err: any) {
      console.error('Failed to sync chat messages:', err);
      // If conversation is blocked or user has no access (IDOR check)
      if (err.response?.status === 403) {
        setError('Доступ к переписке ограничен.');
      } else {
        setError('Не удалось обновить сообщения.');
      }
    } finally {
      if (!silent) setIsLoading(false);
      if (isInitialLoadRef.current) {
        isInitialLoadRef.current = false;
      }
    }
  };

  // Initial load and scroll setup
  useEffect(() => {
    isInitialLoadRef.current = true;
    fetchMessagesAndRecipient();
  }, [conversationId]);

  // Periodic polling setup (sync every 3 seconds)
  useEffect(() => {
    const timer = setInterval(() => {
      fetchMessagesAndRecipient(true);
    }, 3000);

    return () => clearInterval(timer);
  }, [conversationId]);

  // Auto-scroll when messages state updates
  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isSending) return;

    const messageText = inputText;
    setInputText('');
    setIsSending(true);

    try {
      const response = await axios.post(`/conversations/${conversationId}/messages`, {
        text: messageText,
      });

      // Optimistically append message to stream
      setMessages((prev) => [...prev, response.data.data]);
    } catch (err: any) {
      console.error('Failed to send message:', err);
      setInputText(messageText); // restore text if send failed
      if (err.response?.status === 403) {
        alert('Невозможно отправить сообщение: вы заблокированы или заблокировали этого пользователя.');
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="h-screen flex flex-col bg-tg-bg text-tg-text">
      {/* Top Navbar */}
      <div className="bg-tg-bg/95 border-b border-tg-secondary-bg px-4 py-3 flex items-center max-w-md mx-auto w-full z-10">
        <button onClick={() => navigate(-1)} className="p-1 mr-3 text-tg-hint active:opacity-70">
          <ArrowLeft size={22} />
        </button>

        {recipient && (
          <div className="flex items-center space-x-3 overflow-hidden">
            <div className="w-10 h-10 rounded-full bg-tg-secondary-bg overflow-hidden border border-tg-secondary-bg flex-shrink-0">
              {recipient.avatarUrl ? (
                <img src={recipient.avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-tg-accent font-bold text-sm">
                  {recipient.displayName[0]}
                </div>
              )}
            </div>
            <div>
              <h3 className="font-bold text-sm leading-tight truncate">{recipient.displayName}</h3>
              <span className="text-[10px] text-tg-hint">диалог в SPOT CHAT</span>
            </div>
          </div>
        )}
      </div>

      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto px-4 py-6 space-y-4 max-w-md mx-auto w-full">
        {isLoading ? (
          <div className="flex items-center justify-center h-32">
            <div className="w-6 h-6 border-2 border-tg-accent border-t-transparent rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="flex items-center justify-center p-6 bg-tg-destructive/10 rounded-2xl space-x-2 text-tg-destructive text-xs">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="text-center py-20 text-xs text-tg-hint">
            Напишите первое сообщение, чтобы начать диалог.
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((msg) => {
              const isOutgoing = msg.senderId === currentUser?.id;
              const time = new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

              return (
                <div key={msg.id} className={`flex ${isOutgoing ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[75%] px-4 py-2.5 rounded-2xl shadow-sm text-sm break-words relative flex flex-col ${
                      isOutgoing
                        ? 'bg-tg-button text-tg-button-text rounded-tr-none'
                        : 'bg-tg-secondary-bg text-tg-text rounded-tl-none'
                    }`}
                  >
                    <span>{msg.text}</span>
                    <span
                      className={`text-[9px] mt-1 text-right self-end ${
                        isOutgoing ? 'text-tg-button-text/75' : 'text-tg-hint/75'
                      }`}
                    >
                      {time}
                    </span>
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Message Input Footer Form */}
      <div className="p-4 bg-tg-bg border-t border-tg-secondary-bg max-w-md mx-auto w-full pb-6">
        <form onSubmit={handleSendMessage} className="flex space-x-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Сообщение..."
            disabled={!!error || isSending}
            className="input-field py-3 text-xs"
          />
          <button
            type="submit"
            disabled={!inputText.trim() || isSending || !!error}
            className="p-3 bg-tg-button text-tg-button-text rounded-2xl active:scale-95 disabled:opacity-50 transition-transform flex items-center justify-center flex-shrink-0"
          >
            <Send size={18} />
          </button>
        </form>
      </div>
    </div>
  );
}
