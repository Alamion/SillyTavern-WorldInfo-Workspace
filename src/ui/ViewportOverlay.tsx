import { useEffect, useRef, type ReactNode } from "react";

/** A modal in the browser's top layer, above ported drawers and their navigation. */
export function ViewportOverlay({
    children,
    label,
    onClose,
}: {
    children: ReactNode;
    label: string;
    onClose(): void;
}): JSX.Element {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, []);
    return (
        <dialog
            ref={ref}
            aria-label={label}
            className="wiw-overlay wiw-overlay-viewport"
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onKeyDown={(event) => {
                if (event.key === "Escape") {
                    // A host drawer may already have prevented the browser's
                    // native cancel action in a document capture listener.
                    event.preventDefault();
                    event.stopPropagation();
                    onClose();
                }
            }}
            onClick={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            {children}
        </dialog>
    );
}
