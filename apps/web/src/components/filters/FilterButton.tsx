import { SlidersHorizontal } from 'lucide-react';
import { hasPeopleFilters, useFiltersStore } from '../../store/filters.store.js';

interface FilterButtonProps {
  onClick: () => void;
}

/** Opens the filters. The dot tells why some people may be missing. */
export default function FilterButton({ onClick }: FilterButtonProps) {
  const isActive = useFiltersStore(hasPeopleFilters);

  return (
    <button
      type="button"
      aria-label={isActive ? 'Фильтры (включены)' : 'Фильтры'}
      onClick={onClick}
      className="relative p-2 rounded-xl bg-tg-secondary-bg text-tg-text active:scale-95 transition-transform"
    >
      <SlidersHorizontal size={20} />
      {isActive && (
        <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-tg-button border-2 border-tg-bg" />
      )}
    </button>
  );
}
