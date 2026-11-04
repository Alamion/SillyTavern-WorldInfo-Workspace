// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    installWorkspaceViewport,
    WORKSPACE_HEIGHT_PROPERTY,
    type WorkspaceViewport,
} from "../../src/adapters/workspaceViewport";

let viewport: WorkspaceViewport | undefined;
let root: HTMLElement;
let clip: HTMLElement;
let visual: EventTarget & { height: number; offsetTop: number };
let resize: () => void;
const observed = new Set<Element>();
const rect = (top: number, height: number, width = 393): DOMRect => new DOMRect(0, top, width, height);

beforeEach(() => {
    document.body.innerHTML = '<div id="clip" style="overflow-y:scroll"><div><div id="root"></div></div></div>';
    clip = document.getElementById("clip")!;
    root = document.getElementById("root")!;
    vi.spyOn(root, "getBoundingClientRect").mockReturnValue(rect(70, 700000));
    vi.spyOn(clip, "getBoundingClientRect").mockReturnValue(rect(58, 570));
    visual = Object.assign(new EventTarget(), { height: 737, offsetTop: 0 });
    vi.stubGlobal("visualViewport", visual);
    observed.clear();
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(callback: () => void) {
                resize = callback;
            }
            observe(element: Element): void {
                observed.add(element);
            }
            disconnect(): void {
                observed.clear();
            }
        },
    );
    viewport = installWorkspaceViewport(root);
});
afterEach(() => {
    viewport?.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
    document.body.style.cssText = "";
});

describe("workspace scroll bounds in ported drawers", () => {
    it("uses the host viewport, not a content-sized drawer or tree", () => {
        viewport!.refresh();
        expect(root.style.getPropertyValue(WORKSPACE_HEIGHT_PROPERTY)).toBe("558px");
        expect(observed.has(clip)).toBe(true);
    });
    it("recomputes on keyboard resize and restores the full visible height", () => {
        viewport!.refresh();
        visual.height = 350;
        visual.dispatchEvent(new Event("resize"));
        expect(root.style.getPropertyValue(WORKSPACE_HEIGHT_PROPERTY)).toBe("280px");
        visual.height = 737;
        visual.dispatchEvent(new Event("resize"));
        expect(root.style.getPropertyValue(WORKSPACE_HEIGHT_PROPERTY)).toBe("558px");
    });
    it("does not loop style mutations when the observer reports unchanged bounds", () => {
        const write = vi.spyOn(root.style, "setProperty");
        viewport!.refresh();
        resize();
        resize();
        expect(write).toHaveBeenCalledTimes(1);
    });
    it("ignores hidden roots and zero-height transformed document containers", () => {
        document.body.style.overflowY = "hidden";
        vi.spyOn(document.body, "getBoundingClientRect").mockReturnValue(rect(0, 0));
        vi.mocked(root.getBoundingClientRect).mockReturnValueOnce(rect(0, 0, 0));
        viewport!.refresh();
        expect(root.style.getPropertyValue(WORKSPACE_HEIGHT_PROPERTY)).toBe("");
        viewport!.refresh();
        expect(root.style.getPropertyValue(WORKSPACE_HEIGHT_PROPERTY)).toBe("558px");
    });
    it("follows the drawer when another host reparents it", () => {
        viewport!.refresh();
        const second = document.createElement("div");
        second.style.overflowY = "auto";
        vi.spyOn(second, "getBoundingClientRect").mockReturnValue(rect(50, 400));
        document.body.appendChild(second);
        second.appendChild(root);
        viewport!.refresh();
        expect(root.style.getPropertyValue(WORKSPACE_HEIGHT_PROPERTY)).toBe("380px");
        expect(observed.has(second)).toBe(true);
        expect(observed.has(clip)).toBe(false);
    });
    it("disconnects and stops changing sizes after disposal", () => {
        viewport!.refresh();
        viewport!.dispose();
        visual.height = 350;
        visual.dispatchEvent(new Event("resize"));
        resize();
        expect(observed.size).toBe(0);
        expect(root.style.getPropertyValue(WORKSPACE_HEIGHT_PROPERTY)).toBe("");
    });
});
