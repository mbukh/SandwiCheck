import { createContext, type Dispatch, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { DIETARY_PREFERENCE, PORTION, type Portion, PRODUCT, TYPE } from '@sandwicheck/shared';
import { EMPTY_SANDWICH } from '@/constants/sandwich-constants';
import useSandwich from '@/hooks/use-sandwich';
import { SANDWICH_ACTION, type SandwichAction } from '@/reducers/sandwich-reducer';
import { createSandwich, deleteSandwichFromCache, updateSandwichInCache } from '@/services/api-sandwiches';
import type { ApiResult } from '@/types/api';
import type { BuilderSandwich, Ingredient, Sandwich, SandwichLayer } from '@/types/domain';
import {
  areLayersEqual,
  getPickerOptions,
  isPinnedLayer,
  moveLayer,
  replaceIngredient,
  suggestNextLayer,
} from '@/utils/builder-utils';
import { logResponse } from '@/utils/log';
import { buildDefaultSandwichName } from '@/utils/sandwich-utils';
import { useAuthGlobalContext } from './AuthGlobalContext.tsx';
import { useIngredientsGlobalContext } from './IngredientsGlobalContext.tsx';

const MAX_UNDO_STEPS = 20;

/** Unsaved changes of the open layer editor. The sandwich itself changes only on confirm. */
interface LayerDraft {
  layers: SandwichLayer[];
  activeId: string | undefined;
  isNew: boolean;
  /** Last ingredient picked per category, so going back to a category restores the pick. */
  picks: Record<string, Ingredient>;
  /** Layer tapped while this one had unsaved changes. It opens once the user keeps or discards them. */
  nextId?: string;
}

const createDraft = (layers: SandwichLayer[], activeLayer: SandwichLayer, isNew = false): LayerDraft => ({
  layers,
  activeId: activeLayer.layerInstanceId,
  isNew,
  picks: { [activeLayer.type]: activeLayer },
});

interface SandwichContextValue {
  /** The confirmed sandwich: what gets cached and saved. */
  sandwich: BuilderSandwich;
  sandwichDispatch: Dispatch<SandwichAction>;
  isSavingSandwich: boolean;
  saveSandwich: (sandwichToSave: BuilderSandwich) => Promise<ApiResult<Sandwich>>;
  defaultName: string;
  ingredients: Record<string, Ingredient[]>;
  areIngredientsReady: boolean;
  isCurrentUserReady: boolean;
  isSandwichReady: boolean;
  hasToBeKosher: boolean;
  /** Layers as shown on screen, including the open edit. Index 0 is the bread. */
  layers: SandwichLayer[];
  activeIndex: number | null;
  isNewLayer: boolean;
  /** Another layer was tapped, but the open one has changes to keep or discard first. */
  isAskingToKeep: boolean;
  stayOnLayer: () => void;
  openLayer: (layerId: string | undefined) => void;
  addLayer: () => void;
  pickType: (type: string) => void;
  pickIngredient: (ingredient: Ingredient) => void;
  pickPortion: (portion: Portion) => void;
  moveActiveLayer: (offset: number) => void;
  removeActiveLayer: () => void;
  confirmEdit: () => void;
  cancelEdit: () => void;
  reorderLayer: (from: number, to: number) => void;
  canUndo: boolean;
  undo: () => void;
  clearSandwich: () => void;
  randomizeSandwich: () => void;
}

const SandwichContext = createContext<SandwichContextValue | null>(null);

const SandwichContextProvider = ({ children }: { children: ReactNode }): ReactNode => {
  const [draft, setDraft] = useState<LayerDraft | null>(null);
  const [history, setHistory] = useState<BuilderSandwich[]>([]);
  const { ingredients, areIngredientsReady, forceFetchIngredients } = useIngredientsGlobalContext();
  const { currentUser, setCurrentUser, isCurrentUserReady } = useAuthGlobalContext();
  const { sandwich, sandwichDispatch, isSavingSandwich, setIsSavingSandwich } = useSandwich();

  const layers = draft?.layers ?? sandwich.ingredients;
  const draftIndex = draft ? layers.findIndex((layer) => layer.layerInstanceId === draft.activeId) : -1;
  const activeIndex = draftIndex === -1 ? null : draftIndex;

  const defaultName = buildDefaultSandwichName(currentUser.firstName);
  const isSandwichReady = sandwich.ingredients.length > 1;
  const hasToBeKosher = Boolean(currentUser.dietaryPreferences?.includes(DIETARY_PREFERENCE.kosher));

  useEffect(() => {
    forceFetchIngredients();
  }, [forceFetchIngredients]);

  // Initialize with random bread when sandwich is empty and ingredients are ready
  useEffect(() => {
    const breadOptions = ingredients[TYPE.bread];
    if (!areIngredientsReady || !breadOptions || breadOptions.length === 0) {
      return;
    }

    const isEmptySandwich =
      sandwich.ingredients.length === 0 && (!sandwich.name || sandwich.name.trim() === '') && !sandwich.comment;

    if (isEmptySandwich) {
      // Add random bread only if sandwich is truly empty
      const randomBread = breadOptions[Math.floor(Math.random() * breadOptions.length)];
      if (randomBread) {
        sandwichDispatch({
          type: SANDWICH_ACTION.UPDATE_INGREDIENTS,
          payload: [{ ...randomBread, portion: PORTION.full }],
        });
      }
      deleteSandwichFromCache();
      return;
    }

    // Update cache for non-empty sandwiches
    const hasBread = sandwich.ingredients.some((ingredient) => ingredient.type === TYPE.bread);
    if (hasBread || sandwich.ingredients.length > 0 || sandwich.name || sandwich.comment) {
      updateSandwichInCache(sandwich);
    }
  }, [sandwich, areIngredientsReady, ingredients, sandwichDispatch]);

  const rememberForUndo = (): void => {
    setHistory((previous) => [...previous, sandwich].slice(-MAX_UNDO_STEPS));
  };

  const commitLayers = (nextLayers: SandwichLayer[]): void => {
    if (!areLayersEqual(nextLayers, sandwich.ingredients)) {
      rememberForUndo();
      sandwichDispatch({ type: SANDWICH_ACTION.UPDATE_INGREDIENTS, payload: nextLayers });
    }
  };

  const hasDraftChanges = draft !== null && !areLayersEqual(draft.layers, sandwich.ingredients);

  /** Closes the editor, then opens the layer that was tapped meanwhile, if any. */
  const closeEdit = (nextLayers: SandwichLayer[]): void => {
    const nextLayer = draft?.nextId && nextLayers.find((layer) => layer.layerInstanceId === draft.nextId);
    commitLayers(nextLayers);
    setDraft(nextLayer ? createDraft(nextLayers, nextLayer) : null);
  };

  const confirmEdit = (): void => closeEdit(layers);

  const cancelEdit = (): void => closeEdit(sandwich.ingredients);

  const stayOnLayer = (): void => {
    setDraft((previous) => previous && { ...previous, nextId: undefined });
  };

  const openLayer = (layerId: string | undefined): void => {
    const layer = layers.find((item) => item.layerInstanceId === layerId);
    if (!layer || layerId === draft?.activeId) {
      return;
    }
    setDraft(hasDraftChanges ? { ...draft, nextId: layerId } : createDraft(layers, layer));
  };

  const addLayer = (): void => {
    const newLayer = draft ? null : suggestNextLayer({ catalog: ingredients, layers, hasToBeKosher });
    if (newLayer) {
      setDraft(createDraft([...layers, newLayer], newLayer, true));
    }
  };

  const changeActiveLayer = (change: (layer: SandwichLayer) => SandwichLayer, picks?: LayerDraft['picks']): void => {
    setDraft(
      (previous) =>
        previous && {
          ...previous,
          layers: previous.layers.map((layer) => (layer.layerInstanceId === previous.activeId ? change(layer) : layer)),
          picks: { ...previous.picks, ...picks },
          nextId: undefined,
        },
    );
  };

  const pickIngredient = (ingredient: Ingredient): void => {
    changeActiveLayer((layer) => replaceIngredient(layer, ingredient), { [ingredient.type]: ingredient });
  };

  const pickType = (type: string): void => {
    const otherLayers = layers.filter((_, index) => index !== activeIndex);
    const { options } = getPickerOptions({ catalog: ingredients, type, otherLayers, hasToBeKosher });
    const ingredient = draft?.picks[type] ?? options[0];
    if (ingredient) {
      pickIngredient(ingredient);
    }
  };

  const pickPortion = (portion: Portion): void => {
    changeActiveLayer((layer) => ({ ...layer, portion }));
  };

  const moveActiveLayer = (offset: number): void => {
    if (draft && activeIndex !== null) {
      setDraft({ ...draft, layers: moveLayer(layers, activeIndex, activeIndex + offset), nextId: undefined });
    }
  };

  const removeActiveLayer = (): void => {
    if (draft && activeIndex !== null && !isPinnedLayer(layers[activeIndex])) {
      if (!draft.isNew) {
        commitLayers(layers.filter((_, index) => index !== activeIndex));
      }
      setDraft(null);
    }
  };

  const reorderLayer = (from: number, to: number): void => {
    if (!draft) {
      commitLayers(moveLayer(layers, from, to));
    }
  };

  const undo = (): void => {
    const previous = history.at(-1);
    if (!previous) {
      return;
    }
    setDraft(null);
    setHistory(history.slice(0, -1));
    sandwichDispatch({
      type: SANDWICH_ACTION.UPDATE_SANDWICH,
      payload: {
        ...previous,
        name: sandwich.name || previous.name,
        comment: sandwich.comment || previous.comment,
      },
    });
  };

  const clearSandwich = (): void => {
    setDraft(null);
    rememberForUndo();

    // Add random bread when clearing
    const breadOptions = ingredients[TYPE.bread] || [];
    let initialBread: SandwichLayer | null = null;
    if (breadOptions.length > 0) {
      const randomBread = breadOptions[Math.floor(Math.random() * breadOptions.length)];
      if (randomBread) {
        initialBread = { ...randomBread, portion: PORTION.full };
      }
    }

    sandwichDispatch({
      type: SANDWICH_ACTION.UPDATE_SANDWICH,
      payload: initialBread
        ? { ...EMPTY_SANDWICH, ingredients: [initialBread], forceNewIds: true }
        : { ...EMPTY_SANDWICH, forceNewIds: true },
    });

    deleteSandwichFromCache();
  };

  const randomizeSandwich = (): void => {
    if (!areIngredientsReady || Object.keys(ingredients).length === 0) {
      return;
    }

    setDraft(null);
    rememberForUndo();

    const randomIngredients: SandwichLayer[] = [];
    let hasMeat = false;
    let hasDairy = false;

    // Helper function to get a random item from an array
    const getRandomItem = (array: Ingredient[]): Ingredient | null => {
      if (!array || array.length === 0) return null;
      return array[Math.floor(Math.random() * array.length)] ?? null;
    };

    // Helper function to get a random portion
    const getRandomPortion = (): (typeof PORTION)[keyof typeof PORTION] => {
      const portions = Object.values(PORTION);
      return portions[Math.floor(Math.random() * portions.length)] ?? PORTION.full;
    };

    // Helper function to check if ingredient conflicts with kosher rules
    const isKosherCompatible = (ingredient: Ingredient): boolean => {
      if (!hasToBeKosher || !ingredient.dietaryPreferences) return true;

      const isMeat = ingredient.dietaryPreferences.includes(PRODUCT.meat);
      const isDairy = ingredient.dietaryPreferences.includes(PRODUCT.dairy);

      if ((hasMeat && isDairy) || (hasDairy && isMeat)) {
        return false;
      }

      return true;
    };

    /*
     * Always include bread (required)
     * Note: Ingredients are already filtered by dietary preferences in IngredientsGlobalContext
     * So all available ingredients already match user's dietary preferences (kosher, halal, vegetarian, vegan, etc.)
     */
    const breadOptions = ingredients[TYPE.bread] || [];
    if (breadOptions.length > 0) {
      const randomBread = getRandomItem(breadOptions);
      if (randomBread) {
        randomIngredients.push({ ...randomBread, portion: getRandomPortion() });
      }
    }

    // Randomly select from other types
    const otherTypes = [TYPE.protein, TYPE.cheese, TYPE.toppings, TYPE.condiments];

    for (const type of otherTypes) {
      const typeIngredients = ingredients[type] || [];
      if (typeIngredients.length === 0) continue;

      /*
       * Filter compatible ingredients for kosher rules (meat/dairy mixing)
       * Note: Ingredients are already filtered by dietary preferences, but we still need to check
       * kosher meat/dairy mixing rules since individual kosher ingredients can still conflict when combined
       */
      const compatibleIngredients = hasToBeKosher ? typeIngredients.filter(isKosherCompatible) : typeIngredients;

      // If no compatible ingredients, skip this type
      if (compatibleIngredients.length === 0) continue;

      // Randomly decide whether to include this type (70% chance for non-required types)
      if (Math.random() < 0.7 || type === TYPE.protein) {
        const randomIngredient = getRandomItem(compatibleIngredients);
        if (randomIngredient) {
          randomIngredients.push({ ...randomIngredient, portion: getRandomPortion() });

          // Update kosher tracking for meat/dairy mixing rules
          if (randomIngredient.dietaryPreferences) {
            if (randomIngredient.dietaryPreferences.includes(PRODUCT.meat)) hasMeat = true;
            if (randomIngredient.dietaryPreferences.includes(PRODUCT.dairy)) hasDairy = true;
          }
        }
      }
    }

    // A diet may leave whole categories empty, and the others are left to chance: never offer bare bread.
    if (randomIngredients.length === 1) {
      const filling = getRandomItem(otherTypes.flatMap((type) => ingredients[type] ?? []));
      if (filling) {
        randomIngredients.push({ ...filling, portion: getRandomPortion() });
      }
    }

    // Clear and set the random sandwich
    sandwichDispatch({
      type: SANDWICH_ACTION.UPDATE_SANDWICH,
      payload: { ...EMPTY_SANDWICH, ingredients: randomIngredients, forceNewIds: true },
    });
  };

  const saveSandwich = useCallback(
    async (sandwichToSave: BuilderSandwich): Promise<ApiResult<Sandwich>> => {
      setIsSavingSandwich(true);

      try {
        const res = await createSandwich(sandwichToSave);
        logResponse('👽 🥪 Create sandwich', res);

        if (res.success) {
          setCurrentUser((previousUser) => {
            const created = res.data;
            if (!previousUser?.id || !created) {
              return previousUser;
            }

            const existingSandwiches = previousUser.sandwiches || [];
            const alreadyIncluded = existingSandwiches.some(
              (item) => typeof item !== 'string' && item.id === created.id,
            );

            return {
              ...previousUser,
              sandwiches: alreadyIncluded ? existingSandwiches : [...existingSandwiches, created],
            };
          });

          deleteSandwichFromCache();
        }

        return res;
      } finally {
        setIsSavingSandwich(false);
      }
    },
    [setCurrentUser, setIsSavingSandwich],
  );

  return (
    <SandwichContext.Provider
      value={{
        sandwich,
        sandwichDispatch,
        isSavingSandwich,
        saveSandwich,
        defaultName,
        ingredients,
        areIngredientsReady,
        isCurrentUserReady,
        isSandwichReady,
        hasToBeKosher,
        layers,
        activeIndex,
        isNewLayer: draft?.isNew ?? false,
        isAskingToKeep: draft?.nextId !== undefined,
        stayOnLayer,
        openLayer,
        addLayer,
        pickType,
        pickIngredient,
        pickPortion,
        moveActiveLayer,
        removeActiveLayer,
        confirmEdit,
        cancelEdit,
        reorderLayer,
        canUndo: history.length > 0,
        undo,
        clearSandwich,
        randomizeSandwich,
      }}
    >
      {children}
    </SandwichContext.Provider>
  );
};

export const useSandwichContext = (): SandwichContextValue => {
  const context = useContext(SandwichContext);
  if (!context) {
    throw new Error('useSandwichContext must be used within a SandwichContextProvider');
  }
  return context;
};

export default SandwichContextProvider;
