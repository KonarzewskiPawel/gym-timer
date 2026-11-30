import { h, uid } from './dom';

/** In-page modal confirmation (never window.confirm). Escape or a backdrop tap = cancel. */

export interface ConfirmDialog {
  ask(options: { title: string; confirmLabel: string; cancelLabel: string }): Promise<boolean>;
  dismiss(): void;
  readonly open: boolean;
}

export function createConfirmDialog(host: HTMLElement): ConfirmDialog {
  const titleId = uid('confirm');
  const title = h('h2', { class: 'dialog__title', id: titleId });
  const cancelButton = h('button', { type: 'button', class: 'btn btn--secondary' });
  const confirmButton = h('button', { type: 'button', class: 'btn btn--danger' });
  const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': titleId }, [
    h('div', { class: 'dialog__body' }, [
      title,
      h('div', { class: 'dialog__actions' }, [cancelButton, confirmButton]),
    ]),
  ]);
  host.append(dialog);

  let resolve: ((confirmed: boolean) => void) | null = null;
  let pending: Promise<boolean> | null = null;

  const settle = (confirmed: boolean): void => {
    if (dialog.open) dialog.close();
    const done = resolve;
    resolve = null;
    pending = null;
    done?.(confirmed);
  };

  cancelButton.addEventListener('click', () => settle(false));
  confirmButton.addEventListener('click', () => settle(true));
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    settle(false);
  });
  dialog.addEventListener('close', () => settle(false));
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) settle(false);
  });

  return {
    ask(options) {
      if (pending) return pending;
      title.textContent = options.title;
      cancelButton.textContent = options.cancelLabel;
      confirmButton.textContent = options.confirmLabel;
      pending = new Promise<boolean>((r) => {
        resolve = r;
      });
      dialog.showModal();
      cancelButton.focus();
      return pending;
    },
    dismiss() {
      settle(false);
    },
    get open() {
      return dialog.open;
    },
  };
}
