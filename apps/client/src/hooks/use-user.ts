import { type Dispatch, type SetStateAction, useCallback, useState } from 'react';
import type { CreateChildDto, LoginChildDto, LoginDto, SignupDto, SignupPendingData } from '@sandwicheck/shared';
import * as apiAuth from '@/services/api-auth';
import { api, forgetPrivateData, toResult } from '@/services/trpc';
import type { ApiResult } from '@/types/api';
import type { Session, User } from '@/types/domain';
import { logResponse } from '@/utils/log';

export interface UseUserResult {
  currentUser: Partial<User>;
  setCurrentUser: Dispatch<SetStateAction<Partial<User>>>;
  parentUser: User | null;
  actingAsChild: boolean;
  /** True once the first session check is done. Later calls leave it alone, so open pages stay on screen. */
  isCurrentUserReady: boolean;
  setIsCurrentUserReady: Dispatch<SetStateAction<boolean>>;
  logIn: (params: LoginDto) => Promise<ApiResult<User>>;
  signUp: (params: SignupDto) => Promise<ApiResult<SignupPendingData>>;
  logOut: () => Promise<ApiResult>;
  refreshSession: () => Promise<ApiResult<Session>>;
  createChild: (params: CreateChildDto) => Promise<ApiResult<User>>;
  loginChild: (params: LoginChildDto) => Promise<ApiResult<User>>;
  switchToParent: () => Promise<ApiResult<User>>;
}

const useUser = (): UseUserResult => {
  const [currentUser, setCurrentUser] = useState<Partial<User>>({});
  const [parentUser, setParentUser] = useState<User | null>(null);
  const [actingAsChild, setActingAsChild] = useState(false);
  const [isCurrentUserReady, setIsCurrentUserReady] = useState(false);

  const applySession = useCallback((session: Session | null | undefined) => {
    if (!session) {
      setCurrentUser({});
      setParentUser(null);
      setActingAsChild(false);
      return;
    }

    const { activeUser, parentUser: sessionParentUser, actingAsChild: isActingAsChild } = session;
    setCurrentUser(activeUser || {});
    setParentUser(sessionParentUser || null);
    setActingAsChild(Boolean(isActingAsChild));
  }, []);

  const refreshSession = useCallback(async (): Promise<ApiResult<Session>> => {
    const res = await toResult(api.session.get.query());
    logResponse('🔄 Refresh session', res);
    if (!res?.success) {
      applySession(null);
      /*
       * A 401 means the session is gone or expired — clear the stale `loggedIn` flag so the
       * route guards (e.g. /menu) stop treating the user as authenticated. Only on 401: transient
       * failures have the status 0, and clearing on those would log users out on a
       * flaky network.
       */
      if (res?.error?.status === 401) {
        localStorage.removeItem('loggedIn');
      }
      setIsCurrentUserReady(true);
      return res;
    }

    applySession(res.data);
    // The server moves the end of a session with every use, so move this along.
    localStorage.setItem('loggedIn', JSON.stringify(Date.now()));
    setIsCurrentUserReady(true);
    return res;
  }, [applySession]);

  const logIn = async ({ email, password, inviteToken, acceptInvite }: LoginDto): Promise<ApiResult<User>> => {
    const res = await apiAuth.login({ email, password, inviteToken, acceptInvite });
    logResponse('🚪 Logging in', res);
    if (!res?.success) {
      return res;
    }
    localStorage.setItem('loggedIn', JSON.stringify(Date.now()));
    forgetPrivateData();
    await refreshSession();
    return res;
  };

  const signUp = async ({ email, password, name, role }: SignupDto): Promise<ApiResult<SignupPendingData>> => {
    const res = await apiAuth.signup({ email, password, name, role });
    logResponse('🎊 Signing up', res);
    if (!res?.success) {
      return res;
    }
    /*
     * Signup never auto-authenticates a regular account (email confirmation is required first), so
     * don't refresh the session when the response says confirmation is pending — whether the email
     * was sent or failed to send. The server signals this with data.requiresEmailConfirmation.
     */
    if (res.data?.requiresEmailConfirmation) {
      applySession(null);
    } else {
      localStorage.setItem('loggedIn', JSON.stringify(Date.now()));
      await refreshSession();
    }
    return res;
  };

  const logOut = async (): Promise<ApiResult> => {
    const res = await apiAuth.logout();
    logResponse('🔓 Logout', res);
    applySession(null);
    forgetPrivateData();
    localStorage.removeItem('loggedIn');
    return res;
  };

  const createChild = async ({ name }: CreateChildDto): Promise<ApiResult<User>> => {
    const res = await toResult(api.session.createChild.mutate({ name }));
    logResponse('🧒 Create child', res);
    if (!res?.success) {
      return res;
    }
    await refreshSession();
    return res;
  };

  const loginChild = async ({ childId }: LoginChildDto): Promise<ApiResult<User>> => {
    const res = await toResult(api.session.loginChild.mutate({ childId }));
    logResponse('👶 Login as child', res);
    if (!res?.success) {
      return res;
    }
    localStorage.setItem('loggedIn', JSON.stringify(Date.now()));
    forgetPrivateData();
    await refreshSession();
    return res;
  };

  const switchToParent = async (): Promise<ApiResult<User>> => {
    const res = await toResult(api.session.switchToParent.mutate());
    logResponse('🏠 Switch to parent', res);
    if (!res?.success) {
      return res;
    }
    forgetPrivateData();
    await refreshSession();
    return res;
  };

  return {
    currentUser,
    setCurrentUser,
    parentUser,
    actingAsChild,
    isCurrentUserReady,
    setIsCurrentUserReady,
    logIn,
    signUp,
    logOut,
    refreshSession,
    createChild,
    loginChild,
    switchToParent,
  };
};

export default useUser;
