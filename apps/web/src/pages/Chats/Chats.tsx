import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { MessageSquare, Calendar, ChevronRight } from 'lucide-react';

interface Conversation {
  id: number;
  updatedAt: string;
  unreadCount: number;
  lastMessage: {
    id: number;
    text: string;
    senderId: number;
    createdAt: string;
  } | null;
  recipient: {
    id: number;
    username: string | null;
    displayName: string;
    avatarUrl: string | null;
  } | null;
}

export default function Chats() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const fetchConversations = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await axios.get('/conversations');
      setConversations(response.data.data);
    } catch (err) {
      console.error('Failed to load conversations:', err);
      setError('Не удалось загрузить список диалогов.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchConversations();
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-tg-bg text-tg-text">
      {/* Top Header */}
      <div className="sticky top-0 bg-tg-bg/95 backdrop-blur-md z-10 px-4 py-3.5 border-b border-tg-secondary-bg flex items-center space-x-2 max-w-md mx-auto w-full">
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
            <button onClick={fetchConversations} className="btn-primary py-2 px-6 max-w-xs mx-auto">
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
              if (!chat.recipient) return null;

              const hasLastMsg = !!chat.lastMessage;
              const formattedDate = hasLastMsg
                ? new Date(chat.lastMessage!.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : new Date(chat.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

              return (
                <div
                  key={chat.id}
                  onClick={() => navigate(`/chats/${chat.id}`)}
                  className="flex items-center justify-between py-3.5 cursor-pointer active:bg-tg-secondary-bg/20 transition-colors"
                >
                  <div className="flex items-center space-x-3.5 overflow-hidden flex-1 mr-2">
                    {/* Avatar */}
                    <div className="w-12 h-12 rounded-full border border-tg-secondary-bg overflow-hidden bg-tg-secondary-bg flex-shrink-0">
                      {chat.recipient.avatarUrl ? (
                        <img src={chat.recipient.avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-tg-secondary-bg text-tg-accent font-bold text-base">
                          {chat.recipient.displayName[0]}
                        </div>
                      )}
                    </div>

                    {/* Meta info */}
                    <div className="overflow-hidden flex-1">
                      <h4 className="font-bold text-sm text-tg-text truncate">{chat.recipient.displayName}</h4>
                      <p className="text-xs text-tg-hint truncate mt-0.5">
                        {chat.lastMessage ? chat.lastMessage.text : 'Диалог создан'}
                      </p>
                    </div>
                  </div>

                  {/* Date and Badges */}
                  <div className="flex flex-col items-end space-y-1 flex-shrink-0">
                    <span className="text-[10px] text-tg-hint">{formattedDate}</span>
                    {chat.unreadCount > 0 && (
                      <span className="bg-tg-accent text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                        {chat.unreadCount}
                      </span>
                    )}
                    <ChevronRight size={14} className="text-tg-hint/40" />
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
