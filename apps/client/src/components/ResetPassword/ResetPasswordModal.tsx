import Modal from '@/components/Modal/Modal';
import useReturnTo from '@/hooks/use-return-to';
import ResetPassword from './ResetPassword';

const ResetPasswordModal = (): React.JSX.Element => {
  const { closeLink } = useReturnTo();

  return (
    <Modal modalId="reset-password" label="Choose a new password" closeLink={closeLink}>
      <ResetPassword />
    </Modal>
  );
};

export default ResetPasswordModal;
