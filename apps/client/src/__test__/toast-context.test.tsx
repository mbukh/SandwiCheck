import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider, useToast } from '@/context/ToastContext';

const Harness = (): React.JSX.Element => {
  const { showToast } = useToast();
  return <button onClick={() => showToast('Same message')}>fire</button>;
};

const LeavingPage = (): React.JSX.Element => {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <>
      {isOpen && <Harness />}
      <button onClick={() => setIsOpen(false)}>leave</button>
    </>
  );
};

describe('useToast', () => {
  it('gives identical messages distinct keys so dismissing one keeps the other', () => {
    render(<Harness />, { wrapper: ToastProvider });
    const fire = screen.getByText('fire');

    // Two identical messages — under the old `message + Date.now()` scheme these could share a key.
    fireEvent.click(fire);
    fireEvent.click(fire);
    expect(screen.getAllByText('Same message')).toHaveLength(2);

    // Dismiss the first toast; with collision-free keys only it is removed, the second survives.
    const firstClose = screen.getAllByRole('button', { name: 'Dismiss' })[0];
    if (!firstClose) throw new Error('expected a toast close button');
    fireEvent.click(firstClose);
    expect(screen.getAllByText('Same message')).toHaveLength(1);
  });

  it('tells a problem from good news', () => {
    const TwoKinds = (): React.JSX.Element => {
      const { showToast, showError } = useToast();
      return (
        <>
          <button onClick={() => showToast('Diet saved.')}>save</button>
          <button onClick={() => showError('No connection.')}>fail</button>
        </>
      );
    };
    render(<TwoKinds />, { wrapper: ToastProvider });

    fireEvent.click(screen.getByText('save'));
    expect(screen.getByRole('status')).toHaveTextContent(/^Diet saved\.$/);

    fireEvent.click(screen.getByText('fail'));
    expect(screen.getByRole('status')).toHaveTextContent('Diet saved.Error:No connection.');
  });

  it('keeps a message on screen after the page that raised it is gone', () => {
    render(<LeavingPage />, { wrapper: ToastProvider });

    fireEvent.click(screen.getByText('fire'));
    fireEvent.click(screen.getByText('leave'));

    expect(screen.queryByText('fire')).not.toBeInTheDocument();
    expect(screen.getByText('Same message')).toBeInTheDocument();
  });
});
