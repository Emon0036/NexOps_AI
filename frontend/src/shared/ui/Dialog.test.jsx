import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Modal } from './Dialog.jsx';
import { Select } from './form.jsx';

test('Escape in an open select list leaves the dialog open; elsewhere it closes the dialog', () => {
  const onClose = vi.fn();
  render(
    <Modal open onClose={onClose} title="Create business">
      <Select aria-label="Category">
        <option>Fashion</option>
        <option>Food</option>
      </Select>
    </Modal>,
  );
  // Browsers that draw the list on the page put focus on an option.
  fireEvent.keyDown(screen.getByRole('option', { name: 'Food' }), { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Category' }), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledOnce();
});
