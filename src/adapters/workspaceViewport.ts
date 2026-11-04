/** Keep the workspace's own scrollers bounded inside ported host drawers. */
export const WORKSPACE_HEIGHT_PROPERTY = "--wiw-surface-height";

export interface WorkspaceViewport {
    refresh(): void;
    dispose(): void;
}

/**
 * A host can replace the drawer's fixed height with height:auto (AstraProjecta).
 * Bound our root to the visible intersection of the viewport and clipping ancestors,
 * without depending on a particular extension's classes or changing its layout.
 */
export function installWorkspaceViewport(root: HTMLElement): WorkspaceViewport {
    const view = root.ownerDocument.defaultView ?? window;
    const visual = view.visualViewport;
    let observed: Element[] = [];
    let disposed = false;

    const refresh = (): void => {
        if (disposed) return;
        const own = root.getBoundingClientRect();
        if (own.width === 0) return; // Hidden mode/drawer: measure when shown.
        const viewportTop = visual?.offsetTop ?? 0;
        let top = Math.max(own.top, viewportTop);
        let bottom = viewportTop + (visual?.height ?? view.innerHeight);
        const bounds: Element[] = [root];
        for (let parent = root.parentElement; parent; parent = parent.parentElement) {
            const overflow = view.getComputedStyle(parent).overflowY;
            if (!["auto", "scroll", "hidden", "clip"].includes(overflow)) continue;
            const rect = parent.getBoundingClientRect();
            // ST's transformed document root can have zero height while its
            // fixed-position UI is visible. It must not collapse the workspace.
            if (rect.height <= 0) continue;
            top = Math.max(top, rect.top);
            bottom = Math.min(bottom, rect.bottom);
            bounds.push(parent);
        }
        const height = Math.floor(bottom - top);
        if (height > 0) {
            const value = `${height}px`;
            if (root.style.getPropertyValue(WORKSPACE_HEIGHT_PROPERTY) !== value) {
                root.style.setProperty(WORKSPACE_HEIGHT_PROPERTY, value);
            }
        }
        // The drawer can move into another extension's scroll area after mount.
        if (bounds.length !== observed.length || bounds.some((element, index) => element !== observed[index])) {
            observer?.disconnect();
            bounds.forEach((element) => observer?.observe(element));
            observed = bounds;
        }
    };
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(refresh) : null;
    observer?.observe(root);
    view.addEventListener("resize", refresh);
    visual?.addEventListener("resize", refresh);
    visual?.addEventListener("scroll", refresh);
    return {
        refresh,
        dispose() {
            disposed = true;
            observer?.disconnect();
            view.removeEventListener("resize", refresh);
            visual?.removeEventListener("resize", refresh);
            visual?.removeEventListener("scroll", refresh);
            root.style.removeProperty(WORKSPACE_HEIGHT_PROPERTY);
        },
    };
}
