import { create } from 'zustand';

interface Filters {
  /** Kilometres. Only the nearby search uses it: the map shows whatever is in view. */
  radius: number;
  languageId: number | null;
  goalId: number | null;
  onlineOnly: boolean;
}

interface FiltersState extends Filters {
  setFilters: (changes: Partial<Filters>) => void;
  resetFilters: () => void;
}

const DEFAULTS: Filters = { radius: 10, languageId: null, goalId: null, onlineOnly: false };

// Shared by the map and the search, so both show the same people
export const useFiltersStore = create<FiltersState>((set) => ({
  ...DEFAULTS,
  setFilters: (changes) => set(changes),
  resetFilters: () => set(DEFAULTS),
}));

/** Who to show, in the form both discovery endpoints accept. */
export function toQueryParams({ languageId, goalId, onlineOnly }: Filters) {
  return { languageId: languageId ?? undefined, goalId: goalId ?? undefined, onlineOnly };
}

export const hasPeopleFilters = ({ languageId, goalId, onlineOnly }: Filters) =>
  languageId !== null || goalId !== null || onlineOnly;
