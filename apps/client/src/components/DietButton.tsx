import { useState } from 'react';
import type { DietaryPreference } from '@sandwicheck/shared';
import FormDialog from '@/components/FormDialog';
import Icon from '@/components/Icon';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import { useIngredientsGlobalContext } from '@/context/IngredientsGlobalContext';
import { useToast } from '@/context/ToastContext';
import * as apiUsers from '@/services/api-users';
import type { CurrentUser } from '@/types/domain';
import { DIETS, formatDiets, getDiets } from '@/utils/diet-utils';
import { logResponse } from '@/utils/log';
import { capitalizeFirst } from '@/utils/utils';

interface DietButtonProps {
  /** The current user, a guest, or one of the children of the user. */
  user: CurrentUser;
  /** In the builder: a small button that names the diet itself. */
  isInBuilder?: boolean;
  disabled?: boolean;
}

/** Opens the diet of a user to set or change it. Says so when that is up to a parent. */
const DietButton = ({ user, isInBuilder = false, disabled }: DietButtonProps): React.JSX.Element => {
  const { currentUser, setCurrentUser } = useAuthGlobalContext();
  const { diets: currentDiets, changeGuestDiets } = useIngredientsGlobalContext();
  const { showToast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const isOwn = user.id === currentUser.id;
  const isGuest = !user.id;
  const diets = isGuest ? currentDiets : getDiets(user.dietaryPreferences);

  const saveDiets = async (values: FormData): Promise<string | null> => {
    const chosen = DIETS.filter((diet) => values.getAll('diet').includes(diet));
    if (isGuest) {
      changeGuestDiets(chosen);
      showToast('Diet saved on this device.');
      return null;
    }
    // The list also holds meat, dairy and fish, which are not offered here: keep them.
    const others = (user.dietaryPreferences ?? []).filter((value) => !(DIETS as readonly string[]).includes(value));
    const dietaryPreferences: DietaryPreference[] = [...chosen, ...others];

    const canChangeDiet = isOwn ? undefined : values.has('canChange');

    const res = await apiUsers.updateUserById(user.id ?? '', { dietaryPreferences, canChangeDiet });
    logResponse('🥗 Change diet', res);
    if (!res.success || !res.data) {
      return res.error?.message || 'Unable to save the diet. Please try again.';
    }
    // Show what the server stored, not what was asked for.
    const saved = { dietaryPreferences: res.data.dietaryPreferences, canChangeDiet: res.data.canChangeDiet };
    setCurrentUser((previous) =>
      previous.id === user.id
        ? { ...previous, ...saved }
        : {
            ...previous,
            children: previous.children?.map((child) => (child.id === user.id ? { ...child, ...saved } : child)),
          },
    );
    // An API that does not know this choice yet saves the rest and says nothing about it.
    if (canChangeDiet && !saved.canChangeDiet) {
      return `The diet is saved, but ${user.name} still cannot change it. Please try again later.`;
    }
    showToast('Diet saved.');
    return null;
  };

  // The server refuses such a change too.
  const isLocked = isOwn && !user.canChangeDiet && Boolean(user.parents?.length);
  if (isLocked && !isInBuilder) {
    return <p className="text-shadow-10 text-sm">A parent sets your diet.</p>;
  }

  return (
    <>
      {isInBuilder ? (
        <button type="button" className="builder-diet" onClick={() => setIsOpen(true)} disabled={disabled || isLocked}>
          <Icon name={isLocked ? 'lock' : 'leaf'} />
          {diets.length > 0 && <span className="sr-only">Diet:</span>}
          <span className="truncate">{formatDiets(diets) || 'Diet'}</span>
          {isLocked && <span className="sr-only">(a parent sets it)</span>}
        </button>
      ) : (
        <button type="button" className="button" onClick={() => setIsOpen(true)}>
          {diets.length > 0 ? 'Change diet' : 'Set diet'}
        </button>
      )}
      {isOpen && (
        <FormDialog
          title={isOwn ? 'My diet' : `${user.name}'s diet`}
          hint={`${isOwn ? 'Your' : 'Their'} gallery and ingredients will follow it. Leave it empty to see everything.`}
          submitLabel="Save"
          onSubmit={saveDiets}
          onClose={() => setIsOpen(false)}
        >
          {(isSending) => (
            <>
              <fieldset className="grid grid-cols-2 gap-2" disabled={isSending}>
                <legend className="sr-only">Diet</legend>
                {DIETS.map((diet) => (
                  <label key={diet} className="choice">
                    <input type="checkbox" name="diet" value={diet} defaultChecked={diets.includes(diet)} />
                    {capitalizeFirst(diet)}
                  </label>
                ))}
              </fieldset>
              {!isOwn && (
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-left text-sm font-bold wrap-anywhere">
                  <input type="checkbox" name="canChange" defaultChecked={user.canChangeDiet} disabled={isSending} />
                  {user.name} can change it too
                </label>
              )}
            </>
          )}
        </FormDialog>
      )}
    </>
  );
};

export default DietButton;
