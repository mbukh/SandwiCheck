import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import DietButton from '@/components/DietButton';
import FieldDialog from '@/components/FieldDialog';
import Icon from '@/components/Icon';
import { ROUTE_PATHS } from '@/constants/route-paths';
import type { User } from '@/types/domain';
import { formatDiets, getDiets } from '@/utils/diet-utils';
import { getInitials } from '@/utils/utils';

interface UserCardProps {
  index: number;
  child: User;
  onLogin: () => Promise<void>;
  /** Returns what went wrong, or null when it is done. */
  onChangeEmail: (email: string) => Promise<string | null>;
  onResendInvite: () => Promise<void>;
}

const UserCard = ({ index, child, onLogin, onChangeEmail, onResendInvite }: UserCardProps): React.JSX.Element => {
  const [isEmailOpen, setIsEmailOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const run = async (action: () => Promise<void>): Promise<void> => {
    setIsBusy(true);
    await action();
    setIsBusy(false);
  };

  const menuLink = { to: ROUTE_PATHS.FAMILY_CHILD, params: { childId: child.id } } as const;

  return (
    <div id={`child-${child.id}`} className="sandwich-card flex">
      <div className={`card-bg-${(index % 4) + 1} box-shadow-10 flex w-full flex-col gap-3 p-2 text-center sm:p-4`}>
        <h2 className="text-shadow-5 text-sm font-bold wrap-anywhere uppercase sm:text-base xl:text-lg">
          {child.name}
        </h2>

        <div className="card-orb mx-auto w-full">
          <Link
            {...menuLink}
            aria-label={`${child.name}'s menu`}
            className="press text-shadow-5 grid aspect-square place-items-center rounded-full text-6xl font-bold select-none md:text-7xl"
          >
            {getInitials(child.name)}
          </Link>
        </div>

        <div className="flex min-h-11 flex-col items-center gap-1 text-xs sm:text-sm">
          <p className="text-shadow-5 max-w-full truncate" title={child.email}>
            {child.email || 'No email yet'}
          </p>
          {child.email && (
            <span className="rounded-full bg-white px-2 py-0.5 text-xxs font-bold text-magenta uppercase">
              {child.emailConfirmed ? 'Confirmed' : 'Not confirmed yet'}
            </span>
          )}
          <p className="text-shadow-5 font-bold">
            {!child.canChangeDiet && (
              <span className="mr-1 inline-block align-text-bottom">
                <Icon name="lock" />
              </span>
            )}
            {formatDiets(getDiets(child.dietaryPreferences)) || 'No diet set'}
            {!child.canChangeDiet && <span className="sr-only">(only you can change it)</span>}
          </p>
        </div>

        <div className="card-actions mt-auto grid gap-2">
          <Link {...menuLink} className="button">
            View menu
          </Link>
          <button type="button" className="button" disabled={isBusy} onClick={() => run(onLogin)}>
            Log in as child
          </button>
          <button type="button" className="button" onClick={() => setIsEmailOpen(true)}>
            {child.email ? 'Change email' : 'Add email'}
          </button>
          <DietButton user={child} />
          {child.email && !child.emailConfirmed && (
            <button type="button" className="button" disabled={isBusy} onClick={() => run(onResendInvite)}>
              Resend invite
            </button>
          )}
        </div>
      </div>

      {isEmailOpen && (
        <FieldDialog
          title={child.email ? 'Change email' : 'Add an email'}
          hint={
            child.email
              ? `We'll send a new confirmation link for ${child.name}'s account.`
              : `With an email, ${child.name} can log in without you.`
          }
          field={{ label: 'E-mail address', type: 'email', inputMode: 'email', defaultValue: child.email }}
          submitLabel="Send invite"
          onSubmit={onChangeEmail}
          onClose={() => setIsEmailOpen(false)}
        />
      )}
    </div>
  );
};

export default UserCard;
