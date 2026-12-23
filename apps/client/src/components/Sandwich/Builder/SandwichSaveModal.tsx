import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { MAX_COMMENT_LENGTH, MAX_COMMENT_LINES, MAX_NAME_LENGTH } from '@sandwicheck/shared';
import Loading from '@/components/Loading';
import Modal from '@/components/Modal/Modal';
import SandwichIngredientsList from '@/components/Sandwich/Card/SandwichIngredientsList';
import SignupModal from '@/components/Signup/SignupModal';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { PENDING_SANDWICH_LOCALSTORAGE_KEY } from '@/constants/sandwich-constants';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import { useIngredientsGlobalContext } from '@/context/IngredientsGlobalContext';
import { useModalContext } from '@/context/ModalContext';
import { useSandwichContext } from '@/context/SandwichContext';
import useToast from '@/hooks/use-toast';
import { SANDWICH_ACTION } from '@/reducers/sandwich-reducer';
import type { BuilderSandwich, Sandwich } from '@/types/domain';
import { generateIngredientImageSrc } from '@/utils/ingredients-utils';
import { isPendingAutosaveFresh } from '@/utils/pending-autosave';
import { readJsonFromStorage } from '@/utils/storage-utils';
import validateForm from '@/utils/validate-utils';

interface SandwichSaveModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SandwichSaveModal = ({ isOpen, onClose }: SandwichSaveModalProps): React.JSX.Element => {
  const [isOpenLoginModal, setIsOpenLoginModal] = useState(false);
  const [modalKey, setModalKey] = useState(0);
  const [isCommentExpanded, setIsCommentExpanded] = useState(false);
  const [showNewlineWarning, setShowNewlineWarning] = useState(false);
  const [previousCommentValue, setPreviousCommentValue] = useState('');
  const sandwichNameInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { currentUser } = useAuthGlobalContext();
  const { ingredientsRawList } = useIngredientsGlobalContext();
  const { closeActiveModal } = useModalContext();
  const { sandwich, isSavingSandwich, saveSandwich, sandwichDispatch, defaultName } = useSandwichContext();
  const { showToast, toastComponents } = useToast();

  // Handle modal close callback
  const handleModalClose = useCallback(() => {
    onClose();
  }, [onClose]);

  // Bump the modal key when it opens to force a remount (adjust during render, not in an effect).
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setModalKey((previous) => previous + 1);
    }
  }

  // Autofocus sandwich name input when modal opens
  useEffect(() => {
    if (isOpen && sandwichNameInputRef.current) {
      // Small delay to ensure modal is fully rendered
      const timer = setTimeout(() => {
        sandwichNameInputRef.current?.focus();
      }, 100);
      return () => clearTimeout(timer);
    }
    return;
  }, [isOpen, modalKey]);

  const validateSandwichDetails = (): boolean => {
    const errorMessages = validateForm({
      sandwichName: sandwich.name,
      sandwichComment: sandwich.comment,
    });

    if (errorMessages.length > 0) {
      for (const message of errorMessages) {
        showToast(message);
      }
      return false;
    }

    if (sandwich.ingredients.length < 2) {
      showToast('Please add at least two ingredients to your sandwich');
      return false;
    }

    return true;
  };

  const onSubmitSandwich = async (e: React.MouseEvent<HTMLButtonElement>): Promise<void> => {
    e.preventDefault();

    if (!validateSandwichDetails()) {
      return;
    }

    const readySandwich: BuilderSandwich = sandwich.name ? sandwich : { ...sandwich, name: defaultName };

    const res = await saveSandwich(readySandwich);
    if (res.error) {
      showToast(res.error.message);
    } else {
      closeActiveModal();
      // Navigate to menu page with the new sandwich opened
      if (res.data) {
        const sandwichId = res.data.id;
        setTimeout(() => navigate({ to: ROUTE_PATHS.MENU, search: { sandwichId } }), 500);
      }
    }
  };

  const onGuestUserSubmit = async (e: React.MouseEvent<HTMLButtonElement>): Promise<void> => {
    e.preventDefault();

    if (!validateSandwichDetails()) {
      return;
    }

    // Timestamp the flag (not 'true') so a forgotten one expires instead of arming forever.
    localStorage.setItem(PENDING_SANDWICH_LOCALSTORAGE_KEY, JSON.stringify(Date.now()));
    setIsOpenLoginModal(true);
  };

  /*
   * Clear the pending-auth flag if the signup prompt is dismissed without logging in, so a later
   * unrelated login can't auto-save a stale draft. Check localStorage synchronously (not
   * currentUser) to avoid the context-propagation race right after a successful login.
   */
  const handleSignupPromptOpenChange = useCallback((open: boolean): void => {
    if (!open && !localStorage.getItem('loggedIn')) {
      localStorage.removeItem(PENDING_SANDWICH_LOCALSTORAGE_KEY);
    }
    setIsOpenLoginModal(open);
  }, []);

  useEffect(() => {
    if (!currentUser.id || isSavingSandwich) {
      return;
    }

    // Only resume a still-fresh flag; drop missing/stale/garbled ones without auto-saving.
    const pendingSince = readJsonFromStorage<number>(PENDING_SANDWICH_LOCALSTORAGE_KEY);
    if (!isPendingAutosaveFresh(pendingSince, Date.now())) {
      localStorage.removeItem(PENDING_SANDWICH_LOCALSTORAGE_KEY);
      return;
    }

    localStorage.removeItem(PENDING_SANDWICH_LOCALSTORAGE_KEY);

    if (sandwich.ingredients.length < 2) {
      return;
    }

    const resumeSave = async (): Promise<void> => {
      const readySandwich: BuilderSandwich = sandwich.name ? sandwich : { ...sandwich, name: defaultName };
      const res = await saveSandwich(readySandwich);

      if (res?.error) {
        showToast(res.error.message);
        return;
      }

      closeActiveModal();
      if (res.data) {
        const sandwichId = res.data.id;
        setTimeout(() => navigate({ to: ROUTE_PATHS.MENU, search: { sandwichId } }), 500);
      }
    };

    void resumeSave();
  }, [currentUser.id, defaultName, isSavingSandwich, navigate, sandwich, saveSandwich, showToast, closeActiveModal]);

  const onChangeSandwichName = (e: React.ChangeEvent<HTMLInputElement>): void => {
    sandwichDispatch({ type: SANDWICH_ACTION.SET_NAME, payload: e.target.value });
  };

  const onChangeSandwichComment = (e: React.ChangeEvent<HTMLTextAreaElement>): void => {
    let value = e.target.value;
    const previousValue = previousCommentValue || sandwich.comment || '';

    // Detect if a newline was just added
    const previousNewlineCount = (previousValue.match(/\n/g) || []).length;
    const currentNewlineCount = (value.match(/\n/g) || []).length;
    const newlineAdded = currentNewlineCount > previousNewlineCount;

    // If at newline limit and trying to add another, prevent it
    if (previousNewlineCount >= MAX_COMMENT_LINES - 1 && newlineAdded) {
      // Restore previous value to prevent the newline
      value = previousValue;
      setShowNewlineWarning(true);
      // Clear warning after 5 seconds
      setTimeout(() => setShowNewlineWarning(false), 5000);
      setPreviousCommentValue(value);
      sandwichDispatch({ type: SANDWICH_ACTION.SET_COMMENT, payload: value });
      return;
    }

    // Clear warning if newline count decreased or is below limit
    if (currentNewlineCount < MAX_COMMENT_LINES - 1) {
      setShowNewlineWarning(false);
    }

    // Limit to MAX_COMMENT_LENGTH
    if (value.length > MAX_COMMENT_LENGTH) {
      value = value.slice(0, MAX_COMMENT_LENGTH);
    }

    // Limit to MAX_COMMENT_LINES - 1 newlines (MAX_COMMENT_LINES lines total) - safety check
    const finalNewlineCount = (value.match(/\n/g) || []).length;
    if (finalNewlineCount > MAX_COMMENT_LINES - 1) {
      // Keep only the first MAX_COMMENT_LINES lines
      const lines = value.split('\n');
      value = lines.slice(0, MAX_COMMENT_LINES).join('\n');
    }

    // Update previous value for next change
    setPreviousCommentValue(value);
    sandwichDispatch({ type: SANDWICH_ACTION.SET_COMMENT, payload: value });
  };

  const handleCommentKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    const currentValue = sandwich.comment || '';
    const newlineCount = (currentValue.match(/\n/g) || []).length;

    // Prevent Enter key when at newline limit
    if (e.key === 'Enter' && newlineCount >= MAX_COMMENT_LINES - 1) {
      e.preventDefault();
      setShowNewlineWarning(true);
      // Clear warning after 5 seconds
      setTimeout(() => setShowNewlineWarning(false), 5000);
      return;
    }
  };

  const handleCommentFocus = (): void => {
    setIsCommentExpanded(true);
  };

  const handleCommentBlur = (): void => {
    // Keep expanded if there's content, otherwise collapse
    if (!sandwich.comment || sandwich.comment.trim().length === 0) {
      setIsCommentExpanded(false);
    }
  };

  /*
   * While the modal is open, keep the comment box expanded when there's content and keep the
   * newline/previous-value bookkeeping in sync with the comment. Done during render (keyed on
   * isOpen + comment) rather than in an effect.
   */
  const [commentSyncKey, setCommentSyncKey] = useState({ isOpen, comment: sandwich.comment });
  if (commentSyncKey.isOpen !== isOpen || commentSyncKey.comment !== sandwich.comment) {
    setCommentSyncKey({ isOpen, comment: sandwich.comment });
    if (isOpen) {
      setIsCommentExpanded(Boolean(sandwich.comment && sandwich.comment.trim().length > 0));
      setPreviousCommentValue(sandwich.comment || '');
      setShowNewlineWarning(false);
    }
  }

  return (
    <>
      {isOpen && (
        <Modal
          key={modalKey}
          modalId="sandwich-save"
          closeLink="stay"
          isModalLoading={false}
          onClose={handleModalClose}
        >
          <div className="builder-ui card-dialog mx-auto text-white">
            <div className="sandwich-card">
              <div className="card-wrapper card-bg-1 box-shadow-10 p-4">
                <div className="card-header text-center">
                  <input
                    ref={sandwichNameInputRef}
                    type="text"
                    name="name"
                    aria-label="Sandwich name"
                    placeholder={currentUser.id ? defaultName : 'Sandwich name'}
                    maxLength={MAX_NAME_LENGTH}
                    onChange={onChangeSandwichName}
                    value={sandwich.name}
                    className="builder-name text-shadow-5 text-lg font-bold uppercase"
                  />
                  <h5 className="text-shadow-5 pt-1 text-sm sm:text-base">by You</h5>
                </div>
                <div className="card-orb relative mx-auto mt-2 aspect-square w-full">
                  {sandwich.ingredients.map((ingredient, index) => (
                    <img
                      key={ingredient.layerInstanceId ?? index}
                      src={generateIngredientImageSrc({ ingredient, sandwich })}
                      className="absolute inset-0 m-auto h-auto w-full drag-none"
                      style={{ viewTransitionName: `layer-${index}`, viewTransitionClass: 'layer' }}
                      width={650}
                      height={360}
                      alt={`Sandwich layer ${index + 1}: ${ingredient.name || 'ingredient'}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-4 md:justify-center">
              <div>
                <label htmlFor="sandwich-comment" className="mb-2 block text-sm">
                  Add a comment (optional)
                </label>
                <textarea
                  id="sandwich-comment"
                  className="block w-full px-4 py-2 text-base"
                  name="comment"
                  placeholder={
                    isCommentExpanded ? 'Share your thoughts about this sandwich...' : 'Click to add a comment...'
                  }
                  maxLength={MAX_COMMENT_LENGTH}
                  onChange={onChangeSandwichComment}
                  onKeyDown={handleCommentKeyDown}
                  onFocus={handleCommentFocus}
                  onBlur={handleCommentBlur}
                  value={sandwich.comment || ''}
                  rows={isCommentExpanded ? 4 : 1}
                  style={{
                    resize: isCommentExpanded ? 'vertical' : 'none',
                    minHeight: isCommentExpanded ? 'auto' : '2.5rem',
                    overflow: isCommentExpanded ? 'auto' : 'hidden',
                  }}
                />
                {isCommentExpanded && (
                  <div className="mt-1 flex items-center justify-between gap-2">
                    {showNewlineWarning && (
                      <span className="animate-pulse text-xs text-orange-300">
                        Maximum {MAX_COMMENT_LINES} lines allowed
                      </span>
                    )}
                    {!showNewlineWarning && <span></span>}
                    <span
                      className={`text-xs ${
                        (sandwich.comment?.length || 0) >= MAX_COMMENT_LENGTH
                          ? 'font-semibold text-red-400'
                          : (sandwich.comment?.length || 0) >= 70
                            ? 'text-orange-300'
                            : 'text-white/70'
                      }`}
                    >
                      {sandwich.comment?.length || 0} / {MAX_COMMENT_LENGTH}
                    </span>
                  </div>
                )}
              </div>

              <div className="builder-actions">
                <button type="button" onClick={closeActiveModal}>
                  Back to edit
                </button>
                {isSavingSandwich ? (
                  <div className="flex flex-1 items-center justify-center">
                    <Loading />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={currentUser.id ? onSubmitSandwich : onGuestUserSubmit}
                    className="builder-primary"
                    disabled={sandwich.ingredients.length < 2}
                  >
                    Save sandwich
                  </button>
                )}
              </div>

              {sandwich.ingredients.length > 0 && (
                <div className="md:order-first">
                  <SandwichIngredientsList
                    sandwich={sandwich as Sandwich}
                    ingredientsRawList={ingredientsRawList}
                    hideComment={true}
                  />
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/*
       * Kept OUTSIDE the {isOpen && <Modal>} block on purpose: opening the signup prompt registers
       * modalId="signup", which the one-active-modal rule closes "sandwich-save" for → onClose →
       * SandwichBuilder.setIsSaveModalOpen(false) → isOpen becomes false. If the prompt (and the
       * toasts) lived inside that block they would unmount before ever rendering. As siblings here
       * they survive the save modal closing, so the prompt actually displays and dismissing it can
       * clear the pending-autosave flag.
       */}
      {isOpenLoginModal && <SignupModal setIsOpenLoginModal={handleSignupPromptOpenChange} closeLink="stay" />}
      {toastComponents}
    </>
  );
};

export default SandwichSaveModal;
