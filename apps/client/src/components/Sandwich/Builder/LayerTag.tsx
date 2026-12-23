import { PORTION } from '@sandwicheck/shared';
import type { SandwichLayer } from '@/types/domain';
import { isPinnedLayer } from '@/utils/builder-utils';
import BuilderIcon from './BuilderIcon';

const PORTION_BADGE: Record<string, string> = { [PORTION.half]: '½', [PORTION.double]: '×2' };

interface LayerTagProps {
  layer: SandwichLayer;
  placeLabel: string;
  onOpen: () => void;
  onMove: (offset: number) => void;
  /** Left out while a layer is open: the editor has its own move buttons. */
  gripHandlers?: React.DOMAttributes<HTMLElement>;
}

/** Name label of a layer. The whole visible strip of the layer opens it, the grip moves it. */
const LayerTag = ({ layer, placeLabel, onOpen, onMove, gripHandlers }: LayerTagProps): React.JSX.Element => {
  const isBread = isPinnedLayer(layer);
  const portion = layer.portion ?? PORTION.full;
  const badge = isBread ? undefined : PORTION_BADGE[portion];
  const details = isBread ? placeLabel : `${portion} portion, ${placeLabel}`;

  const handleGripKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      onMove(event.key === 'ArrowUp' ? 1 : -1);
    }
  };

  return (
    <>
      <button
        type="button"
        className="btn-wrapper builder-tag"
        onClick={onOpen}
        aria-label={`Edit ${layer.name}, ${details}`}
      >
        <span className="button builder-tag-label">
          <span className="line-clamp-2 text-left leading-tight">{layer.name}</span>
          {badge && <span>{badge}</span>}
        </span>
      </button>
      {!isBread && gripHandlers && (
        <button
          type="button"
          className="btn-wrapper builder-grip"
          aria-label={`Move ${layer.name}. Drag, or press the up and down arrow keys`}
          onKeyDown={handleGripKeyDown}
          {...gripHandlers}
        >
          <BuilderIcon name="grip" />
        </button>
      )}
    </>
  );
};

export default LayerTag;
