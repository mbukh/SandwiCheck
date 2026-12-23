import Modal from '@/components/Modal/Modal';
import useReturnTo from '@/hooks/use-return-to';
import Signup from './Signup';

interface SignupModalProps {
  onClose?: () => void;
  closeLink?: string;
}

const SignupModal = ({ onClose, closeLink }: SignupModalProps): React.JSX.Element => {
  const returnTo = useReturnTo();

  return (
    <Modal modalId="signup" label="Sign up" onClose={onClose} closeLink={closeLink ?? returnTo.closeLink}>
      <Signup />
    </Modal>
  );
};

export default SignupModal;
