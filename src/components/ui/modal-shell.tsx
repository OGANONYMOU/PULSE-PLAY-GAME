import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';

/**
 * Drop-in for the hand-rolled `fixed inset-0` modal wrappers: keeps the caller's overlay classes
 * but adds what Radix Dialog gives for free (role=dialog, focus trap + return, Esc, scroll lock, a name).
 * Render it only while the modal is open; clicking the overlay or pressing Esc calls `onClose`.
 */
export function ModalShell({ label, onClose, className, children }: {
  label: string; onClose: () => void; className?: string; children: React.ReactNode;
}): React.ReactElement {
  return (
    <DialogPrimitive.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogPrimitive.Portal>
        {/* Radix sets pointer-events:none on <body>; the overlay must opt back in to receive outside clicks. */}
        <div className={className} style={{ pointerEvents: 'auto' }}>
          <DialogPrimitive.Content aria-describedby={undefined} className="contents">
            <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
            {children}
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
