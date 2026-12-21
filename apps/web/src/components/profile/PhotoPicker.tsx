import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import axios from 'axios';
import { Camera, User as UserIcon } from 'lucide-react';
import { useAuthStore } from '../../store/auth.store.js';

const PHOTO_SIZE = 512;

/** Crops to a square and re-encodes as JPEG, which also drops EXIF data such as GPS. */
async function toSquareJpeg(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();

    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PHOTO_SIZE;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
    context.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      PHOTO_SIZE,
      PHOTO_SIZE
    );
    return await new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Encoding failed'))), 'image/jpeg', 0.85)
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function PhotoPicker() {
  const { user, updateUser } = useAuthStore();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;
  const hasUploadedPhoto = user.avatarUrl?.startsWith('/media/');

  const run = async (request: () => Promise<{ data: { data: { avatarUrl: string | null } } }>, message: string) => {
    setIsBusy(true);
    setError(null);
    try {
      const response = await request();
      const current = useAuthStore.getState().user;
      if (current) updateUser({ ...current, avatarUrl: response.data.data.avatarUrl });
    } catch (err) {
      console.error('Photo update failed:', err);
      setError(message);
    } finally {
      setIsBusy(false);
    }
  };

  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow choosing the same file again
    if (!file) return;
    run(async () => {
      const photo = await toSquareJpeg(file);
      return axios.put('/profiles/me/photo', photo, { headers: { 'Content-Type': 'image/jpeg' } });
    }, 'Не удалось загрузить фото. Попробуйте другое изображение.');
  };

  return (
    <div className="flex items-center space-x-4">
      <div className="w-20 h-20 rounded-full overflow-hidden bg-tg-secondary-bg flex items-center justify-center flex-shrink-0">
        {user.avatarUrl ? (
          <img src={user.avatarUrl} alt="Ваше фото" className="w-full h-full object-cover" />
        ) : (
          <UserIcon size={36} className="text-tg-hint" />
        )}
      </div>
      <div className="flex-1 space-y-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          aria-label="Файл фото"
          className="hidden"
          onChange={handleFile}
        />
        <button
          type="button"
          disabled={isBusy}
          onClick={() => inputRef.current?.click()}
          className="btn-secondary py-2.5 text-sm flex items-center justify-center space-x-2"
        >
          <Camera size={16} />
          <span>{isBusy ? 'Сохранение...' : hasUploadedPhoto ? 'Изменить фото' : 'Загрузить фото'}</span>
        </button>
        {hasUploadedPhoto && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => run(() => axios.delete('/profiles/me/photo'), 'Не удалось удалить фото.')}
            className="w-full py-1 text-sm text-tg-destructive disabled:opacity-50"
          >
            Удалить фото
          </button>
        )}
        {error && (
          <p role="alert" className="text-xs text-tg-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
