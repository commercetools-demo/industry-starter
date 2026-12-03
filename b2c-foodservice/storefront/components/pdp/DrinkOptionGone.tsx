'use client';

import { useTranslations } from 'next-intl';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';

/** The add-to-bag error code for a ready-made coffee whose chosen modifier or pod flavor ran out (server check in `addLine`). */
export const DRINK_OPTION_GONE = 'drink_option_unavailable';

/**
 * Ready-made coffee: a chosen milk or flavor ran out between the page load and the add. The dialog says so; confirming (or
 * closing it) reloads the page, which drops the chosen options and shows only the options still in stock.
 */
export default function DrinkOptionGone({ error }: { error: string | null }) {
  const t = useTranslations('pdp.optionGone');
  const reload = () => window.location.reload();
  return (
    <Modal open={error === DRINK_OPTION_GONE} onClose={reload} title={t('title')}>
      <p className="m-0 text-[15px] text-ink-2" data-testid="drink-option-gone">{t('body')}</p>
      <div className="mt-5 flex justify-end">
        <Button variant="accent" onClick={reload}>{t('confirm')}</Button>
      </div>
    </Modal>
  );
}
