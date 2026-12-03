import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DrinkOptionGone from '@/components/pdp/DrinkOptionGone';
import { renderWithIntl } from '@/test/render';

const reload = vi.fn();
const original = window.location;

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: original });
  reload.mockReset();
});

describe('DrinkOptionGone', () => {
  it('stays closed for any other add error', () => {
    renderWithIntl(<DrinkOptionGone error="conflict" />);
    expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-open', 'false');
  });

  it('says the milk or flavor ran out; confirming reloads the page', () => {
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, reload } });
    renderWithIntl(<DrinkOptionGone error="drink_option_unavailable" />);
    expect(screen.getByRole('dialog')).toHaveAttribute('data-open', 'true');
    expect(screen.getByTestId('drink-option-gone')).toHaveTextContent('The selected flavor option or milk is not available anymore.');
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
