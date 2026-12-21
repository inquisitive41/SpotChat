import { useState, useEffect } from 'react';
import type { FormEvent } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import PhotoPicker from '../../components/profile/PhotoPicker.js';
import { useAuthStore } from '../../store/auth.store.js';

interface CatalogItem {
  id: number;
  name: string;
}

interface ChipGroupProps {
  title: string;
  items: CatalogItem[];
  selectedIds: number[];
  onChange: (ids: number[]) => void;
}

function ChipGroup({ title, items, selectedIds, onChange }: ChipGroupProps) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-tg-hint px-1 mb-2">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {items.map((item) => {
          const isSelected = selectedIds.includes(item.id);
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() =>
                onChange(isSelected ? selectedIds.filter((id) => id !== item.id) : [...selectedIds, item.id])
              }
              className={`px-4 py-2.5 rounded-full text-sm font-medium active:scale-95 transition-transform ${
                isSelected ? 'bg-tg-button text-tg-button-text' : 'bg-tg-secondary-bg text-tg-text'
              }`}
            >
              {item.name}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

const toIds = (items?: CatalogItem[]) => (items ?? []).map((item) => item.id);

export default function EditProfile() {
  const navigate = useNavigate();
  const { user, updateProfile } = useAuthStore();
  const profile = user?.profile;

  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [birthDate, setBirthDate] = useState(profile?.birthDate?.slice(0, 10) ?? '');
  const [country, setCountry] = useState(profile?.country ?? '');
  const [city, setCity] = useState(profile?.city ?? '');
  const [languageIds, setLanguageIds] = useState<number[]>(toIds(profile?.languages));
  const [goalIds, setGoalIds] = useState<number[]>(toIds(profile?.goals));
  const [interestIds, setInterestIds] = useState<number[]>(toIds(profile?.interests));

  const [languages, setLanguages] = useState<CatalogItem[]>([]);
  const [goals, setGoals] = useState<CatalogItem[]>([]);
  const [interests, setInterests] = useState<CatalogItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The router keeps the scroll position of the previous page
  useEffect(() => {
    window.scrollTo(0, 0);
    return () => window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    Promise.all([
      axios.get('/profiles/languages'),
      axios.get('/profiles/goals'),
      axios.get('/profiles/interests'),
    ])
      .then(([languagesRes, goalsRes, interestsRes]) => {
        setLanguages(languagesRes.data.data);
        setGoals(goalsRes.data.data);
        setInterests(interestsRes.data.data);
      })
      .catch((err) => {
        console.error('Failed to load catalogs:', err);
        setError('Не удалось загрузить списки языков, целей и интересов.');
      });
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      const response = await axios.patch('/profiles/me', {
        displayName: displayName.trim(),
        bio: bio.trim(),
        birthDate,
        country: country.trim(),
        city: city.trim(),
        languageIds,
        goalIds,
        interestIds,
      });
      updateProfile(response.data.data);
      navigate('/profile', { replace: true });
    } catch (err) {
      console.error('Failed to save profile:', err);
      setError('Не удалось сохранить анкету. Попробуйте ещё раз.');
      setIsSaving(false);
    }
  };

  const today = new Date().toISOString().slice(0, 10);

  return (
    <form onSubmit={handleSubmit} className="min-h-screen flex flex-col bg-tg-bg text-tg-text">
      <div className="sticky top-0 bg-tg-bg z-10 px-4 pb-3 safe-header border-b border-tg-secondary-bg flex items-center max-w-md mx-auto w-full">
        <button type="button" aria-label="Назад" onClick={() => navigate(-1)} className="p-2 -ml-2 mr-2 text-tg-hint">
          <ArrowLeft size={22} />
        </button>
        <h1 className="font-bold text-lg">Моя анкета</h1>
      </div>

      <div className="flex-1 max-w-md mx-auto w-full px-4 py-6 space-y-6">
        <PhotoPicker />

        <label className="block space-y-2">
          <span className="text-sm font-semibold text-tg-hint px-1">Имя</span>
          <input
            type="text"
            className="input-field"
            maxLength={50}
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </label>

        <label className="block space-y-2">
          <span className="text-sm font-semibold text-tg-hint px-1 flex justify-between">
            <span>О себе</span>
            <span className="font-normal">{bio.length}/500</span>
          </span>
          <textarea
            className="input-field h-28 resize-none"
            maxLength={500}
            placeholder="Кто вы, чем занимаетесь и кого ищете"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
          />
        </label>

        <label className="block space-y-2">
          <span className="text-sm font-semibold text-tg-hint px-1">Дата рождения</span>
          <input
            type="date"
            className="input-field"
            min="1900-01-01"
            max={today}
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-2">
            <span className="text-sm font-semibold text-tg-hint px-1">Страна</span>
            <input
              type="text"
              className="input-field"
              maxLength={100}
              value={country}
              onChange={(e) => setCountry(e.target.value)}
            />
          </label>
          <label className="block space-y-2">
            <span className="text-sm font-semibold text-tg-hint px-1">Город</span>
            <input
              type="text"
              className="input-field"
              maxLength={100}
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
          </label>
        </div>

        <ChipGroup title="Языки" items={languages} selectedIds={languageIds} onChange={setLanguageIds} />
        <ChipGroup title="Цели общения" items={goals} selectedIds={goalIds} onChange={setGoalIds} />
        <ChipGroup title="Интересы" items={interests} selectedIds={interestIds} onChange={setInterestIds} />
      </div>

      <div className="sticky bottom-0 bg-tg-bg border-t border-tg-secondary-bg px-4 pt-4 safe-footer max-w-md mx-auto w-full space-y-3">
        {error && (
          <p role="alert" className="text-sm text-tg-destructive">
            {error}
          </p>
        )}
        <button type="submit" disabled={isSaving || !displayName.trim()} className="btn-primary disabled:opacity-50">
          {isSaving ? 'Сохранение...' : 'Сохранить'}
        </button>
      </div>
    </form>
  );
}
