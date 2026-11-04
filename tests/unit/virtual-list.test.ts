// @vitest-environment jsdom
import { act, createElement, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VirtualList } from "../../src/ui/VirtualList";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.unstubAllGlobals());

describe("VirtualList first paint", () => {
    it("never mounts the entire large library before measuring the scroll window", () => {
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe(): void {}
                disconnect(): void {}
            },
        );
        const container = document.createElement("div");
        document.body.appendChild(container);
        const root = createRoot(container);
        const items = Array.from({ length: 10000 }, (_, index) => index);
        let firstPaintRows = 0;
        function Harness(): JSX.Element {
            const ref = useRef<HTMLDivElement>(null);
            useLayoutEffect(() => {
                firstPaintRows = container.querySelectorAll("[data-vrow]").length;
            }, []);
            return createElement(
                "div",
                { ref },
                createElement(VirtualList<number>, {
                    items,
                    scrollRef: ref,
                    keyOf: (item) => String(item),
                    renderItem: (item) => createElement("div", { "data-vrow": "", key: item }, String(item)),
                }),
            );
        }
        try {
            act(() => root.render(createElement(Harness)));
            expect(firstPaintRows).toBeGreaterThan(0);
            expect(firstPaintRows).toBeLessThan(100);
        } finally {
            act(() => root.unmount());
            container.remove();
        }
    });
});
