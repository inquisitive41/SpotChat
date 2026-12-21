import { useEffect, useRef } from 'react';
import { nativeBackButton } from '../telegram.js';

/** Shows Telegram's back button while a handler is given. It also catches Android's system back. */
export function useNativeBack(onBack: (() => void) | null) {
  const handlerRef = useRef(onBack);
  handlerRef.current = onBack;
  const isActive = onBack !== null;

  useEffect(() => {
    const button = nativeBackButton;
    if (!isActive || !button) return;
    const handleClick = () => handlerRef.current?.();
    button.onClick(handleClick);
    button.show();
    return () => {
      button.offClick(handleClick);
      button.hide();
    };
  }, [isActive]);
}
