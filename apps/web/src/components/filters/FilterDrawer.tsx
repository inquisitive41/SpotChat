import axios from 'axios';
import { useQuery } from '@tanstack/react-query';
import { Check, Languages, SlidersHorizontal, Target, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useNativeBack } from '../../hooks/useNativeBack.js';
import { useFiltersStore } from '../../store/filters.store.js';

interface CatalogItem {
  id: number;
  name: string;
}

interface CatalogFilterProps {
  title: string;
  icon: LucideIcon;
  catalog: 'languages' | 'goals';
  selectedId: number | null;
  onSelect: (id: number | null) => void;
}

function CatalogFilter({ title, icon: Icon, catalog, selectedId, onSelect }: CatalogFilterProps) {
  const { data: items = [], isError } = useQuery({
    queryKey: ['catalog', catalog],
    queryFn: async () => (await axios.get<{ data: CatalogItem[] }>(`/profiles/${catalog}`)).data.data,
    staleTime: Infinity,
  });

  return (
    <div className="space-y-2.5">
      <h3 className="text-xs font-bold text-tg-hint px-1 flex items-center space-x-1">
        <Icon size={14} />
        <span>{title}</span>
      </h3>
      {isError && <p className="text-xs text-tg-destructive px-1">Не удалось загрузить список.</p>}
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => {
          const isSelected = selectedId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(isSelected ? null : item.id)}
              className={`px-3 py-1.5 rounded-full border text-xs font-semibold active:scale-95 transition-all ${
                isSelected
                  ? 'bg-tg-button border-tg-button text-tg-button-text shadow-sm'
                  : 'bg-tg-secondary-bg border-transparent text-tg-text'
              }`}
            >
              {item.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface FilterDrawerProps {
  onClose: () => void;
  showRadius?: boolean;
}

export default function FilterDrawer({ onClose, showRadius = false }: FilterDrawerProps) {
  const { radius, languageId, goalId, onlineOnly, setFilters, resetFilters } = useFiltersStore();
  useNativeBack(onClose);

  return (
    <div className="fixed inset-0 bg-black/55 backdrop-blur-sm z-40 flex justify-end">
      {/* Backdrop click close */}
      <div className="absolute inset-0 z-0" onClick={onClose} />

      <div className="relative z-10 w-full max-w-sm bg-tg-bg h-full flex flex-col justify-between px-6 safe-page shadow-2xl overflow-y-auto">
        <div className="space-y-6">
          <div className="flex justify-between items-center pb-2 border-b border-tg-secondary-bg">
            <h2 className="font-bold text-lg flex items-center space-x-2">
              <SlidersHorizontal size={18} />
              <span>Фильтры</span>
            </h2>
            <button
              type="button"
              aria-label="Закрыть"
              onClick={onClose}
              className="p-1.5 rounded-full bg-tg-secondary-bg text-tg-hint active:scale-90"
            >
              <X size={18} />
            </button>
          </div>

          {showRadius && (
            <label className="block space-y-2">
              <span className="flex justify-between text-xs font-semibold text-tg-hint px-1">
                <span>Радиус поиска</span>
                <span className="text-tg-accent font-bold">{radius} км</span>
              </span>
              <input
                type="range"
                min="1"
                max="100"
                value={radius}
                onChange={(e) => setFilters({ radius: parseInt(e.target.value) })}
                className="w-full h-1.5 bg-tg-secondary-bg rounded-lg appearance-none cursor-pointer accent-tg-button"
              />
            </label>
          )}

          <button
            type="button"
            aria-pressed={onlineOnly}
            onClick={() => setFilters({ onlineOnly: !onlineOnly })}
            className="w-full p-4 bg-tg-secondary-bg border border-transparent rounded-2xl flex justify-between items-center active:scale-[0.99] transition-transform"
          >
            <div className="text-left">
              <h4 className="font-semibold text-xs text-tg-text">Только в сети</h4>
              <p className="text-[10px] text-tg-hint mt-0.5">Показывать активных участников</p>
            </div>
            <div
              className={`w-6 h-6 rounded-full border flex items-center justify-center transition-all ${
                onlineOnly ? 'bg-tg-button border-tg-button text-tg-button-text' : 'border-tg-hint'
              }`}
            >
              {onlineOnly && <Check size={14} />}
            </div>
          </button>

          <CatalogFilter
            title="По языку"
            icon={Languages}
            catalog="languages"
            selectedId={languageId}
            onSelect={(id) => setFilters({ languageId: id })}
          />
          <CatalogFilter
            title="По целям"
            icon={Target}
            catalog="goals"
            selectedId={goalId}
            onSelect={(id) => setFilters({ goalId: id })}
          />
        </div>

        <div className="flex space-x-3 pt-6 border-t border-tg-secondary-bg mt-8">
          <button type="button" onClick={resetFilters} className="btn-secondary py-2.5 text-xs">
            Сбросить
          </button>
          <button type="button" onClick={onClose} className="btn-primary py-2.5 text-xs">
            Применить
          </button>
        </div>
      </div>
    </div>
  );
}
