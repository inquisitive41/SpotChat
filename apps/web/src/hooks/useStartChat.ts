import { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { showAlert } from '../telegram.js';

/** Opens the chat with a user, creating the conversation on first contact. */
export function useStartChat() {
  const navigate = useNavigate();
  const [isStartingChat, setIsStartingChat] = useState(false);

  const startChat = async (targetUserId: number) => {
    if (isStartingChat) return;
    setIsStartingChat(true);
    try {
      // The API returns the existing conversation if there already is one
      const response = await axios.post('/chats', { targetUserId });
      navigate(`/chats/${response.data.data.id}`);
    } catch (err: any) {
      console.error('Failed to start chat:', err);
      showAlert(
        err.response?.status === 403
          ? 'Невозможно начать диалог: вы заблокированы или заблокировали этого пользователя.'
          : 'Не удалось открыть диалог. Попробуйте ещё раз.'
      );
    } finally {
      setIsStartingChat(false);
    }
  };

  return { startChat, isStartingChat };
}
