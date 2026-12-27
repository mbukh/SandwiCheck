import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { filterIngredientsByDietaryPreferences, ingredientsQuery } from '@/services/api-ingredients';
import type { Ingredient } from '@/types/domain';
import { type Diet, getDiets, readGuestDiets, saveGuestDiets } from '@/utils/diet-utils';
import { groupIngredientsByTypes } from '@/utils/ingredients-utils';
import { useAuthGlobalContext } from './AuthGlobalContext.tsx';

interface IngredientsGlobalContextValue {
  ingredients: Record<string, Ingredient[]>;
  ingredientsRawList: Ingredient[];
  /** Diets of the current user or guest, which `ingredients` already follow. */
  diets: Diet[];
  changeGuestDiets: (diets: Diet[]) => void;
  areIngredientsReady: boolean;
}

const IngredientsGlobalContext = createContext<IngredientsGlobalContextValue | null>(null);

const NO_INGREDIENTS: Ingredient[] = [];

const IngredientsGlobalContextProvider = ({ children }: { children: ReactNode }): ReactNode => {
  const [guestDiets, setGuestDiets] = useState(readGuestDiets);
  const { currentUser } = useAuthGlobalContext();
  const { data, isError, refetch } = useQuery(ingredientsQuery);
  const ingredientsRawList = data ?? NO_INGREDIENTS;
  const areIngredientsReady = data !== undefined;
  // The app shows a retry banner instead of an eternal loader.
  const ingredientsLoadFailed = isError && !areIngredientsReady;

  const changeGuestDiets = useCallback((diets: Diet[]) => {
    saveGuestDiets(diets);
    setGuestDiets(diets);
  }, []);

  /*
   * The builder picker (grouped list) follows the viewer's current diet so they only build conforming
   * sandwiches; the raw list stays full for display/hydration.
   */
  const { id: currentUserId, dietaryPreferences } = currentUser;
  const diets = useMemo(
    () => (currentUserId ? getDiets(dietaryPreferences) : guestDiets),
    [currentUserId, dietaryPreferences, guestDiets],
  );
  const ingredients = useMemo(
    () => groupIngredientsByTypes(filterIngredientsByDietaryPreferences(ingredientsRawList, diets)),
    [ingredientsRawList, diets],
  );

  return (
    <IngredientsGlobalContext.Provider
      value={{
        ingredients,
        ingredientsRawList,
        diets,
        changeGuestDiets,
        areIngredientsReady,
      }}
    >
      {ingredientsLoadFailed && (
        <div className="fixed inset-x-0 top-0 z-[100] flex flex-wrap items-center justify-center gap-3 bg-magenta px-4 py-2 text-center text-sm text-white">
          <span>We couldn&apos;t load the ingredients.</span>
          <button
            type="button"
            onClick={() => void refetch()}
            className="rounded bg-white/20 px-3 py-1 font-bold uppercase transition-colors hover:bg-white/30"
          >
            Retry
          </button>
        </div>
      )}
      {children}
    </IngredientsGlobalContext.Provider>
  );
};

export const useIngredientsGlobalContext = (): IngredientsGlobalContextValue => {
  const context = useContext(IngredientsGlobalContext);
  if (!context) {
    throw new Error('useIngredientsGlobalContext must be used within an IngredientsGlobalContextProvider');
  }
  return context;
};

export default IngredientsGlobalContextProvider;
