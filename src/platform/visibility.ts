/** Wires `visibilitychange`. Returns an unsubscribe function. */
export function onVisibilityChange(
  doc: Document,
  handlers: { onVisible?: () => void; onHidden?: () => void },
): () => void {
  const listener = (): void => {
    if (doc.visibilityState === 'visible') handlers.onVisible?.();
    else handlers.onHidden?.();
  };
  doc.addEventListener('visibilitychange', listener);
  return () => doc.removeEventListener('visibilitychange', listener);
}

export function isDocumentVisible(doc: Document): boolean {
  return doc.visibilityState === 'visible';
}
