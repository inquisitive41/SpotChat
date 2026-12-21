import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useAuthStore } from '../../store/auth.store.js';
import {
  User,
  Languages,
  Target,
  Sparkles,
  MapPin,
  Eye,
  ArrowRight,
  ArrowLeft,
  CheckCircle,
} from 'lucide-react';

interface CatalogItem {
  id: number;
  name: string;
  code?: string;
  category?: string;
}

export default function Onboarding() {
  const navigate = useNavigate();
  const { user, updateUser } = useAuthStore();
  const [currentStep, setCurrentStep] = useState(1);
  const totalSteps = 6;

  // Onboarding Form States
  const [displayName, setDisplayName] = useState(user?.displayName || user?.firstName || '');
  const [bio, setBio] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [locationVisibility, setLocationVisibility] = useState<'HIDDEN' | 'APPROXIMATE' | 'EXACT'>('HIDDEN');

  // Selected arrays
  const [selectedLanguageIds, setSelectedLanguageIds] = useState<number[]>([]);
  const [selectedGoalIds, setSelectedGoalIds] = useState<number[]>([]);
  const [selectedInterestIds, setSelectedInterestIds] = useState<number[]>([]);

  // Catalog cache states
  const [languages, setLanguages] = useState<CatalogItem[]>([]);
  const [goals, setGoals] = useState<CatalogItem[]>([]);
  const [interests, setInterests] = useState<CatalogItem[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Fetch catalogs on mount
  useEffect(() => {
    async function fetchCatalogs() {
      try {
        const [langRes, goalRes, intRes] = await Promise.all([
          axios.get('/profiles/languages'),
          axios.get('/profiles/goals'),
          axios.get('/profiles/interests'),
        ]);
        setLanguages(langRes.data.data);
        setGoals(goalRes.data.data);
        setInterests(intRes.data.data);
      } catch (err) {
        console.error('Failed to load catalogs:', err);
      }
    }
    fetchCatalogs();
  }, []);

  const handleNext = () => {
    if (currentStep < totalSteps) {
      setCurrentStep(currentStep + 1);
    }
  };

  const handleBack = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleToggle = (id: number, list: number[], setter: React.Dispatch<React.SetStateAction<number[]>>) => {
    if (list.includes(id)) {
      setter(list.filter((x) => x !== id));
    } else {
      setter([...list, id]);
    }
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    try {
      const response = await axios.patch('/profiles/me', {
        displayName,
        bio,
        country: country || undefined,
        city: city || undefined,
        locationVisibility,
        languageIds: selectedLanguageIds,
        interestIds: selectedInterestIds,
        goalIds: selectedGoalIds,
      });

      // Update local state with the completed profile user info
      if (user) {
        updateUser({
          ...user,
          displayName,
          profile: response.data.data,
        });
      }

      // Finish Onboarding and redirect
      navigate('/map');
    } catch (err) {
      console.error('Failed to complete onboarding:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between px-6 safe-page bg-tg-bg text-tg-text">
      {/* Header & Progress Bar */}
      <div>
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center space-x-2">
            <img src="/logo.png" alt="Logo" className="w-6 h-6 object-contain" />
            <span className="text-sm font-bold text-tg-text">SPOT CHAT</span>
          </div>
          <span className="text-sm font-bold text-tg-accent">
            Шаг {currentStep} из {totalSteps}
          </span>
        </div>
        <div className="w-full bg-tg-secondary-bg h-1.5 rounded-full overflow-hidden mb-8">
          <div
            className="bg-tg-button h-full transition-all duration-300 ease-out"
            style={{ width: `${(currentStep / totalSteps) * 100}%` }}
          />
        </div>
      </div>

      {/* Main Form Body */}
      <div className="flex-1 flex flex-col justify-center max-w-md mx-auto w-full">
        {/* STEP 1: Name and Bio */}
        {currentStep === 1 && (
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-2">
              <div className="p-3 rounded-2xl bg-tg-secondary-bg text-tg-accent">
                <User size={28} />
              </div>
              <div>
                <h1 className="text-2xl font-bold">Как вас зовут?</h1>
                <p className="text-sm text-tg-hint">Заполните базовую информацию о себе</p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-semibold text-tg-hint px-1">Отображаемое имя</label>
              <input
                type="text"
                className="input-field"
                placeholder="Ваше имя"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-semibold text-tg-hint px-1">О себе (Bio)</label>
              <textarea
                className="input-field h-32 resize-none"
                placeholder="Расскажите коротко о себе, кто вы, чем занимаетесь и кого ищете..."
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            </div>
          </div>
        )}

        {/* STEP 2: Languages Selection */}
        {currentStep === 2 && (
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-2">
              <div className="p-3 rounded-2xl bg-tg-secondary-bg text-tg-accent">
                <Languages size={28} />
              </div>
              <div>
                <h1 className="text-2xl font-bold">На каких языках вы говорите?</h1>
                <p className="text-sm text-tg-hint">Выберите один или несколько языков</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 max-h-96 overflow-y-auto pr-1">
              {languages.map((lang) => {
                const isSelected = selectedLanguageIds.includes(lang.id);
                return (
                  <button
                    key={lang.id}
                    onClick={() => handleToggle(lang.id, selectedLanguageIds, setSelectedLanguageIds)}
                    className={`px-4 py-2.5 rounded-full border text-sm font-medium active:scale-95 transition-all ${
                      isSelected
                        ? 'bg-tg-button border-tg-button text-tg-button-text shadow-sm shadow-tg-button/25'
                        : 'bg-tg-secondary-bg border-transparent text-tg-text hover:border-tg-hint/30'
                    }`}
                  >
                    {lang.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 3: Communication Goals */}
        {currentStep === 3 && (
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-2">
              <div className="p-3 rounded-2xl bg-tg-secondary-bg text-tg-accent">
                <Target size={28} />
              </div>
              <div>
                <h1 className="text-2xl font-bold">Каковы цели вашего общения?</h1>
                <p className="text-sm text-tg-hint">Поможет находить людей с похожими целями</p>
              </div>
            </div>

            <div className="space-y-3">
              {goals.map((goal) => {
                const isSelected = selectedGoalIds.includes(goal.id);
                return (
                  <button
                    key={goal.id}
                    onClick={() => handleToggle(goal.id, selectedGoalIds, setSelectedGoalIds)}
                    className={`w-full text-left p-4 rounded-xl border flex items-center justify-between active:scale-[0.99] transition-all ${
                      isSelected
                        ? 'bg-tg-button/10 border-tg-button text-tg-text'
                        : 'bg-tg-secondary-bg border-transparent text-tg-text'
                    }`}
                  >
                    <span className="font-semibold text-sm">{goal.name}</span>
                    <div
                      className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                        isSelected ? 'bg-tg-button border-tg-button' : 'border-tg-hint/40'
                      }`}
                    >
                      {isSelected && <div className="w-2 h-2 rounded-full bg-tg-button-text" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 4: Interests */}
        {currentStep === 4 && (
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-2">
              <div className="p-3 rounded-2xl bg-tg-secondary-bg text-tg-accent">
                <Sparkles size={28} />
              </div>
              <div>
                <h1 className="text-2xl font-bold">Выберите ваши интересы</h1>
                <p className="text-sm text-tg-hint">Для нахождения тем для первого сообщения</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 max-h-96 overflow-y-auto pr-1">
              {interests.map((interest) => {
                const isSelected = selectedInterestIds.includes(interest.id);
                return (
                  <button
                    key={interest.id}
                    onClick={() => handleToggle(interest.id, selectedInterestIds, setSelectedInterestIds)}
                    className={`px-4 py-2.5 rounded-full border text-sm font-medium active:scale-95 transition-all ${
                      isSelected
                        ? 'bg-tg-button border-tg-button text-tg-button-text shadow-sm shadow-tg-button/25'
                        : 'bg-tg-secondary-bg border-transparent text-tg-text'
                    }`}
                  >
                    #{interest.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 5: Country & City */}
        {currentStep === 5 && (
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-2">
              <div className="p-3 rounded-2xl bg-tg-secondary-bg text-tg-accent">
                <MapPin size={28} />
              </div>
              <div>
                <h1 className="text-2xl font-bold">Где вы находитесь?</h1>
                <p className="text-sm text-tg-hint">Укажите ваше текущее местоположение</p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-semibold text-tg-hint px-1">Страна</label>
              <input
                type="text"
                className="input-field"
                placeholder="Пример: Россия, Турция, Испания"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-semibold text-tg-hint px-1">Город</label>
              <input
                type="text"
                className="input-field"
                placeholder="Пример: Москва, Стамбул, Барселона"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
          </div>
        )}

        {/* STEP 6: Geolocation Privacy Visibility */}
        {currentStep === 6 && (
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-2">
              <div className="p-3 rounded-2xl bg-tg-secondary-bg text-tg-accent">
                <Eye size={28} />
              </div>
              <div>
                <h1 className="text-2xl font-bold">Настройки приватности гео</h1>
                <p className="text-sm text-tg-hint">Кто сможет увидеть вас на интерактивной карте?</p>
              </div>
            </div>

            <div className="space-y-4">
              {/* Option 1: HIDDEN */}
              <button
                onClick={() => setLocationVisibility('HIDDEN')}
                className={`w-full text-left p-4 rounded-xl border flex flex-col space-y-1 active:scale-[0.99] transition-all ${
                  locationVisibility === 'HIDDEN'
                    ? 'bg-tg-button/10 border-tg-button'
                    : 'bg-tg-secondary-bg border-transparent'
                }`}
              >
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm">Скрыт на карте (Hidden)</span>
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                      locationVisibility === 'HIDDEN' ? 'bg-tg-button border-tg-button' : 'border-tg-hint/40'
                    }`}
                  >
                    {locationVisibility === 'HIDDEN' && <div className="w-2 h-2 rounded-full bg-tg-button-text" />}
                  </div>
                </div>
                <span className="text-xs text-tg-hint">
                  Вы не отображаетесь на общей карте. Другие пользователи смогут найти вас только в поиске по городу/стране.
                </span>
              </button>

              {/* Option 2: APPROXIMATE */}
              <button
                onClick={() => setLocationVisibility('APPROXIMATE')}
                className={`w-full text-left p-4 rounded-xl border flex flex-col space-y-1 active:scale-[0.99] transition-all ${
                  locationVisibility === 'APPROXIMATE'
                    ? 'bg-tg-button/10 border-tg-button'
                    : 'bg-tg-secondary-bg border-transparent'
                }`}
              >
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm">Приблизительно (Approximate)</span>
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                      locationVisibility === 'APPROXIMATE' ? 'bg-tg-button border-tg-button' : 'border-tg-hint/40'
                    }`}
                  >
                    {locationVisibility === 'APPROXIMATE' && <div className="w-2 h-2 rounded-full bg-tg-button-text" />}
                  </div>
                </div>
                <span className="text-xs text-tg-hint">
                  Ваши координаты на карте будут искусственно смещены / округлены бэкендом. Показывает только примерный район.
                </span>
              </button>

              {/* Option 3: EXACT */}
              <button
                onClick={() => setLocationVisibility('EXACT')}
                className={`w-full text-left p-4 rounded-xl border flex flex-col space-y-1 active:scale-[0.99] transition-all ${
                  locationVisibility === 'EXACT'
                    ? 'bg-tg-button/10 border-tg-button'
                    : 'bg-tg-secondary-bg border-transparent'
                }`}
              >
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm">Точное гео (Exact)</span>
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                      locationVisibility === 'EXACT' ? 'bg-tg-button border-tg-button' : 'border-tg-hint/40'
                    }`}
                  >
                    {locationVisibility === 'EXACT' && <div className="w-2 h-2 rounded-full bg-tg-button-text" />}
                  </div>
                </div>
                <span className="text-xs text-tg-hint">
                  Показывает вашу фактическую позицию на карте в рамках разрешенной логики приложения для точного поиска.
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Navigation Buttons footer */}
      <div className="flex space-x-4 max-w-md mx-auto w-full mt-8">
        {currentStep > 1 && (
          <button onClick={handleBack} className="btn-secondary flex items-center justify-center space-x-2">
            <ArrowLeft size={20} />
            <span>Назад</span>
          </button>
        )}

        {currentStep < totalSteps ? (
          <button
            onClick={handleNext}
            disabled={currentStep === 1 && !displayName.trim()}
            className="btn-primary flex items-center justify-center space-x-2"
          >
            <span>Далее</span>
            <ArrowRight size={20} />
          </button>
        ) : (
          <button
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="btn-primary flex items-center justify-center space-x-2"
          >
            {isSubmitting ? (
              <div className="w-5 h-5 rounded-full border-2 border-tg-button-text/30 border-t-tg-button-text animate-spin" />
            ) : (
              <>
                <CheckCircle size={20} />
                <span>Завершить</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
