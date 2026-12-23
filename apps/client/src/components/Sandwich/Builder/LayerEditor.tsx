import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { isBreadType, PORTION } from '@sandwicheck/shared';
import Icon from '@/components/Icon';
import { DEFAULT_PORTION } from '@/constants/ingredients-constants';
import { useIngredientsGlobalContext } from '@/context/IngredientsGlobalContext';
import { useSandwichContext } from '@/context/SandwichContext';
import useKeyboardInset from '@/hooks/use-keyboard-inset';
import type { SandwichLayer } from '@/types/domain';
import { FILLING_TYPES, getPickerOptions, type PickerOptions, searchIngredients } from '@/utils/builder-utils';
import { doesFitDiets, formatDiets } from '@/utils/diet-utils';
import { generateIngredientImageSrc } from '@/utils/ingredients-utils';

const PORTIONS = [PORTION.half, PORTION.full, PORTION.double];

interface ChoiceGroupProps {
  legend: string;
  values: readonly string[];
  picked: string;
  isDisabled?: (value: string) => boolean;
  onPick: (value: string) => void;
}

const ChoiceGroup = ({ legend, values, picked, isDisabled, onPick }: ChoiceGroupProps): React.JSX.Element => {
  const name = useId();
  return (
    <fieldset className="builder-choices">
      <legend className="sr-only">{legend}</legend>
      {values.map((value) => (
        <label key={value}>
          <input
            type="radio"
            className="sr-only"
            name={name}
            checked={value === picked}
            disabled={isDisabled?.(value)}
            onChange={() => onPick(value)}
          />
          {value}
        </label>
      ))}
    </fieldset>
  );
};

interface OpenLayer {
  layer: SandwichLayer;
  index: number;
}

interface ShownLayer extends OpenLayer {
  isOpen: boolean;
  /** Counts the openings, so each one starts with a fresh form. */
  visit: number;
}

const LayerEditorForm = ({ layer, index }: OpenLayer): React.JSX.Element => {
  const {
    layers,
    ingredients,
    hasToBeKosher,
    isNewLayer,
    isAskingToKeep,
    pickType,
    pickIngredient,
    pickPortion,
    moveActiveLayer,
    removeActiveLayer,
    confirmEdit,
    cancelEdit,
  } = useSandwichContext();
  const { ingredientsRawList, diets } = useIngredientsGlobalContext();
  const optionName = useId();
  const trayRef = useRef<HTMLDivElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  /** Text to search for, or null while the search is closed. */
  const [query, setQuery] = useState<string | null>(null);
  const isSearching = query !== null;
  useKeyboardInset(trayRef, isSearching);

  const isBread = isBreadType(layer.type);
  const otherLayers = layers.filter((item) => item.layerInstanceId !== layer.layerInstanceId);
  const getOptions = (type: string): PickerOptions =>
    getPickerOptions({ catalog: ingredients, type, otherLayers, hasToBeKosher, current: layer });
  const isKosherLimited = !isBread && FILLING_TYPES.some((type) => getOptions(type).hiddenByKosherCount > 0);

  // Without a query the category stays on screen, so opening the search does not move anything.
  const searchedTypes = isBread ? [layer.type] : FILLING_TYPES;
  const options = query?.trim()
    ? searchIngredients(
        searchedTypes.flatMap((type) => getOptions(type).options),
        query,
      )
    : getOptions(layer.type).options;

  const getNote = (): string | null => {
    if (isKosherLimited) {
      return 'Meat and dairy don’t mix: some options are hidden.';
    }
    if (!doesFitDiets(layer, diets)) {
      return `${layer.name} doesn’t fit your diet.`;
    }
    return diets.length > 0 ? `Only options for your diet: ${formatDiets(diets)}.` : null;
  };
  const note = getNote();

  const getSearchResult = (text: string): string => {
    if (options.length > 0) {
      return `${options.length} found`;
    }
    const [outsideDiet] = searchIngredients(
      ingredientsRawList.filter((item) => isBreadType(item.type) === isBread && !doesFitDiets(item, diets)),
      text,
    );
    return outsideDiet ? `${outsideDiet.name} doesn’t fit your diet` : `Nothing found for “${text.trim()}”`;
  };

  const search = (text: string): void => {
    setQuery(text);
    trayRef.current?.scrollTo?.({ left: 0, top: 0 });
  };

  /** Enter picks the first match and leaves the field, which also puts the keyboard of a phone away. */
  const handleSearchKeyDown = (event: ReactKeyboardEvent): void => {
    const [firstMatch] = options;
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && query?.trim() && firstMatch) {
      pickIngredient(firstMatch);
      trayRef.current?.querySelector('input')?.focus({ preventScroll: true });
    }
  };

  // Escape closes the search first; the next one belongs to the builder, which drops the edit.
  useEffect(() => {
    if (!isSearching || isAskingToKeep) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (!event.isComposing) {
          setQuery(null);
          searchButtonRef.current?.focus({ preventScroll: true });
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isSearching, isAskingToKeep]);

  // Keep the picked option in view, also when it was picked in the carousel.
  useEffect(() => {
    const tray = trayRef.current;
    const picked = tray?.querySelector('input:checked')?.parentElement;
    if (tray && picked) {
      tray.scrollTo?.({
        left: picked.offsetLeft - (tray.clientWidth - picked.offsetWidth) / 2,
        top: picked.offsetTop - (tray.clientHeight - picked.offsetHeight) / 2,
      });
    }
  }, [layer.id, isSearching]);

  let doneLabel = isNewLayer ? 'Add' : 'Done';
  if (isAskingToKeep) {
    doneLabel = 'Keep';
  }

  return (
    <>
      <header className="flex items-center gap-2">
        <h2 className="flex-1 truncate text-base uppercase" aria-live="polite">
          {isAskingToKeep ? 'Keep your changes?' : layer.name}
        </h2>
        <p className="flex-none text-xs">{isBread ? 'Bread' : `Layer ${index + 1} of ${layers.length}`}</p>
        <button
          ref={searchButtonRef}
          type="button"
          className="btn-wrapper builder-search-toggle"
          aria-label={isSearching ? 'Close search' : 'Search ingredients'}
          onClick={() => setQuery(isSearching ? null : '')}
        >
          <Icon name={isSearching ? 'close' : 'search'} />
        </button>
      </header>

      {isSearching && (
        <input
          type="search"
          className="field builder-search"
          aria-label="Search ingredients"
          placeholder={isBread ? 'Search breads' : 'Search all ingredients'}
          autoComplete="off"
          autoCorrect="off"
          spellCheck="false"
          enterKeyHint="done"
          autoFocus
          value={query}
          onChange={(event) => search(event.target.value)}
          onKeyDown={handleSearchKeyDown}
        />
      )}
      {!isBread && !isSearching && (
        <ChoiceGroup
          legend="Category"
          values={FILLING_TYPES}
          picked={layer.type}
          isDisabled={(type) => getOptions(type).options.length === 0}
          onPick={pickType}
        />
      )}

      <div className="builder-tray" ref={trayRef} role="radiogroup" aria-label="Ingredient">
        {options.map((option) => (
          <label key={option.id} className="builder-option" data-type={option.type}>
            <input
              type="radio"
              className="sr-only"
              name={optionName}
              checked={option.id === layer.id}
              onChange={() => pickIngredient(option)}
            />
            <img
              className="drag-none"
              src={generateIngredientImageSrc({
                ingredient: { ...option, portion: DEFAULT_PORTION },
                sandwich: { ingredients: layers },
              })}
              width={650}
              height={360}
              alt=""
              loading="lazy"
            />
            <span className="truncate">{option.name}</span>
          </label>
        ))}
        {isSearching && (
          <p role="status" className={options.length > 0 ? 'sr-only' : 'builder-no-match'}>
            {getSearchResult(query)}
          </p>
        )}
      </div>
      {note && <p className="builder-note truncate text-center text-xs">{note}</p>}

      {!isBread && (
        <div className="flex gap-2">
          <ChoiceGroup
            legend="Portion"
            values={PORTIONS}
            picked={layer.portion ?? DEFAULT_PORTION}
            onPick={(portion) => pickPortion(portion as (typeof PORTIONS)[number])}
          />
          <button
            type="button"
            className="builder-icon-button"
            aria-label="Move layer up"
            disabled={index === layers.length - 1}
            onClick={() => moveActiveLayer(1)}
          >
            <Icon name="up" />
          </button>
          <button
            type="button"
            className="builder-icon-button"
            aria-label="Move layer down"
            disabled={index <= 1}
            onClick={() => moveActiveLayer(-1)}
          >
            <Icon name="down" />
          </button>
          {!isNewLayer && (
            <button type="button" className="builder-icon-button" aria-label="Remove layer" onClick={removeActiveLayer}>
              <Icon name="trash" />
            </button>
          )}
        </div>
      )}

      <div className="builder-actions" data-asking={isAskingToKeep}>
        <button type="button" onClick={cancelEdit}>
          {isAskingToKeep ? 'Discard' : 'Cancel'}
        </button>
        <button type="button" className="button-primary" onClick={confirmEdit}>
          <Icon name="check" />
          {doneLabel}
        </button>
      </div>
    </>
  );
};

/** Controls of the open layer: a sheet at the bottom of a phone, a panel beside the sandwich elsewhere. */
const LayerEditor = (): React.JSX.Element | null => {
  const { layers, activeIndex } = useSandwichContext();
  // The last open layer stays rendered after closing, so the panel can slide out with its content.
  const [shown, setShown] = useState<ShownLayer | null>(null);
  const activeLayer = activeIndex === null ? undefined : layers[activeIndex];

  if (activeLayer && activeIndex !== null) {
    if (!shown?.isOpen || shown.layer !== activeLayer || shown.index !== activeIndex) {
      const visit = shown?.isOpen ? shown.visit : (shown?.visit ?? 0) + 1;
      setShown({ layer: activeLayer, index: activeIndex, isOpen: true, visit });
    }
  } else if (shown?.isOpen) {
    setShown({ ...shown, isOpen: false });
  }

  return (
    shown && (
      <section className="panel builder-editor" aria-label="Layer editor" inert={!activeLayer}>
        <LayerEditorForm
          key={`${shown.layer.layerInstanceId}-${shown.visit}`}
          layer={shown.layer}
          index={shown.index}
        />
      </section>
    )
  );
};

export default LayerEditor;
