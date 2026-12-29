import { useState } from 'react';
import Icon from '@/components/Icon';
import { useSandwichContext } from '@/context/SandwichContext';
import usePointerDrag from '@/hooks/use-pointer-drag';
import type { Ingredient, SandwichLayer } from '@/types/domain';
import { getLayerOptions, moveLayer } from '@/utils/builder-utils';
import { generateIngredientImageSrc } from '@/utils/ingredients-utils';
import LayerTag from './LayerTag';

/** Distance between two closed layers, in pixels: a comfortable touch target. */
const LAYER_STEP = 44;
const SWIPE_THRESHOLD = 40;
const DROP_IN_STAGGER_MS = 45;

interface LayerPhotoProps {
  src: string;
  style: React.CSSProperties;
}

/** Hidden until it is loaded, so on a slow connection it still drops in. Another portion takes over once it is there. */
const LayerPhoto = ({ src, style }: LayerPhotoProps): React.JSX.Element => {
  const [isSettled, setIsSettled] = useState(false);
  const settle = (): void => setIsSettled(true);
  return (
    <img
      className="builder-photo drag-none"
      data-loaded={isSettled}
      fetchPriority="high"
      onLoad={settle}
      onError={settle}
      src={src}
      style={style}
      alt=""
    />
  );
};

interface LayerProps {
  className: string;
  style: React.CSSProperties;
  'data-place'?: 'above' | 'active' | 'below';
  'data-dragged': boolean;
}

interface LayerStageProps {
  /** `combined` lays all layers on one spot, exactly like the picture of the saved sandwich. */
  view: 'spread' | 'combined' | 'hidden';
}

/**
 * The sandwich. Layers overlap until one is opened: it then shows in full between its neighbours in
 * the catalog, and the other layers step aside. Builder.css does all the placing.
 */
const LayerStage = ({ view }: LayerStageProps): React.JSX.Element => {
  const { layers, activeIndex, ingredients, hasToBeKosher, openLayer, reorderLayer, pickIngredient } =
    useSandwichContext();
  const topIndex = layers.length - 1;
  const activeLayer = activeIndex === null ? undefined : layers[activeIndex];
  const activeRow = activeIndex === null ? 0 : topIndex - activeIndex;

  const options = activeLayer
    ? getLayerOptions({ catalog: ingredients, layers, layer: activeLayer, hasToBeKosher })
    : [];
  const pickedIndex = options.findIndex((option) => option.id === activeLayer?.id);
  const previous = options[pickedIndex - 1];
  const next = options[pickedIndex + 1];

  const { drag: swipe, getDragHandlers: getSwipeHandlers } = usePointerDrag('clientX', (offset) => {
    const target = offset > 0 ? previous : next;
    if (target && Math.abs(offset) > SWIPE_THRESHOLD) {
      pickIngredient(target);
    }
  });

  const getMove = (id: string, distance: number): { from: number; to: number; offset: number } => {
    const from = layers.findIndex((layer) => layer.layerInstanceId === id);
    // Half a step of slack past the ends, so the limits feel soft.
    const offset = Math.min(Math.max(distance, (topIndex - from + 0.5) * -LAYER_STEP), (from - 0.5) * LAYER_STEP);
    return { from, to: from - Math.round(offset / LAYER_STEP), offset };
  };
  const { drag, getDragHandlers } = usePointerDrag('clientY', (distance, id) => {
    const { from, to } = getMove(id, distance);
    reorderLayer(from, to);
  });
  const move = drag && getMove(drag.id, drag.offset);
  const orderedLayers = move ? moveLayer(layers, move.from, move.to) : layers;

  const getLayerProps = (layer: SandwichLayer, index: number): LayerProps => {
    const row = topIndex - index;
    const isDragged = drag !== null && layer.layerInstanceId === drag.id;
    let place: LayerProps['data-place'];
    if (activeLayer) {
      place = row < activeRow ? 'above' : 'below';
      place = row === activeRow ? 'active' : place;
    }
    // The dragged layer follows the pointer from where it started; the others already make room for it.
    const style = {
      '--row': move && isDragged ? topIndex - move.from : row,
      ...(move && isDragged && { '--drag': `${move.offset}px` }),
    };
    return {
      className: 'builder-layer',
      style: style as React.CSSProperties,
      'data-place': place,
      'data-dragged': isDragged,
    };
  };

  const renderPhoto = (layer: SandwichLayer, ingredient: Ingredient, index: number, offset = 0): React.JSX.Element => {
    const style = {
      '--offset': offset,
      animationDelay: `${activeLayer ? 0 : index * DROP_IN_STAGGER_MS}ms`,
      viewTransitionName: view === 'combined' ? `layer-${index}` : undefined,
      viewTransitionClass: 'layer',
    };
    return (
      <LayerPhoto
        key={ingredient.id}
        src={generateIngredientImageSrc({
          ingredient: { ...ingredient, portion: layer.portion },
          sandwich: { ingredients: layers },
        })}
        style={style}
      />
    );
  };

  /*
   * Photos keep a fixed DOM order (z-index does the stacking): moving a node in the DOM would cut
   * its transition short.
   */
  const photos = orderedLayers
    .map((layer, index) => ({ layer, index }))
    .toSorted((first, second) => (first.layer.layerInstanceId ?? '').localeCompare(second.layer.layerInstanceId ?? ''));

  const stackStyle = {
    '--count': layers.length,
    '--active': activeRow,
    '--step': `${LAYER_STEP}px`,
    '--swipe': `${swipe?.offset ?? 0}px`,
  };

  return (
    <div
      className="builder-stack"
      style={stackStyle as React.CSSProperties}
      data-shape={layers[0]?.shape}
      data-view={activeLayer ? 'editing' : view}
      data-swiping={swipe !== null}
      inert={view !== 'spread'}
    >
      <div aria-hidden="true">
        {photos.map(({ layer, index }) => {
          const { style, ...props } = getLayerProps(layer, index);
          const isActive = layer === activeLayer;
          return (
            <div key={layer.layerInstanceId} {...props} style={{ ...style, zIndex: index }}>
              {isActive && previous && renderPhoto(layer, previous, index, -1)}
              {renderPhoto(layer, layer, index)}
              {isActive && next && renderPhoto(layer, next, index, 1)}
            </div>
          );
        })}
      </div>

      {/* Top layer first, so the list reads and tabs in the order seen on screen. */}
      <ol className="relative z-10" aria-label="Layers, from top to bottom" reversed>
        {orderedLayers
          .map((layer, index) => (
            <li key={layer.layerInstanceId} {...getLayerProps(layer, index)} data-layer-id={layer.layerInstanceId}>
              {layer === activeLayer ? (
                <span className="sr-only">{layer.name}, open in the editor</span>
              ) : (
                <LayerTag
                  layer={layer}
                  placeLabel={`layer ${index + 1} of ${layers.length}`}
                  onOpen={() => openLayer(layer.layerInstanceId)}
                  onMove={(offset) => reorderLayer(index, index + offset)}
                  gripHandlers={activeLayer ? undefined : getDragHandlers(layer.layerInstanceId ?? '')}
                />
              )}
            </li>
          ))
          .toReversed()}
      </ol>

      {/* For touch and mouse only: the option list in the editor does the same for everyone else. */}
      {activeLayer && (
        <div className="builder-carousel" aria-hidden="true">
          <div className="builder-swipe" {...getSwipeHandlers('swipe')} />
          <button type="button" tabIndex={-1} disabled={!previous} onClick={() => previous && pickIngredient(previous)}>
            <Icon name="previous" />
          </button>
          <button type="button" tabIndex={-1} disabled={!next} onClick={() => next && pickIngredient(next)}>
            <Icon name="next" />
          </button>
        </div>
      )}
    </div>
  );
};

export default LayerStage;
