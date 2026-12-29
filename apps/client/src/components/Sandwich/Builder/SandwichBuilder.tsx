import '@/styles/Builder.css';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isBreadType, MAX_INGREDIENTS_COUNT } from '@sandwicheck/shared';
import DietButton from '@/components/DietButton';
import Icon from '@/components/Icon';
import Loading from '@/components/Loading';
import Page from '@/components/Page';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import { useSandwichContext } from '@/context/SandwichContext';
import usePageTitle from '@/hooks/use-page-title';
import { canAddLayer } from '@/utils/builder-utils';
import LayerEditor from './LayerEditor';
import LayerStage from './LayerStage';
import SandwichSaveModal from './SandwichSaveModal';

const PAGE_TITLE = 'Create a sandwich';

const canAnimateSave = (): boolean =>
  'startViewTransition' in document && !globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

const SandwichBuilder = (): React.JSX.Element => {
  usePageTitle(PAGE_TITLE);
  const [savePhase, setSavePhase] = useState<'idle' | 'combining' | 'open'>('idle');
  const { currentUser } = useAuthGlobalContext();
  const builderRef = useRef<HTMLDivElement>(null);
  const {
    layers,
    activeIndex,
    areIngredientsReady,
    isCurrentUserReady,
    isSandwichReady,
    isAskingToKeep,
    canUndo,
    randomizeSandwich,
    undo,
    clearSandwich,
    addLayer,
    stayOnLayer,
    cancelEdit,
  } = useSandwichContext();
  const activeLayer = activeIndex === null ? undefined : layers[activeIndex];
  const activeId = activeLayer?.layerInstanceId;
  // An open layer is finished in its own panel first, so nothing is kept or dropped by surprise.
  const isBusy = activeLayer !== undefined || savePhase !== 'idle';

  useEffect(() => {
    if (!activeId) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        (isAskingToKeep ? stayOnLayer : cancelEdit)();
      }
    };
    globalThis.addEventListener('keydown', handleKeyDown);
    return () => globalThis.removeEventListener('keydown', handleKeyDown);
  }, [activeId, isAskingToKeep, stayOnLayer, cancelEdit]);

  // Move focus into the editor when it opens and back to the layer when it closes.
  useEffect(() => {
    const builder = builderRef.current;
    if (!builder || !activeId) {
      return;
    }
    builder.querySelector<HTMLInputElement>('.builder-tray input:checked')?.focus({ preventScroll: true });
    builder.scrollIntoView?.({ block: 'start' });
    return () => {
      const target =
        builder.querySelector<HTMLElement>(`[data-layer-id="${activeId}"] .builder-tag`) ??
        builder.querySelector<HTMLElement>('.builder-add');
      target?.focus({ preventScroll: true });
    };
  }, [activeId]);

  if (!areIngredientsReady || !isCurrentUserReady) {
    return (
      <Page title={PAGE_TITLE}>
        <Loading />
      </Page>
    );
  }

  /** The layers close up into the picture of the finished sandwich, then the card appears around it. */
  const openSaveModal = async (): Promise<void> => {
    if (!canAnimateSave()) {
      setSavePhase('open');
      return;
    }
    flushSync(() => setSavePhase('combining'));
    const animations = builderRef.current?.getAnimations({ subtree: true }) ?? [];
    await Promise.allSettled(animations.map((animation) => animation.finished));
    document.startViewTransition(() => flushSync(() => setSavePhase('open')));
  };

  return (
    <div
      className="builder builder-ui px-5 pt-4 pb-12 md:pt-6 md:pb-16 lg:pb-20"
      ref={builderRef}
      data-editing={activeLayer !== undefined}
      data-bread={activeLayer !== undefined && isBreadType(activeLayer.type)}
    >
      <div className="builder-head">
        <div className="mx-auto max-w-xl">
          <h1 className="text-shadow-10 pb-2 text-center text-lg uppercase md:pb-3">{PAGE_TITLE}</h1>

          <div className="builder-toolbar" role="toolbar" aria-label="Sandwich actions">
            <button type="button" onClick={randomizeSandwich} disabled={isBusy}>
              <Icon name="shuffle" />
              Random
            </button>
            <button type="button" onClick={undo} disabled={isBusy || !canUndo}>
              <Icon name="undo" />
              Undo
            </button>
            <button type="button" onClick={clearSandwich} disabled={isBusy}>
              <Icon name="reset" />
              Reset
            </button>
            <button
              type="button"
              className="button-primary"
              onClick={() => void openSaveModal()}
              disabled={isBusy || !isSandwichReady}
            >
              <Icon name="save" />
              Save
            </button>
          </div>

          <div className="builder-row">
            <button type="button" className="builder-add" onClick={addLayer} disabled={isBusy || !canAddLayer(layers)}>
              <Icon name="plus" />
              {layers.length < MAX_INGREDIENTS_COUNT ? 'Add layer' : 'Sandwich is full'}
              <span aria-label={`${layers.length} of ${MAX_INGREDIENTS_COUNT} layers`}>
                {layers.length}/{MAX_INGREDIENTS_COUNT}
              </span>
            </button>
            <DietButton user={currentUser} isInBuilder disabled={isBusy} />
          </div>
        </div>
      </div>

      <div className="relative mx-auto max-w-4xl">
        <div className="@container">
          <LayerStage view={({ idle: 'spread', combining: 'combined', open: 'hidden' } as const)[savePhase]} />
        </div>
        <LayerEditor />
      </div>

      <SandwichSaveModal isOpen={savePhase === 'open'} onClose={() => setSavePhase('idle')} />
    </div>
  );
};

export default SandwichBuilder;
