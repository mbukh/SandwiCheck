import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Outlet, useLocation, useMatchRoute, useNavigate } from '@tanstack/react-router';
import { canManageFamily, MAX_USER_NAME_LENGTH } from '@sandwicheck/shared';
import CardGrid from '@/components/CardGrid';
import FieldDialog from '@/components/FieldDialog';
import Icon from '@/components/Icon';
import Loading from '@/components/Loading';
import Page from '@/components/Page';
import Panel from '@/components/Panel';
import UserCard from '@/components/UserCard';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import { useToast } from '@/context/ToastContext';
import useSwitchToParent from '@/hooks/use-switch-to-parent';
import * as apiAuth from '@/services/api-auth';
import * as apiUsers from '@/services/api-users';
import { api, toResult } from '@/services/trpc';
import type { User } from '@/types/domain';
import { logResponse } from '@/utils/log';
import { buildWhatsAppShareUrl, copyToClipboard } from '@/utils/share-utils';
import validateForm from '@/utils/validate-utils';

const PAGE_TITLE = 'My family';

const Family = (): React.JSX.Element | null => {
  const { currentUser, actingAsChild, isCurrentUserReady, createChild, loginChild, refreshSession } =
    useAuthGlobalContext();
  const navigate = useNavigate();
  const matchRoute = useMatchRoute();
  const { pathname } = useLocation();
  const { showToast, showError } = useToast();
  const { isSwitching, returnToParent } = useSwitchToParent();

  const [isAddChildOpen, setIsAddChildOpen] = useState(false);
  const newChildIdRef = useRef<string>(undefined);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [isGeneratingInvite, setIsGeneratingInvite] = useState(false);

  // Not re-run when the path changes: that is the redirect itself, and /login would become the page to return to.
  const sendGuestToLogin = useEffectEvent(() => {
    navigate({ to: ROUTE_PATHS.LOGIN, search: { returnTo: pathname }, replace: true });
  });
  useEffect(() => {
    if (isCurrentUserReady && !currentUser.id) {
      sendGuestToLogin();
    }
  }, [isCurrentUserReady, currentUser.id]);

  // Shows the new child once the dialog is gone: until then the page behind it does not scroll.
  useEffect(() => {
    if (!isAddChildOpen && newChildIdRef.current) {
      const card = document.querySelector(`#child-${newChildIdRef.current}`);
      card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      newChildIdRef.current = undefined;
    }
  }, [isAddChildOpen]);

  /*
   * Mint a FRESH single-use invite link, replacing any previously generated one.
   * Each link onboards exactly one child and is consumed on first redemption, so we
   * deliberately do NOT reuse a token across children — generating again rotates the
   * server-side token. Copy/Send act on the link shown after generating.
   */
  const generateInvite = async (): Promise<void> => {
    setIsGeneratingInvite(true);
    const res = await toResult(api.session.createInvite.mutate());
    setIsGeneratingInvite(false);
    if (!res.success || !res.data?.token) {
      showError(res.error?.message || 'Unable to generate an invite link right now.');
      return;
    }
    setInviteUrl(`${globalThis.location.origin}${ROUTE_PATHS.SIGNUP_PARENT.replace('$parentId', res.data.token)}`);
  };

  const copyInvite = async (url: string): Promise<void> => {
    const isCopied = await copyToClipboard(url);
    if (isCopied) {
      showToast('Invite link copied to clipboard!');
    } else {
      showError('Failed to copy link. Please copy manually.');
    }
  };

  const addChild = async (name: string): Promise<string | null> => {
    if (name.length < 3) {
      return 'The name needs at least 3 characters';
    }
    const res = await createChild({ name });
    logResponse('🧒 Create tethered child', res);
    if (!res.success) {
      return res.error?.message || 'Unable to create child. Please try again.';
    }
    newChildIdRef.current = res.data?.id;
    showToast(`Child "${res.data?.name || name}" created successfully.`);
    return null;
  };

  const logInAsChild = async (child: User): Promise<void> => {
    const res = await loginChild({ childId: child.id });
    logResponse('👶 Login as child (impersonation)', res);
    if (!res.success) {
      showError(res.error?.message || 'Unable to login as child. Please try again.');
      return;
    }
    showToast(`Managing ${child.name}'s menu.`);
    navigate({ to: ROUTE_PATHS.MENU });
  };

  const changeEmail = async (child: User, email: string): Promise<string | null> => {
    const [emailError] = validateForm({ email });
    if (emailError) {
      return emailError;
    }
    const res = await apiUsers.updateUserById(child.id, { email });
    logResponse('✉️ Convert tethered child', res);
    if (!res.success) {
      return res.error?.message || 'Unable to send invitation. Please try again.';
    }
    await refreshSession();
    showToast(`Invitation sent to ${email}. Ask them to confirm their email and set a password.`);
    return null;
  };

  const resendInvite = async (email = ''): Promise<void> => {
    const res = await apiAuth.resendConfirmation(email);
    logResponse('📨 Resend child confirmation', res);
    if (res.success) {
      showToast(`Confirmation email resent to ${email}.`);
    } else {
      showError(res.error?.message || 'Unable to resend confirmation email right now.');
    }
  };

  if (!isCurrentUserReady) return <Loading />;
  if (!currentUser.id) return null;

  // If viewing a specific child's menu under /family/$childId, render nested route only
  if (matchRoute({ to: ROUTE_PATHS.FAMILY_CHILD })) {
    return <Outlet />;
  }

  if (actingAsChild) {
    return (
      <Page title={PAGE_TITLE}>
        <Panel>
          <p>
            You are managing <strong>{currentUser.name}</strong>&apos;s account. Return to your own account to manage
            the family.
          </p>
          <button type="button" className="button button-primary" onClick={returnToParent} disabled={isSwitching}>
            Return to parent
          </button>
        </Panel>
      </Page>
    );
  }

  if (!canManageFamily(currentUser)) {
    return (
      <Page title={PAGE_TITLE}>
        <Panel>
          <p>Only a parent&apos;s account can manage a family.</p>
        </Panel>
      </Page>
    );
  }

  const children = currentUser.children || [];

  return (
    <Page title={PAGE_TITLE}>
      <div className="mb-6 flex flex-wrap justify-center gap-2">
        <button type="button" className="button button-primary" onClick={() => setIsAddChildOpen(true)}>
          <Icon name="plus" />
          Add child
        </button>
        <button type="button" className="button" onClick={generateInvite} disabled={isGeneratingInvite}>
          <Icon name="link" />
          {inviteUrl ? 'New invite link' : 'Invite link'}
        </button>
      </div>

      {inviteUrl && (
        <div className="mb-6">
          <Panel>
            <p>Each link invites one child. A new link replaces the previous one.</p>
            <input
              className="field"
              aria-label="Invite link"
              value={inviteUrl}
              readOnly
              onFocus={(event) => event.target.select()}
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="button button-primary"
                onClick={() => copyInvite(inviteUrl)}
                disabled={isGeneratingInvite}
              >
                Copy link
              </button>
              <a
                className="button"
                href={buildWhatsAppShareUrl(
                  'Hey kids, join me at SandwiCheck and be a part of my sandwich squad!',
                  inviteUrl,
                )}
                target="_blank"
                rel="noopener noreferrer"
              >
                WhatsApp
              </a>
            </div>
          </Panel>
        </div>
      )}

      {children.length > 0 ? (
        <CardGrid>
          {children.map((child, index) => (
            <UserCard
              key={child.id}
              index={index}
              child={child}
              onLogin={() => logInAsChild(child)}
              onChangeEmail={(email) => changeEmail(child, email)}
              onResendInvite={() => resendInvite(child.email)}
            />
          ))}
        </CardGrid>
      ) : (
        <Panel>
          <p>Add your first child to start planning family sandwiches together.</p>
        </Panel>
      )}

      {isAddChildOpen && (
        <FieldDialog
          title="Add a child"
          field={{ label: 'Child name', autoCapitalize: 'words', autoComplete: 'off', maxLength: MAX_USER_NAME_LENGTH }}
          submitLabel="Create child"
          onSubmit={addChild}
          onClose={() => setIsAddChildOpen(false)}
        />
      )}
    </Page>
  );
};

export default Family;
