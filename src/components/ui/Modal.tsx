import { X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { createPortal } from "react-dom";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

interface Props {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width?: "sm" | "md" | "lg" | "xl";
  /** Optional panel that floats to the right of the modal, animating in/out independently. */
  adjacentPanel?: ReactNode;
  /** Extra class on the overlay, e.g. to lift it above another overlay. */
  overlayClassName?: string;
}

const openDialogs: HTMLElement[] = [];
const tabStops = "button, input:not([type=hidden]), select, textarea, a[href], area[href], summary, [tabindex], [contenteditable=true]";

function tabbableElements(dialog: HTMLElement) {
  const elements = Array.from(dialog.querySelectorAll<HTMLElement>(tabStops)).filter(element =>
    element.tabIndex >= 0 && !element.matches(":disabled") && !element.closest("[inert], [hidden]") &&
    (element.checkVisibility?.({ visibilityProperty: true }) ?? true)
  );
  return elements.filter(element => {
    if (!(element instanceof HTMLInputElement) || element.type !== "radio" || !element.name) return true;
    const group = elements.filter((input): input is HTMLInputElement => input instanceof HTMLInputElement &&
      input.type === "radio" && input.name === element.name && input.form === element.form);
    return element === (group.find(input => input.checked) ?? group[0]);
  });
}

export function Modal({ title, open, onClose, children, width = "md", adjacentPanel, overlayClassName }: Props): JSX.Element {
  const titleId = `modal-title-${useId().replace(/:/g, "")}`;
  const wrapper = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const dialog = wrapper.current;
    if (!open || !dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const isTop = () => openDialogs.at(-1) === dialog;
    const focusStart = () => {
      const initial = dialog.querySelector<HTMLElement>("[data-dialog-autofocus]:not(:disabled)");
      (initial ?? closeButton.current ?? dialog).focus({ preventScroll: true });
    };
    const parent = openDialogs.at(-1);
    openDialogs.push(dialog);
    parent?.setAttribute("inert", "");
    dialog.removeAttribute("inert");
    focusStart();

    const containFocus = (event: FocusEvent) => {
      if (isTop() && event.target instanceof Node && !dialog.contains(event.target)) focusStart();
    };
    const onKey = (event: KeyboardEvent) => {
      if (!isTop() || event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close.current();
      } else if (event.key === "Tab") {
        const elements = tabbableElements(dialog);
        const index = elements.findIndex(element => element === document.activeElement);
        if (index < 0 || (event.shiftKey ? index === 0 : index === elements.length - 1)) {
          event.preventDefault();
          const next = event.shiftKey ? elements.at(-1) : elements[0];
          (next ?? dialog).focus();
        }
      }
    };
    document.addEventListener("focusin", containFocus);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("focusin", containFocus);
      document.removeEventListener("keydown", onKey);
      const wasTop = isTop();
      openDialogs.splice(openDialogs.indexOf(dialog), 1);
      dialog.setAttribute("inert", "");
      if (!wasTop) return;
      const parent = openDialogs.at(-1);
      parent?.removeAttribute("inert");
      // React can reapply the exiting dialog's focus while committing this update.
      queueMicrotask(() => {
        if (openDialogs.at(-1) !== parent) return;
        if (previous?.isConnected && (!parent || parent.contains(previous))) previous.focus({ preventScroll: true });
        if (parent && !parent.contains(document.activeElement)) parent.focus({ preventScroll: true });
      });
    };
  }, [open]);

  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          className={`modal-overlay${overlayClassName ? ` ${overlayClassName}` : ""}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
        >
          {/* Wrapper is position:relative — modal stays centered always;
              the side panel hangs off the right side via absolute positioning
              so the main modal NEVER repositions. */}
          <div className="modal-pair-wrapper" ref={wrapper} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
            <motion.div
              className={`modal modal-${width}`}
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.98 }}
              transition={{
                opacity: { duration: 0.2 },
                y:       { type: "spring", stiffness: 300, damping: 28 },
                scale:   { duration: 0.2, ease: [0.16, 1, 0.3, 1] },
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <header className="modal-head">
                <h3 id={titleId}>{title}</h3>
                <button ref={closeButton} className="icon-btn" type="button" onClick={onClose} aria-label="Close">
                  <X size={16} />
                </button>
              </header>
              <div className="modal-body">{children}</div>
            </motion.div>

            {/* Side panel — absolutely positioned to the right of the modal.
                The modal never moves; the panel slides in/out on its own. */}
            <AnimatePresence>
              {adjacentPanel ? (
                <motion.div
                  className="modal-side-panel"
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 18 }}
                  transition={{ type: "spring", stiffness: 220, damping: 30 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {adjacentPanel}
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}
