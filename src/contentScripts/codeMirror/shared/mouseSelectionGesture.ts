import { StateEffect, type EditorSelection } from '@codemirror/state';
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';

const PRIMARY_MOUSE_BUTTON = 0;
const NO_MOUSE_BUTTONS = 0;

/** Dispatched once a mouse gesture has finished, so decorations frozen during it can refresh. */
const mouseSelectionGestureEndEffect = StateEffect.define();

/**
 * Tracks primary-button mouse gestures in the editor, mirroring Joplin's Markdown live preview:
 * decorations that reveal source syntax near the cursor keep the selection from before the
 * gesture until the mouse is released, so the line does not change under the pointer mid-click
 * or mid-drag.
 *
 * Decoration plugins read the selection through {@link getRevealSelection} and refresh when
 * {@link endsMouseSelectionGesture} reports that the gesture has ended. Include this plugin before
 * them, so a gesture cancelled by an update is already cleared when they handle the same update.
 */
export const mouseSelectionGesture = ViewPlugin.fromClass(
    class {
        public initialSelection: EditorSelection | null = null;
        private pendingFrame: number | null = null;

        public constructor(private readonly view: EditorView) {
            const ownerDocument = view.dom.ownerDocument;
            view.dom.addEventListener('mousedown', this.onMouseDown, true);
            ownerDocument.addEventListener('mouseup', this.onMouseUp);
            // A drag-and-drop or a focus change can swallow the mouseup.
            ownerDocument.addEventListener('dragend', this.finishGesture);
            ownerDocument.addEventListener('mousemove', this.onMouseMove);
            ownerDocument.defaultView?.addEventListener('blur', this.finishGesture);
        }

        public update(update: ViewUpdate): void {
            if (!this.initialSelection) {
                return;
            }

            const isPointerSelection = update.transactions.some((transaction) =>
                transaction.isUserEvent('select.pointer')
            );
            // Positions in the snapshot are only valid for an unchanged document, and a selection
            // changed by other means (such as the keyboard) should be shown as it is.
            if (update.docChanged || (update.selectionSet && !isPointerSelection)) {
                this.cancelGesture();
            }
        }

        public destroy(): void {
            const ownerDocument = this.view.dom.ownerDocument;
            this.cancelGesture();
            this.view.dom.removeEventListener('mousedown', this.onMouseDown, true);
            ownerDocument.removeEventListener('mouseup', this.onMouseUp);
            ownerDocument.removeEventListener('dragend', this.finishGesture);
            ownerDocument.removeEventListener('mousemove', this.onMouseMove);
            ownerDocument.defaultView?.removeEventListener('blur', this.finishGesture);
        }

        private readonly onMouseDown = (event: MouseEvent): void => {
            if (event.button !== PRIMARY_MOUSE_BUTTON) {
                return;
            }

            this.cancelGesture();
            this.initialSelection = this.view.state.selection;
        };

        private readonly onMouseUp = (event: MouseEvent): void => {
            if (event.button === PRIMARY_MOUSE_BUTTON) {
                this.finishGesture();
            }
        };

        private readonly onMouseMove = (event: MouseEvent): void => {
            if (event.buttons === NO_MOUSE_BUTTONS) {
                this.finishGesture();
            }
        };

        private readonly finishGesture = (): void => {
            if (!this.initialSelection || this.pendingFrame !== null) {
                return;
            }

            // Wait until CodeMirror has handled the mouseup itself before revealing syntax.
            this.pendingFrame = requestAnimationFrame(() => {
                this.pendingFrame = null;
                this.initialSelection = null;
                this.view.dispatch({ effects: mouseSelectionGestureEndEffect.of(null) });
            });
        };

        private cancelGesture(): void {
            this.initialSelection = null;
            if (this.pendingFrame !== null) {
                cancelAnimationFrame(this.pendingFrame);
                this.pendingFrame = null;
            }
        }
    }
);

/**
 * The selection that decides which syntax is revealed. During a mouse gesture this is the
 * selection from before it, so syntax is only revealed once the mouse is released.
 */
export function getRevealSelection(view: EditorView): EditorSelection {
    return view.plugin(mouseSelectionGesture)?.initialSelection ?? view.state.selection;
}

/** Whether the update ends a mouse gesture, after which frozen decorations should refresh. */
export function endsMouseSelectionGesture(update: ViewUpdate): boolean {
    return update.transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(mouseSelectionGestureEndEffect))
    );
}
