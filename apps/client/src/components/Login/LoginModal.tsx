import Modal from '@/components/Modal/Modal';
import useReturnTo from '@/hooks/use-return-to';
import Login from './Login';

const LoginModal = (): React.JSX.Element => {
  const { closeLink } = useReturnTo();

  return (
    <Modal modalId="login" label="Log in" closeLink={closeLink}>
      <Login />
    </Modal>
  );
};

export default LoginModal;
