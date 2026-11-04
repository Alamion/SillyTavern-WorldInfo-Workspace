import { useEffect, useSyncExternalStore } from "react";
import type { LorebookRenameDraft } from "../core/books/renameDraft";

/** Confirm on blur/Enter; the Workspace owns the draft across item changes. */
export function LorebookNameField({ name, draft }: { name: string; draft: LorebookRenameDraft }): JSX.Element {
    const state = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
    useEffect(() => draft.setName(name), [draft, name]);
    useEffect(() => () => draft.leave(), [draft]);
    return (
        <label className="wiw-field wiw-field-wide">
            <span className="wiw-field-label">Lorebook</span>
            <input
                type="text"
                aria-label="Lorebook"
                aria-invalid={state.error !== ""}
                title="Name of the lorebook linked to this folder"
                value={state.value}
                disabled={state.busy}
                onChange={(event) => draft.edit(event.target.value)}
                onBlur={() => void draft.confirm()}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        void draft.confirm();
                    }
                }}
            />
            {state.busy && (
                <span className="wiw-membership-line" role="status">
                    Renaming…
                </span>
            )}
            {state.error && (
                <span className="wiw-field-error" role="alert">
                    {state.error}
                </span>
            )}
            {state.warning && (
                <span className="wiw-membership-line" role="status">
                    {state.warning}
                </span>
            )}
        </label>
    );
}
