import Modal from '@/components/Modal/Modal';
import useReturnTo from '@/hooks/use-return-to';
import ForgotPassword from './ForgotPassword';

const ForgotPasswordModal = (): React.JSX.Element => {
  const { closeLink } = useReturnTo();

  return (
    <Modal modalId="forgot-password" label="Reset your password" closeLink={closeLink}>
      <ForgotPassword />
    </Modal>
  );
};

export default ForgotPasswordModal;
