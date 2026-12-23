import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import { useToast } from '@/context/ToastContext';

/** Leaves the child's account and returns to the parent's family page. */
const useSwitchToParent = (): { isSwitching: boolean; returnToParent: () => Promise<void> } => {
  const { switchToParent } = useAuthGlobalContext();
  const { showToast, showError } = useToast();
  const navigate = useNavigate();
  const [isSwitching, setIsSwitching] = useState(false);

  const returnToParent = async (): Promise<void> => {
    if (isSwitching) return;
    setIsSwitching(true);
    const res = await switchToParent();
    setIsSwitching(false);
    if (!res.success) {
      showError(res.error?.message || 'Unable to switch back right now.');
      return;
    }
    showToast(`Back as ${res.data?.name || 'parent'}.`);
    navigate({ to: ROUTE_PATHS.FAMILY });
  };

  return { isSwitching, returnToParent };
};

export default useSwitchToParent;
