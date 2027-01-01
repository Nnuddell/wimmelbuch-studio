/**
 * Einheitliches In-App-Bestätigungs-Modal (#confirm-modal) über overlay-manager.js.
 * Ersetzt window.confirm() Vollbild-, Escape- und Android-Back-sicher.
 */

export function createConfirmModalController({
  modalEl = null,
  overlays = null,
  onStateChange = null
} = {}) {
  const cardEl = modalEl?.querySelector?.('.confirm-modal-card') || null;
  const eyebrowEl = modalEl?.querySelector?.('#confirm-modal-eyebrow') || null;
  const titleEl = modalEl?.querySelector?.('#confirm-modal-title') || null;
  const messageEl = modalEl?.querySelector?.('#confirm-modal-message') || null;
  const okBtn = modalEl?.querySelector?.('#btn-confirm-ok') || null;
  const cancelBtn = modalEl?.querySelector?.('#btn-confirm-cancel') || null;
  const closeBtn = modalEl?.querySelector?.('#btn-confirm-close') || null;

  let open = false;
  let pendingResolve = null;

  function applyContent({
    eyebrow = '⚠️ Bestätigung',
    title = 'Wirklich ausführen?',
    message = '',
    confirmLabel = 'Bestätigen',
    cancelLabel = 'Abbrechen',
    danger = false
  }) {
    if (eyebrowEl) eyebrowEl.textContent = eyebrow;
    if (titleEl) titleEl.textContent = title;
    if (messageEl) messageEl.textContent = message;
    if (okBtn) {
      okBtn.textContent = confirmLabel;
      okBtn.classList.toggle('is-danger', Boolean(danger));
    }
    if (cancelBtn) cancelBtn.textContent = cancelLabel;
    cardEl?.classList?.toggle('is-danger', Boolean(danger));
  }

  function settle(result, { fromHistory = false, viaOverlayClose = false } = {}) {
    if (!open && !pendingResolve) return false;
    const resolve = pendingResolve;
    pendingResolve = null;
    open = false;
    modalEl?.classList?.add('hidden');
    if (!viaOverlayClose && overlays?.isOpen?.('confirm-modal')) {
      overlays.closeOverlay('confirm-modal', { fromHistory, invokeOnClose: false });
    }
    onStateChange?.(false);
    if (typeof resolve === 'function') resolve(Boolean(result));
    return true;
  }

  function confirmAction(opts = {}) {
    if (!modalEl) return Promise.resolve(false);
    if (pendingResolve) {
      settle(false, { viaOverlayClose: true });
    }
    applyContent(opts);
    return new Promise((resolve) => {
      pendingResolve = resolve;
      open = true;
      modalEl.classList.remove('hidden');
      onStateChange?.(true);

      const overlayOpts = {
        element: modalEl,
        autoFocus: true,
        onClose: () => {
          settle(false, { viaOverlayClose: true });
        }
      };
      const fromOverlayId = opts.fromOverlayId || '';
      if (fromOverlayId && overlays?.isOpen?.(fromOverlayId)) {
        overlays.transitionOverlay(fromOverlayId, 'confirm-modal', overlayOpts);
      } else {
        overlays?.openOverlay?.('confirm-modal', overlayOpts);
      }
    });
  }

  function cancelFromHistory() {
    return settle(false, { fromHistory: true });
  }

  const onOkClick = (e) => {
    e?.stopPropagation?.();
    settle(true);
  };
  const onCancelClick = (e) => {
    e?.stopPropagation?.();
    settle(false);
  };
  const onBackdropClick = (e) => {
    if (e?.target === modalEl) settle(false);
  };

  okBtn?.addEventListener?.('click', onOkClick);
  cancelBtn?.addEventListener?.('click', onCancelClick);
  closeBtn?.addEventListener?.('click', onCancelClick);
  modalEl?.addEventListener?.('click', onBackdropClick);

  function dispose() {
    okBtn?.removeEventListener?.('click', onOkClick);
    cancelBtn?.removeEventListener?.('click', onCancelClick);
    closeBtn?.removeEventListener?.('click', onCancelClick);
    modalEl?.removeEventListener?.('click', onBackdropClick);
    if (open || pendingResolve) {
      settle(false, { fromHistory: true });
    }
  }

  return {
    confirmAction,
    cancelFromHistory,
    isOpen: () => open,
    dispose
  };
}
