import { useEffect, useState } from 'react';
import { useParams, useSearch } from '@tanstack/react-router';
import Modal from '@/components/Modal/Modal';
import Panel from '@/components/Panel';
import SandwichCard from '@/components/Sandwich/Card/SandwichCard';
import { useIngredientsGlobalContext } from '@/context/IngredientsGlobalContext';
import { fetchSandwichById } from '@/services/api-sandwiches';
import type { Sandwich } from '@/types/domain';
import { logResponse } from '@/utils/log';

interface SandwichModalProps {
  closeLink?: string;
  /** Place of the card in the gallery, so the dialog opens in the same colour. */
  cardIndex?: number;
}

interface LoadResult {
  /** `${sandwichId}:${reloadKey}` the result belongs to; lets us ignore results from a previous request. */
  key: string;
  sandwich: Sandwich | null;
  error: { status?: number } | null;
}

const SandwichModal = ({ closeLink, cardIndex = 0 }: SandwichModalProps): React.JSX.Element | null => {
  const { areIngredientsReady } = useIngredientsGlobalContext();
  /*
   * Fetch the shared sandwich locally — never the builder draft. `useSandwich` seeds its reducer
   * from the localStorage builder draft, so reading it here showed a stranger the visitor's own
   * unsaved sandwich until (and unless) the fetch happened to overwrite it.
   */
  const [result, setResult] = useState<LoadResult | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Get sandwichId from route params (for /sandwich/$sandwichId route) or query params (for gallery routes)
  const params = useParams({ strict: false });
  const search = useSearch({ strict: false });
  const sandwichId = params?.sandwichId || search?.sandwichId;

  useEffect(() => {
    if (!sandwichId) return;

    const key = `${sandwichId}:${reloadKey}`;
    let active = true;

    void (async () => {
      const res = await fetchSandwichById(sandwichId);
      logResponse('🥪 Read sandwich', res);
      // Ignore a stale response if the id/reloadKey changed or the modal unmounted mid-flight.
      if (!active) return;

      setResult({
        key,
        sandwich: res.success && res.data ? res.data : null,
        error: res.success && res.data ? null : { status: res.error?.status },
      });
    })();

    return () => {
      active = false;
    };
  }, [sandwichId, reloadKey]);

  if (!sandwichId) {
    return null;
  }

  // Only trust a result fetched for the current request; otherwise we're still loading.
  const requestKey = `${sandwichId}:${reloadKey}`;
  const activeResult = result?.key === requestKey ? result : null;
  const sandwich = activeResult?.sandwich ?? null;
  const loadError = activeResult?.error ?? null;

  /*
   * Derive loading instead of tracking it in state: show the loader until the sandwich has
   * loaded AND ingredients are ready to hydrate the card. A load error must short-circuit the
   * loader — otherwise a failed fetch would spin forever while ingredients load, then try to
   * render the card with a null sandwich.
   */
  const isModalLoading = !loadError && (!sandwich || !areIngredientsReady);

  return (
    <Modal
      modalId="sandwich"
      label={sandwich?.name || 'Sandwich'}
      isModalLoading={isModalLoading}
      closeLink={closeLink}
    >
      {loadError?.status === 404 ? (
        <Panel icon="warning" title="Sandwich not found">
          <p>This sandwich doesn&apos;t exist or was removed.</p>
        </Panel>
      ) : loadError ? (
        <Panel icon="warning" title="Something went wrong">
          <p>We could not load this sandwich. Please try again.</p>
          <button type="button" className="button button-primary" onClick={() => setReloadKey((key) => key + 1)}>
            Try again
          </button>
        </Panel>
      ) : sandwich ? (
        <SandwichCard index={cardIndex} sandwich={sandwich} galleryPath="" isModal={true} />
      ) : null}
    </Modal>
  );
};

export default SandwichModal;
