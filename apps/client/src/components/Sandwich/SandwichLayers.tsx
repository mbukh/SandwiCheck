import '@/styles/SandwichLayers.css';
import { useEffect, useRef, useState } from 'react';
import useLean from '@/hooks/use-lean';
import type { Ingredient, Sandwich } from '@/types/domain';
import { generateIngredientImageSrc } from '@/utils/ingredients-utils';
import { hydrateSandwichIngredientsData } from '@/utils/sandwich-utils';
import SandwichImage from './SandwichImage';

interface SandwichLayersProps {
  sandwich: Sandwich;
  ingredientsRawList: Ingredient[];
}

/**
 * The picture of an open sandwich. It comes apart into its layers, because the upper ones cover the others: by itself
 * after a while, and with every press. Then it also leans to the mouse, or with the phone. SandwichLayers.css does all
 * the placing and the timing.
 */
const SandwichLayers = ({ sandwich, ingredientsRawList }: SandwichLayersProps): React.JSX.Element => {
  const layersRef = useRef<HTMLSpanElement>(null);
  // The whole picture comes first: on a slow connection the layers would hold it up.
  const [isPictureSettled, setIsPictureSettled] = useState(!sandwich.image);
  const [loading, setLoading] = useState<'pending' | 'done' | 'failed'>('pending');
  // Undefined until somebody presses it, or until it comes apart by itself.
  const [isApart, setIsApart] = useState<boolean>();

  const hydratedSandwich = hydrateSandwichIngredientsData(sandwich, ingredientsRawList);
  const layers = hydratedSandwich.ingredients;
  const canComeApart = layers.length > 1 && layers.length === sandwich.ingredients.length && loading !== 'failed';

  // The layers take the place of the whole picture only when all of them can be drawn at once.
  useEffect(() => {
    if (!isPictureSettled) {
      return;
    }
    let isCurrent = true;
    const images = [...(layersRef.current?.querySelectorAll('img') ?? [])];
    const finish = (result: 'done' | 'failed') => () => isCurrent && setLoading(result);
    Promise.all(images.map((image) => image.decode())).then(finish('done'), finish('failed'));
    return () => {
      isCurrent = false;
    };
  }, [isPictureSettled]);

  const isReady = loading === 'done';
  useLean(layersRef, isReady && isApart === true);

  const picture = (
    <SandwichImage
      sandwich={sandwich}
      galleryPath=""
      isModal={true}
      isTemporary={canComeApart}
      onSettled={() => setIsPictureSettled(true)}
    />
  );
  if (!canComeApart) {
    return picture;
  }

  return (
    <button
      type="button"
      className="sandwich-layers btn-wrapper press"
      aria-label="Show the layers"
      aria-pressed={isApart ?? false}
      data-view={isReady && isApart ? 'apart' : 'together'}
      data-ready={isReady}
      data-inviting={isReady && isApart === undefined}
      data-shape={layers[0]?.shape}
      style={{ '--count': layers.length } as React.CSSProperties}
      onClick={() => setIsApart(!isApart)}
      onAnimationEnd={() => setIsApart(true)}
    >
      {picture}
      <span ref={layersRef} className="sandwich-layers__stack" aria-hidden="true">
        {(isPictureSettled ? layers : []).map((ingredient, index) => (
          <img
            // The same ingredient can be used in more than one layer.
            key={index}
            src={generateIngredientImageSrc({ ingredient, sandwich: hydratedSandwich })}
            className="drag-none"
            style={{ '--index': index } as React.CSSProperties}
            alt=""
          />
        ))}
      </span>
    </button>
  );
};

export default SandwichLayers;
