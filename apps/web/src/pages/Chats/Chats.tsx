import { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { MessageSquare, Check, CheckCheck } from 'lucide-react';
import { useAuthStore } from '../../store/auth.store.js';
import { messagePreview } from '../../components/chat/api.js';
import type { Attachment, MessageType } from '../../components/chat/api.js';
import { plainText } from '../../components/chat/format.js';

interface Conversation {
  id: number;
  updatedAt: string;
  unreadCount: number;
  isTyping: boolean;
  latestMessage: {
    id: number;
    type: MessageType;
    content: string;
    attachment: Attachment | null;
    deleted: boolean;
    senderId: number;
    createdAt: string;
    deliveredAt: string | null;
    readAt: string | null;
  } | null;
  otherParticipant: {
    id: number;
    username: string | null;
    displayName: string;
    avatarUrl: string | null;
    isOnline?: boolean;
  } | null;
}

const POLL_MS = 5000;

function shortTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const days = (now.getTime() - date.getTime()) / 86400000;
  if (days < 7) return date.toLocaleDateString('ru-RU', { weekday: 'short' });
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

export default function Chats() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const myId = useAuthStore((state) => state.user?.id);

  const fetchConversations = async (silent = false) => {
    if (!silent) {
      setIsLoading(true);
      setError(null);
    }
    try {
      const response = await axios.get('/chats');
      setConversations(response.data.data);
      setError(null);
    } catch (err) {
      console.error('Failed to load conversations:', err);
      if (!silent) setError('Не удалось загрузить список диалогов.');
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchConversations();
    const timer = window.setInterval(() => !document.hidden && fetchConversations(true), POLL_MS);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-tg-bg text-tg-text">
      {/* Top Header */}
      <div className="sticky top-0 bg-tg-bg z-10 px-4 pb-3.5 safe-header border-b border-tg-secondary-bg flex items-center space-x-2 max-w-md mx-auto w-full">
        <MessageSquare className="text-tg-accent" size={22} />
        <h1 className="font-bold text-lg">Мои диалоги</h1>
      </div>

      {/* Conversations stream */}
      <div className="flex-1 max-w-md mx-auto w-full px-4 py-6 space-y-3 pb-24">
        {isLoading ? (
          // Skeleton loader
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="w-full bg-tg-secondary-bg/30 h-20 rounded-2xl animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-tg-destructive font-medium">{error}</p>
            <button onClick={() => fetchConversations()} className="btn-primary py-2 px-6 max-w-xs mx-auto">
              Попробовать снова
            </button>
          </div>
        ) : conversations.length === 0 ? (
          // Empty State
          <div className="text-center py-24 space-y-4">
            <div className="text-tg-hint text-6xl">💬</div>
            <h3 className="font-bold text-lg">Сообщений пока нет</h3>
            <p className="text-xs text-tg-hint max-w-xs mx-auto leading-relaxed">
              Начните диалог с кем-нибудь на карте или в поиске людей, кликнув кнопку «Написать» в карточке профиля.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-tg-secondary-bg/40">
            {conversations.map((chat) => {
              if (!chat.otherParticipant) return null;

              const last = chat.latestMessage;
              const isMine = !!last && last.senderId === myId;
              const preview = chat.isTyping
                ? 'печатает…'
                : last
                  ? `${isMine ? 'Вы: ' : ''}${plainText(messagePreview(last))}`
                  : 'Диалог создан';

              return (
                <div
                  key={chat.id}
                  onClick={() => navigate(`/chats/${chat.id}`)}
                  className="flex items-center justify-between py-3.5 cursor-pointer active:bg-tg-secondary-bg/20 transition-colors"
                >
                  <div className="flex items-center space-x-3.5 overflow-hidden flex-1 mr-2">
                    <div className="relative w-12 h-12 flex-shrink-0">
                      <div className="w-12 h-12 rounded-full border border-tg-secondary-bg overflow-hidden bg-tg-secondary-bg">
                        {chat.otherParticipant.avatarUrl ? (
                          <img src={chat.otherParticipant.avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-tg-secondary-bg text-tg-accent font-bold text-base">
                            {chat.otherParticipant.displayName[0]}
                          </div>
                        )}
                      </div>
                      {chat.otherParticipant.isOnline && (
                        <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-green-500 border-2 border-tg-bg" />
                      )}
                    </div>

                    <div className="overflow-hidden flex-1">
                      <h4 className="font-bold text-sm text-tg-text truncate">{chat.otherParticipant.displayName}</h4>
                      <p
                        className={`text-xs truncate mt-0.5 ${
                          chat.isTyping ? 'text-tg-accent' : chat.unreadCount ? 'text-tg-text' : 'text-tg-hint'
                        }`}
                      >
                        {preview}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end space-y-1.5 flex-shrink-0">
                    <span className="flex items-center space-x-1 text-[10px] text-tg-hint">
                      {isMine && !last!.deleted && (
                        last!.readAt ? (
                          <CheckCheck size={14} className="text-tg-accent" />
                        ) : last!.deliveredAt ? (
                          <CheckCheck size={14} />
                        ) : (
                          <Check size={14} />
                        )
                      )}
                      <span>{shortTime(last ? last.createdAt : chat.updatedAt)}</span>
                    </span>
                    {chat.unreadCount > 0 ? (
                      <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-tg-button text-tg-button-text text-[11px] font-bold flex items-center justify-center">
                        {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                      </span>
                    ) : (
                      <span className="h-5" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
