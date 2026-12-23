import { useEffect, useId, useRef, useState } from 'react';
import { isBreadType, PORTION } from '@sandwicheck/shared';
import { DEFAULT_PORTION } from '@/constants/ingredients-constants';
import { useSandwichContext } from '@/context/SandwichContext';
import type { SandwichLayer } from '@/types/domain';
import { FILLING_TYPES, getPickerOptions, type PickerOptions } from '@/utils/builder-utils';
import { generateIngredientImageSrc } from '@/utils/ingredients-utils';
import BuilderIcon from './BuilderIcon';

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
  const optionName = useId();
  const trayRef = useRef<HTMLDivElement>(null);

  const isBread = isBreadType(layer.type);
  const otherLayers = layers.filter((item) => item.layerInstanceId !== layer.layerInstanceId);
  const getOptions = (type: string): PickerOptions =>
    getPickerOptions({ catalog: ingredients, type, otherLayers, hasToBeKosher, current: layer });
  const isKosherLimited = !isBread && FILLING_TYPES.some((type) => getOptions(type).hiddenByKosherCount > 0);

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
  }, [layer.id]);

  let doneLabel = isNewLayer ? 'Add' : 'Done';
  if (isAskingToKeep) {
    doneLabel = 'Keep';
  }

  return (
    <>
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="truncate text-base uppercase" aria-live="polite">
          {isAskingToKeep ? 'Keep your changes?' : layer.name}
        </h2>
        <p className="flex-none text-xs">{isBread ? 'Bread' : `Layer ${index + 1} of ${layers.length}`}</p>
      </header>

      {!isBread && (
        <ChoiceGroup
          legend="Category"
          values={FILLING_TYPES}
          picked={layer.type}
          isDisabled={(type) => getOptions(type).options.length === 0}
          onPick={pickType}
        />
      )}

      <div className="builder-tray" ref={trayRef} role="radiogroup" aria-label="Ingredient" data-type={layer.type}>
        {getOptions(layer.type).options.map((option) => (
          <label key={option.id} className="builder-option">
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
      </div>
      {isKosherLimited && (
        <p className="builder-note text-center text-xs">Meat and dairy don’t mix: some options are hidden.</p>
      )}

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
            <BuilderIcon name="up" />
          </button>
          <button
            type="button"
            className="builder-icon-button"
            aria-label="Move layer down"
            disabled={index <= 1}
            onClick={() => moveActiveLayer(-1)}
          >
            <BuilderIcon name="down" />
          </button>
          {!isNewLayer && (
            <button type="button" className="builder-icon-button" aria-label="Remove layer" onClick={removeActiveLayer}>
              <BuilderIcon name="trash" />
            </button>
          )}
        </div>
      )}

      <div className="builder-actions" data-asking={isAskingToKeep}>
        <button type="button" onClick={cancelEdit}>
          {isAskingToKeep ? 'Discard' : 'Cancel'}
        </button>
        <button type="button" className="button-primary" onClick={confirmEdit}>
          <BuilderIcon name="check" />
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
  const [shown, setShown] = useState<OpenLayer | null>(null);
  const activeLayer = activeIndex === null ? undefined : layers[activeIndex];

  if (activeLayer && activeIndex !== null && (shown?.layer !== activeLayer || shown.index !== activeIndex)) {
    setShown({ layer: activeLayer, index: activeIndex });
  }

  return (
    shown && (
      <section className="panel builder-editor" aria-label="Layer editor" inert={!activeLayer}>
        <LayerEditorForm key={shown.layer.layerInstanceId} {...shown} />
      </section>
    )
  );
};

export default LayerEditor;
