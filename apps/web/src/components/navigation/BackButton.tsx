import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useNativeBack } from '../../hooks/useNativeBack.js';
import { nativeBackButton } from '../../telegram.js';

/** Uses Telegram's back button, or draws an arrow where Telegram has none. */
export default function BackButton() {
  const navigate = useNavigate();
  const goBack = () => navigate(-1);
  useNativeBack(goBack);

  if (nativeBackButton) return null;
  return (
    <button type="button" aria-label="Назад" onClick={goBack} className="p-2 -ml-2 mr-2 text-tg-hint active:opacity-70">
      <ArrowLeft size={22} />
    </button>
  );
}
