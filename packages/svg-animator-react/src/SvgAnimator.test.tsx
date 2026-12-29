/*---------------------------------------------------------------------------------------
 * Copyright (c) Pixodesk LTD.
 * Licensed under the MIT License. See the LICENSE file in the project root for details.
 *---------------------------------------------------------------------------------------*/

import { createSvgAnimationPlayer, PxDocument, type PxNode } from '@pixodesk/svg-animator-web';
import { PxDiagnosticCode } from '@pixodesk/svg-animator-core';
import { cleanup, render } from "@testing-library/react";
import { createRef, useRef, type JSX } from "react";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import type { PxAnimationPlayerHandle } from '@pixodesk/svg-animator-core';
import SvgAnimationPlayer, { REACT_CAMEL_CASED_SVG_ATTRS } from './SvgAnimator';


describe("SvgAnimationPlayer (React)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        // Drain any pending requestAnimationFrame before uninstalling fake
        // timers — a rAF left pending at vi.useRealTimers() permanently breaks
        // rAF faking for all subsequent tests in the file (vitest/sinon/jsdom
        // quirk). Defensive: the engine cancels its own frames on
        // pause/finish/destroy, but a frame scheduled between the last
        // assertion and cleanup would still be in flight.
        vi.advanceTimersByTime(32);
        cleanup();
        vi.useRealTimers();
    });

    // -- 1. Rendering ---------------------------------------------------------

    describe("rendering", () => {
        it("renders the SVG tag tree with attributes", () => {
            const { container } = render(<SvgAnimationPlayer document={getTreeJson()} />);

            const svg = container.querySelector("svg");
            expect(svg).not.toBeNull();
            expect(svg?.getAttribute("viewBox")).toBe("0 0 400 400");
            expect(svg?.getAttribute("fill")).toBe("none");

            const ellipse = svg?.querySelector("ellipse");
            expect(ellipse).not.toBeNull();
            expect(ellipse?.parentElement).toBe(svg);
            expect(ellipse?.getAttribute("rx")).toBe("50");
            expect(ellipse?.getAttribute("fill")).toBe("#0087ff");
            expect(ellipse?.getAttribute("transform")).toBe("translate(200,100)");

            // Nested structure survives: svg > g > rect
            const rect = svg?.querySelector("g > rect");
            expect(rect).not.toBeNull();
            expect(rect?.getAttribute("width")).toBe("40");
            expect(rect?.getAttribute("height")).toBe("30");
        });

        it("renders text content — a leaf <text> and its <tspan> children carry `textContent`", () => {
            const { container } = render(<SvgAnimationPlayer document={getTextJson()} />);

            const [leaf, spans] = Array.from(container.querySelectorAll("svg > text"));
            expect(leaf?.textContent).toBe("Leaf");
            expect(spans?.querySelectorAll("tspan")).toHaveLength(2);
            expect(spans?.textContent).toBe("Hello World");
            // content, never an attribute
            expect(container.querySelector("[textcontent]")).toBeNull();
        });

        it("a node with child nodes renders its children, not its own `textContent` too", () => {
            const { container } = render(<SvgAnimationPlayer document={getTextJson()} />);

            // the line <tspan> carries BOTH its folded text and the styled child span
            expect(container.querySelector("tspan > tspan")?.parentElement?.textContent).toBe("Hi");
        });

        it("regenerates ids (rendered id differs from doc id)", () => {
            const doc = getTreeJson();
            const { container } = render(<SvgAnimationPlayer document={doc} />);

            const svg = container.querySelector("svg");
            const renderedRootId = svg?.getAttribute("id");
            expect(renderedRootId).toBeTruthy();
            expect(renderedRootId).not.toBe(doc.id);

            const ellipse = svg?.querySelector("ellipse");
            const renderedEllipseId = ellipse?.getAttribute("id");
            expect(renderedEllipseId).toBeTruthy();
            const sourceEllipse = doc.children?.[0];
            if (!sourceEllipse) throw new Error('the fixture has no ellipse');
            expect(renderedEllipseId).not.toBe(sourceEllipse.id);
        });

        it("applies a node's inline `style` — `display: none` hides the element, like the web player", () => {
            const doc: PxDocument = {
                type: 'svg', viewBox: '0 0 2880 1800',
                children: [
                    { type: 'ellipse', fill: '#ff0000', rx: 197.5, ry: 206.5 },
                    { type: 'ellipse', fill: '#007fff', rx: 200, ry: 202.5, style: { display: 'none' } },
                ],
            };
            const { container } = render(<SvgAnimationPlayer document={doc} />);

            const [visible, hidden] = Array.from(container.querySelectorAll("ellipse")) as Array<SVGElement>;
            expect(visible.style.display).toBe("");
            expect(hidden.style.display).toBe("none");
        });

        it("merges the root node's inline `style` with the component's `style` prop (the prop wins)", () => {
            const doc: PxDocument = { type: 'svg', viewBox: '0 0 100 100', style: { display: 'block', opacity: '0.5' }, children: [] };
            const { container } = render(<SvgAnimationPlayer document={doc} style={{ opacity: 1 }} />);

            const svg = container.querySelector("svg") as SVGSVGElement;
            expect(svg.style.display).toBe("block");
            expect(svg.style.opacity).toBe("1");
        });

        // since 1.26 no control prop plays the file as saved (this one starts on load); the still is `showAsStatic`
        it("is static with showAsStatic (does not auto-play or auto-finish)", () => {
            const onPlaybackStart = vi.fn();
            const onPlaybackFinish = vi.fn();
            render(<SvgAnimationPlayer document={getTestJson()} showAsStatic onPlaybackStart={onPlaybackStart} onPlaybackFinish={onPlaybackFinish} />);

            const ellipse = document.querySelector("ellipse");
            expect(ellipse?.getAttribute("transform")).toBe("translate(200,100)");

            vi.advanceTimersByTime(300); // well past the 128ms duration

            expect(ellipse?.getAttribute("transform")).toBe("translate(200,100)");
            expect(onPlaybackStart).not.toHaveBeenCalled();
            expect(onPlaybackFinish).not.toHaveBeenCalled();
        });
    });

    // -- 2. Animation smoke ----------------------------------------------------

    describe("animation", () => {
        it("renders and animates as the file says (no control prop)", () => {
            render(<SvgAnimationPlayer document={getTestJson()} />);

            const ellipse = document.querySelector("ellipse");
            expect(ellipse).not.toBeNull();
            expect(ellipse?.getAttribute("transform")).toMatch("translate(200,100)");

            // Trigger frame halfway through animation
            vi.advanceTimersByTime(64);
            expect(ellipse?.getAttribute("transform")).toMatch("translate(200,150)");

            // Trigger frame end of animation
            vi.advanceTimersByTime(64);
            expect(ellipse?.getAttribute("transform")).toMatch("translate(200,200)");
        });
    });

    // -- 2b. Control-mode precedence (API review §1) ---------------------------

    describe("control-mode precedence", () => {
        it("the file's triggers still start when an apiRef is passed — a handle is not a mode", () => {
            // The §1 bug: passing `apiRef` forced start:'manual', so this
            // never moved on its own and the file's triggers were silently dead.
            const apiRef = createRef<PxAnimationPlayerHandle>();
            render(<SvgAnimationPlayer document={getTestJson()} playerRef={apiRef} />);

            const ellipse = document.querySelector("ellipse");
            expect(ellipse?.getAttribute("transform")).toMatch("translate(200,100)");

            vi.advanceTimersByTime(64);
            expect(ellipse?.getAttribute("transform")).toMatch("translate(200,150)");

            // ...and the handle is still live in the same mode.
            expect(apiRef.current).not.toBeNull();
            const api = apiRef.current;
            assert(api, "apiRef.current is set after render");
            expect(api.timeline.isPlaying()).toBe(true);
        });

        it("warns when two control tiers are set, naming both and the winner", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => { });
            // @ts-expect-error — two control families at once, as a JavaScript caller may mix them (PX1501)
            render(<SvgAnimationPlayer document={getTestJson()} showAtProgress={0.5} actions={[{ name: 'flow.start', triggers: [{ event: 'load' }] }]} />);

            const said = warn.mock.calls.map(c => c.map(String).join(" ")).join("\n");
            expect(said).toContain("PX" + PxDiagnosticCode.controlPropsConflict);
            expect(said).toContain("showAtProgress/showAtTime");
            expect(said).toContain("actions");
            expect(said).toContain("ignored");
            warn.mockRestore();
        });

        it("says nothing when only one tier is used", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => { });
            render(<SvgAnimationPlayer document={getTestJson()} />);

            expect(warn).not.toHaveBeenCalled();
            warn.mockRestore();
        });
    });

    // -- 2b′. Declarative play / pause (API review §8) -------------------------

    describe("declarative playback (§10, D5) — play plays it; HOW it moves is the timeline's actions", () => {
        // ONE document object across renders in each test: a fresh one would change the `doc`
        // identity, remount the animator, and let a remount satisfy these by accident.

        it("play={false} returns to the START pose — never to the end (review §8 held)", () => {
            const onPlaybackStop = vi.fn();
            const onPlaybackFinish = vi.fn();
            const apiRef = createRef<PxAnimationPlayerHandle>();
            const doc = getTestJson1000();
            const { rerender } = render(
                <SvgAnimationPlayer document={doc} playback="on" playerRef={apiRef} onPlaybackStop={onPlaybackStop} onPlaybackFinish={onPlaybackFinish} />);
            vi.advanceTimersByTime(200);

            rerender(<SvgAnimationPlayer document={doc} playback="off" playerRef={apiRef} onPlaybackStop={onPlaybackStop} onPlaybackFinish={onPlaybackFinish} />);

            expect(onPlaybackStop).toHaveBeenCalledTimes(1);           // the stop action ran…
            expect(apiRef.current?.timeline.getCurrentTime()).toBe(0);  // …the default `jumpToStart`: snapped back
            expect(onPlaybackFinish).not.toHaveBeenCalled();           // this used to be finish()
        });

        it("a MOUNT with play={false} does nothing — no stop action on a player that never started", () => {
            const onPlaybackStop = vi.fn();
            render(<SvgAnimationPlayer document={getTestJson1000()} playback="off" onPlaybackStop={onPlaybackStop} />);
            vi.advanceTimersByTime(100);
            expect(onPlaybackStop).not.toHaveBeenCalled();
        });

        it("a mount with play PLAYS — a one-shot runs to its end and rests there (the pose without motion is showAtProgress)", () => {
            const onPlaybackStart = vi.fn();
            const apiRef = createRef<PxAnimationPlayerHandle>();
            render(<SvgAnimationPlayer document={getTestJson1000()} playback="on" playerRef={apiRef} onPlaybackStart={onPlaybackStart} />);
            vi.advanceTimersByTime(32);
            expect(onPlaybackStart).toHaveBeenCalledTimes(1);
            expect(apiRef.current?.timeline.isPlaying()).toBe(true);
            vi.advanceTimersByTime(1100);
            expect(apiRef.current?.timeline.isPlaying()).toBe(false);
            expect(apiRef.current?.timeline.getCurrentTime()).toBe(1000);
        });

        it("an animateToStart stop (timelineOptions.whenStopped): the off TRAVELS back from the current frame (the hover toggle)", () => {
            const onPlaybackStart = vi.fn();
            const apiRef = createRef<PxAnimationPlayerHandle>();
            const doc = getTestJson1000();
            // 1.29: the stop behaviour is the timeline's `whenStopped` (was the `actions` prop's `flow.stop` block)
            const back = { whenStopped: 'animateToStart' } as const;
            const { rerender } = render(
                <SvgAnimationPlayer document={doc} playback="off" timelineOptions={back} playerRef={apiRef} onPlaybackStart={onPlaybackStart} />);
            rerender(<SvgAnimationPlayer document={doc} playback="on" timelineOptions={back} playerRef={apiRef} onPlaybackStart={onPlaybackStart} />);
            vi.advanceTimersByTime(400);

            rerender(<SvgAnimationPlayer document={doc} playback="off" timelineOptions={back} playerRef={apiRef} onPlaybackStart={onPlaybackStart} />);
            vi.advanceTimersByTime(32);

            expect(apiRef.current?.timeline.getCurrentTime() ?? 0).toBeGreaterThan(0);   // no snap — it turns around
            expect(apiRef.current?.timeline.getState()).toBe('returning');           // the return leg: no playback, still moving
            expect(apiRef.current?.timeline.isActive()).toBe(false);
            expect(apiRef.current?.timeline.isPlaying()).toBe(false);   // travelling back is not playing — only the picture moves (1.26)
            vi.advanceTimersByTime(2000);
            expect(apiRef.current?.timeline.getCurrentTime()).toBe(0);  // arrived at the start pose
            expect(apiRef.current?.timeline.getState()).toBe('off');
        });

        it("pause freezes IN PLACE and resumes — never stops", () => {
            const onPlaybackStop = vi.fn();
            const apiRef = createRef<PxAnimationPlayerHandle>();
            const doc = getTestJson1000();
            const { rerender } = render(
                <SvgAnimationPlayer document={doc} playback="off" playerRef={apiRef} onPlaybackStop={onPlaybackStop} />);
            rerender(<SvgAnimationPlayer document={doc} playback="on" playerRef={apiRef} onPlaybackStop={onPlaybackStop} />);
            vi.advanceTimersByTime(300);

            rerender(<SvgAnimationPlayer document={doc} playback="paused" playerRef={apiRef} onPlaybackStop={onPlaybackStop} />);
            const frozenAt = apiRef.current?.timeline.getCurrentTime() ?? 0;
            vi.advanceTimersByTime(300);
            expect(apiRef.current?.timeline.getCurrentTime()).toBe(frozenAt);

            rerender(<SvgAnimationPlayer document={doc} playback="on" playerRef={apiRef} onPlaybackStop={onPlaybackStop} />);
            vi.advanceTimersByTime(100);
            expect((apiRef.current?.timeline.getCurrentTime() ?? 0)).toBeGreaterThan(frozenAt);
            expect(onPlaybackStop).not.toHaveBeenCalled();
        });

        it("loop world: a stop that animates to the end finishes the pass first, then finish (jumpToStart) rests it", () => {
            const apiRef = createRef<PxAnimationPlayerHandle>();
            const doc = getTestJson1000();
            // 1.29: `whenStopped` sits on the timeline options (was the `actions` prop's `flow.stop` block)
            const loop = { iterations: 'infinite', whenFinished: 'jumpToStart', whenStopped: 'animateToEnd' } as const;
            const { rerender } = render(
                <SvgAnimationPlayer document={doc} timelineOptions={loop} playback="off" playerRef={apiRef} />);
            rerender(<SvgAnimationPlayer document={doc} timelineOptions={loop} playback="on" playerRef={apiRef} />);
            vi.advanceTimersByTime(300);
            expect(apiRef.current?.timeline.isPlaying()).toBe(true);

            rerender(<SvgAnimationPlayer document={doc} timelineOptions={loop} playback="off" playerRef={apiRef} />);
            vi.advanceTimersByTime(100);
            expect(apiRef.current?.timeline.isPlaying()).toBe(true);    // still finishing the iteration
            vi.advanceTimersByTime(1200);                      // past the boundary — the watcher landed it
            expect(apiRef.current?.timeline.isPlaying()).toBe(false);
            expect(apiRef.current?.timeline.getCurrentTime()).toBe(0);  // at rest
        });

        it("start() on the ref plays a fresh pass — and warns (PX1503) only under a declarative driver (playOnce() until 1.25)", () => {
            const onWarning = vi.fn();
            const apiRef = createRef<PxAnimationPlayerHandle>();
            render(<SvgAnimationPlayer document={getTestJson1000()} playerRef={apiRef} onWarning={onWarning} />);
            apiRef.current?.timeline.start();                           // the blessed doorbell — no warning
            vi.advanceTimersByTime(100);
            expect(apiRef.current?.timeline.isPlaying()).toBe(true);
            expect(onWarning).not.toHaveBeenCalled();

            const onWarn2 = vi.fn();
            const apiRef2 = createRef<PxAnimationPlayerHandle>();
            render(<SvgAnimationPlayer document={getTestJson1000()} playback="on" playerRef={apiRef2} onWarning={onWarn2} />);
            apiRef2.current?.timeline.start();                          // a write call under the play driver
            expect(onWarn2).toHaveBeenCalled();
            expect(onWarn2.mock.calls[0][0].code).toBe(PxDiagnosticCode.imperativeOverDeclarative);
        });

        it("no misplaced modifiers remain: whenStopped on a loop warns nothing", () => {
            const onWarning = vi.fn();
            // 1.29: was the `actions` prop's `flow.stop` block
            render(<SvgAnimationPlayer document={getTestJson1000()} timelineOptions={{ iterations: 'infinite', whenStopped: 'animateToStart' }} playback="on" onWarning={onWarning} />);
            expect(onWarning).not.toHaveBeenCalled();
        });
    });

    // -- 2c. The shared diagnostics channel (API review §5) --------------------

    describe("diagnostics channel", () => {
        it("onWarning takes over from the console — handing it over means owning it", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => { });
            const onWarning = vi.fn();

            // @ts-expect-error — two control families at once, as a JavaScript caller may mix them (PX1501)
            render(<SvgAnimationPlayer document={getTestJson()} showAtProgress={0.5} actions={[{ name: 'flow.start', triggers: [{ event: 'load' }] }]} onWarning={onWarning} />);

            expect(onWarning).toHaveBeenCalled();
            const d = onWarning.mock.calls[0][0];
            expect(d.code).toBe(PxDiagnosticCode.controlPropsConflict);
            expect(String(d.data)).toContain("showAtProgress/showAtTime");
            // A conflict between two control props is the CALLER's to fix, not the file's.
            expect(d.kind).toBe("usage");
            // ...and the console said nothing, so nothing is reported twice.
            expect(warn).not.toHaveBeenCalled();
            warn.mockRestore();
        });

        it("falls back to the console when no handler is given", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => { });

            // @ts-expect-error — two control families at once, as a JavaScript caller may mix them (PX1501)
            render(<SvgAnimationPlayer document={getTestJson()} showAtProgress={0.5} actions={[{ name: 'flow.start', triggers: [{ event: 'load' }] }]} />);

            expect(warn).toHaveBeenCalled();
            warn.mockRestore();
        });

        it("suppressWarnings switches the console fallback off", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => { });

            // @ts-expect-error — two control families at once, as a JavaScript caller may mix them (PX1501)
            render(<SvgAnimationPlayer document={getTestJson()} showAtProgress={0.5} actions={[{ name: 'flow.start', triggers: [{ event: 'load' }] }]} suppressWarnings />);

            expect(warn).not.toHaveBeenCalled();
            warn.mockRestore();
        });

        it("suppressErrors does not touch warnings — the two switches are independent", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => { });

            // The control-mode conflict is a WARNING; muting errors leaves it audible.
            // @ts-expect-error — two control families at once, as a JavaScript caller may mix them (PX1501)
            render(<SvgAnimationPlayer document={getTestJson()} showAtProgress={0.5} actions={[{ name: 'flow.start', triggers: [{ event: 'load' }] }]} suppressErrors />);
            expect(warn).toHaveBeenCalled();
            warn.mockRestore();
        });

        it("suppressWarnings is about the console, not about you — onWarning still fires", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => { });
            const onWarning = vi.fn();

            // @ts-expect-error — two control families at once, as a JavaScript caller may mix them (PX1501)
            render(<SvgAnimationPlayer document={getTestJson()} showAtProgress={0.5} actions={[{ name: 'flow.start', triggers: [{ event: 'load' }] }]} suppressWarnings onWarning={onWarning} />);

            expect(onWarning).toHaveBeenCalled();
            expect(warn).not.toHaveBeenCalled();
            warn.mockRestore();
        });
    });

    // -- 3. Imperative API -----------------------------------------------------

    describe("imperative API (apiRef)", () => {
        it("exposes play/pause/setCurrentTime/getCurrentTime/setPlaybackSpeed/isPlaying", () => {
            const apiRef = createRef<PxAnimationPlayerHandle>();
            // manual: the file starts on load, so its triggers are switched off — the handle drives (1.26)
            render(<SvgAnimationPlayer document={getTestJson()} playerRef={apiRef} disableActions />);

            const api = apiRef.current;
            expect(api).not.toBeNull();
            assert(api, "apiRef.current is set after render");

            // Not playing until told to
            expect(api.timeline.isPlaying()).toBe(false);

            api.timeline.start();
            expect(api.timeline.isPlaying()).toBe(true);

            vi.advanceTimersByTime(32);
            api.timeline.pause();
            expect(api.timeline.isPlaying()).toBe(false);
            expect(api.timeline.getCurrentTime()).toBe(32);

            // setCurrentTime / getCurrentTime round-trip
            api.timeline.setCurrentTime(64);
            expect(api.timeline.getCurrentTime()).toBe(64);
            const ellipse = document.querySelector("ellipse");
            expect(ellipse?.getAttribute("transform")).toMatch("translate(200,150)");

            // setPlaybackSpeed exists and is callable
            expect(typeof api.timeline.setSpeed).toBe("function");
            expect(() => api.timeline.setSpeed(2)).not.toThrow();

            // play (start or carry on) and the whole-playback reads are exposed; jumpToStart / jumpToEnd are gone (1.26)
            expect(typeof api.timeline.play).toBe("function");
            expect(typeof api.timeline.getTotalProgress).toBe("function");
            expect(typeof api.timeline.getTotalTimeAtSpeed).toBe("function");
            expect(Object.keys(api.timeline)).not.toContain("jumpToEnd");
        });
    });

    // -- 4. Callbacks ----------------------------------------------------------

    describe("callbacks", () => {
        function renderWithCallbacks() {
            const apiRef = createRef<PxAnimationPlayerHandle>();
            const spies = {
                onPlaybackStart: vi.fn(), onPlaybackPause: vi.fn(),
                onPlaybackFinish: vi.fn(), onDestroy: vi.fn(), onPlaybackStop: vi.fn(),
            };
            // manual (1.26): the file starts on load — switched off, so each callback counts only what the test presses
            const utils = render(<SvgAnimationPlayer document={getTestJson()} playerRef={apiRef} disableActions {...spies} />);
            return { apiRef, spies, ...utils };
        }

        it("fires onPlaybackStart when playback starts", () => {
            const { apiRef, spies } = renderWithCallbacks();
            const api = apiRef.current;
            assert(api, "apiRef.current is set after render");
            api.timeline.start();
            expect(spies.onPlaybackStart).toHaveBeenCalledTimes(1);
            expect(spies.onPlaybackStop).not.toHaveBeenCalled();
        });

        it("fires onPlaybackPause when paused — not onPlaybackStop", () => {
            const { apiRef, spies } = renderWithCallbacks();
            const api = apiRef.current;
            assert(api, "apiRef.current is set after render");
            api.timeline.start();
            api.timeline.pause();
            expect(spies.onPlaybackPause).toHaveBeenCalledTimes(1);
            expect(spies.onPlaybackStop).not.toHaveBeenCalled();
        });

        it("a seek reports nothing — not onPlaybackStop, not onPlaybackPause — and holds the frame, PAUSED (1.26; jumpToStart() until 1.25)", () => {
            const { apiRef, spies } = renderWithCallbacks();
            const api = apiRef.current;
            assert(api, "apiRef.current is set after render");
            api.timeline.start();
            api.timeline.pause();
            spies.onPlaybackPause.mockClear();
            api.timeline.setCurrentProgress(0);
            expect(api.timeline.getState()).toBe('paused');
            expect(spies.onPlaybackStop).not.toHaveBeenCalled();
            expect(spies.onPlaybackPause).not.toHaveBeenCalled();
        });

        it("fires onPlaybackFinish on the end pose — not onPlaybackStop", () => {
            const { apiRef, spies } = renderWithCallbacks();
            const api = apiRef.current;
            assert(api, "apiRef.current is set after render");
            api.timeline.start();
            vi.advanceTimersByTime(10_000);                       // plays to its end
            expect(spies.onPlaybackFinish).toHaveBeenCalledTimes(1);
            expect(spies.onPlaybackStop).not.toHaveBeenCalled();
        });

        it("fires onPlaybackStop on stop() — the built-in stop action, and only that", () => {
            const { apiRef, spies } = renderWithCallbacks();
            const api = apiRef.current;
            assert(api, "apiRef.current is set after render");
            api.timeline.start();
            api.timeline.stop();
            expect(spies.onPlaybackStop).toHaveBeenCalledTimes(1);
        });

        it("fires onDestroy on unmount — not onPlaybackStop", () => {
            const { spies, unmount } = renderWithCallbacks();
            expect(spies.onDestroy).not.toHaveBeenCalled();
            unmount();
            expect(spies.onDestroy).toHaveBeenCalledTimes(1);
            expect(spies.onPlaybackStop).not.toHaveBeenCalled();
        });
    });

    // -- 5. Controlled time ----------------------------------------------------

    describe("controlled time", () => {
        it("renders mid-animation state with time (absolute milliseconds)", () => {
            render(<SvgAnimationPlayer document={getTestJson1000()} showAtTime={500} />);
            const ellipse = document.querySelector("ellipse");
            expect(ellipse?.getAttribute("transform")).toMatch("translate(200,150)");
        });

        it("treats `progress` as a fraction of duration (progress=0.5, duration=1000 → 500ms)", () => {
            render(<SvgAnimationPlayer document={getTestJson1000()} showAtProgress={0.5} />);
            const ellipse = document.querySelector("ellipse");
            expect(ellipse?.getAttribute("transform")).toMatch("translate(200,150)");
        });

        it("does not advance on its own in fixed-time mode", () => {
            render(<SvgAnimationPlayer document={getTestJson1000()} showAtTime={500} />);
            const ellipse = document.querySelector("ellipse");
            vi.advanceTimersByTime(1000);
            expect(ellipse?.getAttribute("transform")).toMatch("translate(200,150)");
        });
    });

    // -- 6. className / style --------------------------------------------------

    describe("className / style", () => {
        it("merges className onto the root svg and applies style", () => {
            const { container } = render(
                <SvgAnimationPlayer document={getTestJson()} className="my-class" style={{ width: '123px' }} />
            );
            const svg = container.querySelector("svg");
            expect(svg).not.toBeNull();
            expect(svg?.classList.contains("my-class")).toBe(true);
            expect((svg as SVGSVGElement).style.width).toBe("123px");

            // className applied only to root, not to children
            expect(container.querySelector("ellipse")?.classList.contains("my-class")).toBe(false);
        });
    });

    // -- 8. Doc-change remount ---------------------------------------------------

    describe("doc change", () => {
        it("swaps to a new animator when the doc prop changes", () => {
            const { container, rerender } = render(<SvgAnimationPlayer document={getTestJson()} />);
            expect(container.querySelector("ellipse")).not.toBeNull();
            const firstRootId = container.querySelector("svg")?.getAttribute("id");

            rerender(<SvgAnimationPlayer document={getRectJson()} />);

            // Old content replaced by the new doc's content
            expect(container.querySelector("ellipse")).toBeNull();
            const rect = container.querySelector("rect");
            expect(rect).not.toBeNull();
            expect(container.querySelector("svg")?.getAttribute("id")).not.toBe(firstRootId);

            // The new animator drives the new content
            vi.advanceTimersByTime(128);
            expect(rect?.getAttribute("transform")).toMatch("translate(100,0)");
        });

        it("keeps the animator when a re-created doc has the same content", () => {
            const { container, rerender } = render(<SvgAnimationPlayer document={getTestJson()} />);
            const firstRootId = container.querySelector("svg")?.getAttribute("id");

            rerender(<SvgAnimationPlayer document={getTestJson()} />);

            // ids are regenerated per animator: the same id means no remount
            expect(container.querySelector("svg")?.getAttribute("id")).toBe(firstRootId);
        });

        // The old comparison took a second visit to one object for a cycle and threw during render.
        it("a re-created doc that reuses one object in two places is compared, not a crash", () => {
            const sharedJson = (): PxDocument => {
                const fade = { keyframes: [{ time: 0, value: 0 }, { time: 500, value: 1 }] };
                return {
                    type: "svg", id: "_px_shared", viewBox: "0 0 100 100",
                    children: [
                        { type: "rect", id: "a", animate: { opacity: fade } },
                        { type: "rect", id: "b", animate: { opacity: fade } },
                    ],
                } as PxDocument;
            };
            const { container, rerender } = render(<SvgAnimationPlayer document={sharedJson()} />);
            const firstRootId = container.querySelector("svg")?.getAttribute("id");

            rerender(<SvgAnimationPlayer document={sharedJson()} />);

            expect(container.querySelector("svg")?.getAttribute("id")).toBe(firstRootId);
        });
    });

    // -- Playback override (`timeline` / shortcuts) -----------------------------

    describe("timeline override", () => {

        /** A WIRE-format document — nested `timeline`, the spelling every writer emits.
         *  The flat props this replaced were silently discarded on exactly this shape. */
        function wireJson(): PxDocument {
            return {
                type: "svg", id: "_px_wire", viewBox: "0 0 100 100",
                animator: {
                    timelines: [{ engine: "js", outTime: 1000 }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
                },
                children: [{
                    type: "rect", id: "r1", opacity: 0,
                    animate: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] } },
                }],
            } as PxDocument;
        }

        // The observable is the rendered attribute at a controlled time, the same way the
        // existing controlled-time tests assert. `progress` is a fraction of duration x
        // iterations, so an overridden duration lands the playhead somewhere else: at
        // progress 0.5 the document's own 1000ms seeks to 500ms (opacity half way), while a
        // 4000ms override seeks to 2000ms — past the last keyframe, so the value is held at 1.
        // This also proves the seek maths read the WIRE config: they used to read
        // `doc.animator.duration`, which is empty on a wire-format document.

        const opacityNow = () => Number(document.querySelector("rect")?.getAttribute("opacity"));

        it("baseline: progress=0.5 of the document's own 1000ms lands mid-animation", () => {
            render(<SvgAnimationPlayer document={wireJson()} showAtProgress={0.5} />);
            expect(opacityNow()).toBeCloseTo(0.5, 1);
        });

        it("`timeline` adjusts the duration ON A WIRE DOCUMENT (the flat props never did)", () => {
            render(<SvgAnimationPlayer document={wireJson()} showAtProgress={0.5} timelineOptions={{ outTime: 4000 }} />);
            expect(opacityNow()).toBe(1);
        });

        it("an `actions` object beside `showAtProgress`: the position wins (PX1501), the frame is right", () => {
            const onWarning = vi.fn();
            // @ts-expect-error — two control families at once, as a JavaScript caller may mix them (PX1501)
            render(<SvgAnimationPlayer document={wireJson()} showAtProgress={0.5} timelineOptions={{ outTime: 4000 }} actions={[{ name: 'flow.start', triggers: [{ event: 'click' }] }]} onWarning={onWarning} />);
            expect(opacityNow()).toBe(1);
            expect(onWarning.mock.calls.map(c => c[0].code)).toContain(PxDiagnosticCode.controlPropsConflict);
        });

        it("takes no JSON-string form of timeline any more — a type error, and the document stays as it is", () => {
            // @ts-expect-error — `timeline` is the patch object, not a string
            render(<SvgAnimationPlayer document={wireJson()} showAtProgress={0.5} timelineOptions={'{"outTime":4000}'} />);
            expect(opacityNow()).toBeCloseTo(0.5, 1);   // the document's own 1000 ms, untouched
        });

        it("does not mutate the document the caller passed", () => {
            const doc = wireJson();
            const before = JSON.stringify(doc);
            render(<SvgAnimationPlayer document={doc} timelineOptions={{ outTime: 9999 }} />);
            expect(JSON.stringify(doc)).toBe(before);
        });
    });

    // -- 12. Effects ----------------------------------------------------------
    //
    // A document whose paint comes ONLY from `effects`: the root is `fill: none`, both shapes
    // take their fill from `effects.fillGradient`, and the ellipse is `effects.maskedBy` the
    // rect. The web player plays it. React rendered an EMPTY canvas, because it built its DOM
    // from the raw document — `effects` never became <radialGradient>/<mask> defs, so every
    // shape inherited `fill: none`. `createSvgAnimationPlayer` did materialize, but only its own copy,
    // after React had already rendered.

    describe("effects", () => {
        it("renders the gradients and the mask that `effects` describe", () => {
            const svg = renderSvg(<SvgAnimationPlayer document={getEffectsOnlyJson()} />);

            expect(svg.querySelectorAll("radialGradient")).toHaveLength(2);
            expect(svg.querySelector("mask")).not.toBeNull();
            // No wire-format bucket may reach the DOM as an attribute.
            expect(svg.querySelector("[effects]")).toBeNull();
        });

        it("every url(#id) reference resolves to an element in the same svg", () => {
            const svg = renderSvg(<SvgAnimationPlayer document={getEffectsOnlyJson()} />);

            const refs = collectUrlRefs(svg);
            // The document is nothing BUT references — fill ×2 and mask — so an empty list
            // would mean the effects were dropped, not that they all resolved.
            expect(refs.length).toBeGreaterThanOrEqual(3);
            // Compared by id rather than via a `#id` selector: no escaping to get wrong (and jsdom
            // has no `CSS.escape`).
            const ownIds = new Set(Array.from(svg.querySelectorAll("[id]")).map(el => el.id));
            for (const id of refs) expect(ownIds.has(id), 'url(#' + id + ') resolves').toBe(true);
        });

        it("renders the same element structure as the web player", () => {
            // The web player is the reference: it plays this document. Whatever it renders,
            // the component must render too — that is the contract that was broken.
            const host = document.createElement("div");
            document.body.appendChild(host);
            // The document's own trigger is mouse-over, so it does not start — nothing to stop.
            const web = createSvgAnimationPlayer({ document: getEffectsOnlyJson(), container: host });
            const webSvg = host.querySelector("svg");
            expect(webSvg).not.toBeNull();

            const svg = renderSvg(<SvgAnimationPlayer document={getEffectsOnlyJson()} />);

            expect(tagCensus(svg)).toEqual(tagCensus(webSvg));
            web.destroy();
            host.remove();
        });

        it("the animation drives what React rendered — the ids line up after materializing", () => {
            // Every test above would stay green if the animator bound to NOTHING. This one proves
            // the ids it writes to are the ids React rendered: seeking must move something, and
            // the adapter must never report a write to an element it did not render.
            //
            // Each render is checked on its OWN, before its teardown: a spy shared across renders
            // also records whatever an unmounting instance writes on its way out, which says
            // nothing about whether the ids line up.
            const renderAt = (time: number) => {
                const onWarning = vi.fn();
                // Frames engine: the document sets none, so it would resolve to native (WAAPI),
                // which needs `CSS.supports` — jsdom has none, and the build would fail before
                // anything bound. Every other test in this file pins `js` for the same reason.
                const svg = renderSvg(<SvgAnimationPlayer document={getEffectsOnlyJson()} showAtTime={time} onWarning={onWarning} timelineOptions={{ engine: "js" }} />);
                const transforms = Array.from(svg.querySelectorAll("[transform]"))
                    .map(el => el.getAttribute("transform")).join(" | ");
                const missed = onWarning.mock.calls.filter(([d]) => d.code === PxDiagnosticCode.setAttributeNoElement);
                cleanup();
                return { transforms, missed };
            };

            const start = renderAt(0);
            const mid = renderAt(200);

            expect(mid.transforms).not.toBe(start.transforms);
            expect(start.missed).toEqual([]);
            expect(mid.missed).toEqual([]);
        });

        it("two instances on one page do not share def ids", () => {
            // Materialization numbers its defs from zero, so two instances would both mint the
            // same gradient/mask ids — and `url(#…)` resolves document-wide, to the FIRST match.
            // The web player regenerates ids AFTER materializing; the component must too.
            const { container } = render(<>
                <SvgAnimationPlayer document={getEffectsOnlyJson()} />
                <SvgAnimationPlayer document={getEffectsOnlyJson()} />
            </>);

            const ids = Array.from(container.querySelectorAll("radialGradient, mask")).map(el => el.id);
            expect(ids).toHaveLength(6);
            expect(new Set(ids).size).toBe(ids.length);
        });
    });

    // -- 13. A root with no id ------------------------------------------------
    //
    // Both engines find the root with `document.querySelector('#' + doc.id)`. A document whose
    // root `<svg>` has no id — i.e. most exported ones — therefore has NO root in the component
    // adapters, and `setupAnimationTriggers` returns before wiring anything (PX1201): a `load`
    // trigger never fires, so the animation sits on its first frame. The component rendered that
    // `<svg>` itself, so it hands the element over instead of the player guessing it by id.

    describe("root element", () => {
        it("a `load` trigger plays when the document's root has no id", () => {
            const onWarning = vi.fn();
            const { container } = render(
                <SvgAnimationPlayer document={getMaskedLoadJson()} onWarning={onWarning} timelineOptions={{ engine: "js" }} />);

            // The only animated element is the ellipse INSIDE the mask.
            const moving = container.querySelector("mask ellipse");
            expect(moving).not.toBeNull();
            const before = moving?.getAttribute("transform");

            vi.advanceTimersByTime(200);

            expect(moving?.getAttribute("transform")).not.toBe(before);
            const noRoot = onWarning.mock.calls.filter(([d]) =>
                d.code === PxDiagnosticCode.triggersNoRoot || d.code === PxDiagnosticCode.noRootElement);
            expect(noRoot).toEqual([]);
        });
    });

    // -- 14. Attribute names --------------------------------------------------
    //
    // `toDomProps` hands over camelCase names and leaves the kebab conversion to the writer. The
    // web player's writer converts; React maps only the names IT knows, and `maskType` is not
    // one — so the mask went out as a literal `maskType="alpha"`, which SVG ignores, falling back
    // to LUMINANCE masking. Every name must reach the DOM in the form SVG reads.

    describe("attribute names", () => {
        it("`maskType` reaches the DOM as `mask-type`", () => {
            const svg = renderSvg(<SvgAnimationPlayer document={getMaskedLoadJson()} />);
            const mask = svg.querySelector("mask");

            expect(mask?.getAttribute("mask-type")).toBe("alpha");
            expect(Array.from(mask?.attributes ?? []).map(a => a.name)).not.toContain("maskType");
        });

        it("`maskType` from an effect reaches the DOM as `mask-type` too", () => {
            // The effects document: `maskedBy.maskType` is written onto the materialized mask.
            const mask = renderSvg(<SvgAnimationPlayer document={getEffectsOnlyJson()} />).querySelector("mask");
            expect(mask?.getAttribute("mask-type")).toBe("alpha");
        });

        it("every SVG presentation attribute reaches the DOM under the name the web player uses", () => {
            // THE guard for this class of bug, and why `REACT_UNMAPPED_SVG_ATTRS` is a list rather
            // than a guess: every SVG 2 presentation attribute, through React AND the web player,
            // compared by name. React maps most camelCase names itself; any it does not, it writes
            // verbatim — and SVG ignores the camelCase form. (A console spy cannot do this job:
            // React reports an unknown prop only ONCE per name per session.)
            // `PxNode` carries an index signature for DOM attributes, so the loop below is typed.
            const rect: PxNode = { type: "rect", id: "r", width: 5, height: 5 };
            // Three groups, all compared against the web player:
            //  - every SVG 2 presentation attribute;
            //  - every name the component camelCases for React (its allowlist must be TRUE);
            //  - names React has no mapping for, real and invented — they must pass verbatim.
            const names = new Set([...SVG_PRESENTATION_ATTRIBUTES, ...REACT_CAMEL_CASED_SVG_ATTRS, ...NAMES_REACT_DOES_NOT_MAP]);
            for (const kebab of names) {
                // Reference attributes need a real local reference, or the web writer drops them
                // as unsafe and the two renders differ for a reason that is not the name.
                rect[kebabToCamel(kebab)] = REFERENCE_ATTRIBUTES.has(kebab) ? "url(#r)" : "1";
            }
            const doc: PxDocument = { type: "svg", viewBox: "0 0 10 10", animator: { timelines: [{ outTime: 100, engine: "js" }] }, children: [rect] };

            const host = document.createElement("div");
            document.body.appendChild(host);
            const web = createSvgAnimationPlayer({ document: doc, container: host });
            const webNames = attributeNames(host.querySelector("rect"));

            const error = vi.spyOn(console, "error").mockImplementation(() => { });
            const reactNames = attributeNames(renderSvg(<SvgAnimationPlayer document={doc} />).querySelector("rect"));
            error.mockRestore();

            expect(reactNames).toEqual(webNames);
            web.destroy();
            host.remove();
        });

        it("names React maps itself keep working — no kebab warnings, still correct in the DOM", () => {
            // The other half of the contract: converting EVERYTHING to kebab would put
            // `stroke-width` in front of React, which warns "did you mean strokeWidth" for each.
            const error = vi.spyOn(console, "error").mockImplementation(() => { });
            const svg = renderSvg(<SvgAnimationPlayer document={getEffectsOnlyJson()} />);

            expect(svg.querySelector("stop")?.getAttribute("stop-color")).toBeTruthy();
            expect(svg.querySelector("radialGradient")?.getAttribute("gradientUnits")).toBe("userSpaceOnUse");
            expect(error.mock.calls.filter(args => String(args[0]).includes("Invalid DOM property"))).toEqual([]);
            error.mockRestore();
        });
    });

});


/** Renders and returns the root `<svg>`, failing the test if there is none. */
function renderSvg(ui: React.ReactElement): SVGSVGElement {
    const svg = render(ui).container.querySelector("svg");
    if (!svg) throw new Error("no <svg> rendered");
    return svg;
}

/** Every id referenced as `url(#id)` from any attribute inside `root`. */
function collectUrlRefs(root: Element): Array<string> {
    const ids: Array<string> = [];
    for (const el of Array.from(root.querySelectorAll("*"))) {
        for (const attr of Array.from(el.attributes)) {
            for (const m of attr.value.matchAll(/url\(#([^)]+)\)/g)) ids.push(m[1]);
        }
    }
    return ids;
}

/** SVG 2 presentation attributes — the spec's list, kebab-case as SVG reads them. */
const SVG_PRESENTATION_ATTRIBUTES: ReadonlyArray<string> = ("alignment-baseline baseline-shift clip clip-path clip-rule "
    + "color color-interpolation color-interpolation-filters color-rendering cursor direction display "
    + "dominant-baseline fill fill-opacity fill-rule filter flood-color flood-opacity font-family font-size "
    + "font-size-adjust font-stretch font-style font-variant font-weight image-rendering letter-spacing "
    + "lighting-color marker-end marker-mid marker-start mask mask-type opacity overflow paint-order "
    + "pointer-events shape-rendering stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset "
    + "stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width text-anchor "
    + "text-decoration text-rendering transform-origin unicode-bidi vector-effect visibility word-spacing "
    + "writing-mode").split(" ");

/** Names React has NO camelCase mapping for. `mask-type` and `offset-distance` both reached the
 *  DOM camelCased (and so dead) before; `x-future-attr` stands in for any name nobody listed. */
const NAMES_REACT_DOES_NOT_MAP: ReadonlyArray<string> = ["mask-type", "offset-distance", "x-future-attr", "data-px-label"];

/** The presentation attributes whose value is a `url(#…)` reference. */
const REFERENCE_ATTRIBUTES = new Set(["clip-path", "filter", "marker-end", "marker-mid", "marker-start", "mask"]);

/** `stroke-width` → `strokeWidth` — the wire's spelling. */
function kebabToCamel(kebab: string): string {
    return kebab.replace(/-([a-z])/g, (_all, c: string) => c.toUpperCase());
}

/** Attribute names on one element, sorted, so two renders compare as a set. */
function attributeNames(el: Element | null): Array<string> {
    return el ? Array.from(el.attributes).map(a => a.name).sort() : [];
}

/** Tag name → count, so two renders can be compared without depending on generated ids. */
function tagCensus(root: Element | null): Record<string, number> {
    const census: Record<string, number> = {};
    if (!root) return census;
    for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
        const tag = el.tagName.toLowerCase();
        census[tag] = (census[tag] ?? 0) + 1;
    }
    return census;
}


////////////////////////////////////////////////////////////////

/** Frames-mode doc: single ellipse, translate 100 → 200 over 128ms. */
function getTestJson(): PxDocument {
    return {
        type: "svg",
        id: "_px_2p4d44pl",
        fill: "none",
        viewBox: "0 0 400 400",

        animator: {
            definitions: { animations: { a0: {
                translate: {
                    keyframes: [
                        { time: 0, value: [200, 100], easing: [0.167, 0.167, 0.833, 0.833] },
                        { time: 128, value: [200, 200] }
                    ]
                }
            } } },
            bindings: [{ element: '#_px_2pp00tnc', animateWith: ['a0'] }],
            timelines: [{
                engine: "js",
                outTime: 128,
                whenFinished: "hold",
                iterationDirection: "normal",
            }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
        },

        children: [
            {
                type: "ellipse",
                id: "_px_2pp00tnc",
                fill: "#0087ff",
                stroke: "#ffffff",
                transform: "translate(200,100)",
                rx: "50",
                ry: "50"
            }
        ]
    };
}

/** Same as getTestJson but with duration 1000ms (for progress / time semantics). */
function getTestJson1000(): PxDocument {
    return {
        type: "svg",
        id: "_px_2p4d44pl",
        fill: "none",
        viewBox: "0 0 400 400",

        animator: {
            definitions: { animations: { a0: {
                translate: {
                    keyframes: [
                        { time: 0, value: [200, 100], easing: [0.167, 0.167, 0.833, 0.833] },
                        { time: 1000, value: [200, 200] }
                    ]
                }
            } } },
            bindings: [{ element: '#_px_2pp00tnc', animateWith: ['a0'] }],
            timelines: [{
                engine: "js",
                outTime: 1000,
                whenFinished: "hold",
                iterationDirection: "normal",
            }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
        },

        children: [
            {
                type: "ellipse",
                id: "_px_2pp00tnc",
                fill: "#0087ff",
                stroke: "#ffffff",
                transform: "translate(200,100)",
                rx: "50",
                ry: "50"
            }
        ]
    };
}

/** Doc with text: a leaf <text>, a <text> with two <tspan>s, and a line <tspan> carrying BOTH its
 *  folded text and a styled child span (the shape the editor writes for a one-span line). */
function getTextJson(): PxDocument {
    return {
        type: "svg",
        viewBox: "0 0 200 150",
        children: [
            { type: "text", id: "leaf", x: 10, y: 20, textContent: "Leaf" },
            {
                type: "text", id: "spans", x: 10, y: 60,
                children: [
                    { type: "tspan", id: "s1", textContent: "Hello " },
                    { type: "tspan", id: "s2", textContent: "World" },
                ],
            },
            {
                type: "text", id: "lineText", x: 10, y: 100,
                children: [{
                    type: "tspan", id: "line", textContent: "Hi",
                    children: [{ type: "tspan", id: "span", fill: "#ff0000", textContent: "Hi" }],
                }],
            },
        ],
    };
}

/** Doc with a few children (ellipse + g > rect) for tag-tree rendering tests. */
function getTreeJson(): PxDocument {
    return {
        type: "svg",
        id: "_px_root_tree",
        fill: "none",
        viewBox: "0 0 400 400",

        animator: {
            definitions: { animations: { a0: {
                translate: {
                    keyframes: [
                        { time: 0, value: [200, 100], easing: [0.167, 0.167, 0.833, 0.833] },
                        { time: 128, value: [200, 200] }
                    ]
                }
            } } },
            bindings: [{ element: '#_px_tree_ell', animateWith: ['a0'] }],
            timelines: [{
                engine: "js",
                outTime: 128,
                whenFinished: "hold",
                iterationDirection: "normal",
            }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
        },

        children: [
            {
                type: "ellipse",
                id: "_px_tree_ell",
                fill: "#0087ff",
                stroke: "#ffffff",
                transform: "translate(200,100)",
                rx: "50",
                ry: "50"
            },
            {
                type: "g",
                id: "_px_tree_grp",
                children: [
                    {
                        type: "rect",
                        id: "_px_tree_rect",
                        x: "10",
                        y: "20",
                        width: "40",
                        height: "30",
                        fill: "#ff0000"
                    }
                ]
            }
        ]
    };
}

/** A different doc (animated rect) used to exercise doc-swap remounting. */
function getRectJson(): PxDocument {
    return {
        type: "svg",
        id: "_px_root_b",
        fill: "none",
        viewBox: "0 0 400 400",

        animator: {
            definitions: { animations: { a0: {
                translate: {
                    keyframes: [
                        { time: 0, value: [0, 0], easing: [0.167, 0.167, 0.833, 0.833] },
                        { time: 128, value: [100, 0] }
                    ]
                }
            } } },
            bindings: [{ element: '#_px_rect_b', animateWith: ['a0'] }],
            timelines: [{
                engine: "js",
                outTime: 128,
                whenFinished: "hold",
                iterationDirection: "normal",
            }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
        },

        children: [
            {
                type: "rect",
                id: "_px_rect_b",
                x: "50",
                y: "50",
                width: "40",
                height: "40",
                fill: "#00ff00",
                transform: "translate(0,0)"
            }
        ]
    };
}


/**
 * Paint from `effects` ONLY — reported as an empty canvas in React and Vue while the web player
 * played it. Root `fill: none`; both shapes filled by `effects.fillGradient` (radial); the
 * ellipse `effects.maskedBy` the rect (alpha); a mouse-over trigger with a looping transform.
 */
function getEffectsOnlyJson(): PxDocument {
    return {
        type: "svg", fill: "none", preserveAspectRatio: "xMaxYMax ", viewBox: "0 0 500 500",
        animator: {
            timelines: [{ outTime: 1000, iterations: "infinite", iterationDirection: "normal" }], flows: [{ name: 'Flow1', whenOutOfView: 'pause', inViewThreshold: 0.5, inViewDebounce: 150, streams: [{ name: 'Stream1', steps: [{ name: 'Timeline1' }] }] }], actions: [{ name: 'flow.start', triggers: [{ event: 'hoverIn' }] }, { name: 'flow.pause', triggers: [{ event: 'hoverOut' }] }],
        },
        children: [
            {
                type: "rect", id: "_px_3dcddatp", height: 20.3448, width: 20.3448, stroke: "none",
                transform: {
                    translate: [301.23767450628105, 301.23767450628105],
                    scale: [10.142570505804876, 10.142570505804876],
                    origin: [10.17242035308442, 10.17242035308442],
                },
                effects: {
                    fillGradient: {
                        type: "radial",
                        center: [13.029971325206432, 7.091795735321082], focal: [13.029971325206432, 7.091795735321082],
                        radius: 10.17242035308442,
                        stops: [{ offset: 0, color: "#ffffff" }, { offset: 1, color: "#007fff" }],
                        gradientUnits: "userSpaceOnUse",
                    },
                },
            },
            {
                type: "ellipse", rx: 12.1094, ry: 12.1094, stroke: "none",
                transform: { translate: [208.2356, 208.2356], scale: [10.1426, 10.1426] },
                animate: {
                    transform: {
                        keyframes: [
                            { time: 0,   value: { translate: [208.2356, 208.2356], scale: [10.1426, 10.1426] } },
                            { time: 200, value: { translate: [414.5846, 208.2356], scale: [10.1426, 10.1426] } },
                            { time: 400, value: { translate: [414.5846, 414.5846], scale: [10.1426, 10.1426] }, easing: [0.1818, 0.1818, 0.5648, 0.5648] },
                            { time: 468, value: { translate: [344.4277, 414.5846], scale: [10.1426, 10.1426] }, easing: [0.3814, 0.3814, 0.8406, 0.8406] },
                            { time: 600, value: { translate: [208.2356, 414.5846], scale: [10.1426, 10.1426] } },
                            { time: 800, value: { translate: [208.2356, 208.2356], scale: [10.1426, 10.1426] } },
                        ],
                    },
                },
                effects: {
                    fillGradient: {
                        type: "radial", center: [0, 0], focal: [0, 0], radius: 12.109375,
                        stops: [{ offset: 0, color: "#00f76c" }, { offset: 1, color: "#ff00ff" }],
                        gradientUnits: "userSpaceOnUse",
                    },
                    maskedBy: { sourceElement: "#_px_3dcddatp", maskType: "alpha" },
                },
            },
        ],
    };
}


/**
 * A MASK document with a `load` trigger — reported as a static dark quarter-circle in React and
 * Vue. Two faults at once: the root has no id, so the trigger never fired (static); and
 * `maskType: "alpha"` reached the DOM as camelCase, so the mask fell back to luminance and the
 * magenta mask ellipse let only ~28% of the blue rect through (dark). The ellipse starts at the
 * rect's corner, so a quarter of it overlaps (quarter-circle).
 */
function getMaskedLoadJson(): PxDocument {
    return {
        type: "svg", fill: "none", preserveAspectRatio: "xMaxYMax ", viewBox: "0 0 500 500",
        animator: {
            timelines: [{ outTime: 1000, iterations: "infinite", iterationDirection: "normal" }], flows: [{ name: 'Flow1', whenOutOfView: 'pause', inViewThreshold: 0.5, inViewDebounce: 150, streams: [{ name: 'Stream1', steps: [{ name: 'Timeline1' }] }] }], actions: [{ name: 'flow.start', triggers: [{ event: 'load' }] }],
        },
        children: [
            {
                type: "defs",
                children: [{
                    type: "mask", id: "_px_3dcb6iqr", maskType: "alpha",
                    children: [{
                        type: "ellipse", fill: "#ff00ff", rx: 12.1094, ry: 12.1094, stroke: "none",
                        transform: { translate: [0, 0] },
                        animate: {
                            transform: {
                                keyframes: [
                                    { time: 0,   value: { translate: [0, 0] } },
                                    { time: 200, value: { translate: [20.3448, 0] } },
                                    { time: 400, value: { translate: [20.3448, 20.3448] }, easing: [0.1818, 0.1818, 0.5648, 0.5648] },
                                    { time: 468, value: { translate: [13.4278, 20.3448] }, easing: [0.3814, 0.3814, 0.8406, 0.8406] },
                                    { time: 600, value: { translate: [0, 20.3448] } },
                                    { time: 800, value: { translate: [0, 0] } },
                                ],
                            },
                        },
                    }],
                }],
            },
            {
                type: "rect", fill: "#007fff", height: 20.3448, width: 20.3448, mask: "url(#_px_3dcb6iqr)", stroke: "none",
                transform: {
                    translate: [301.23767450628105, 301.23767450628105],
                    scale: [10.142570505804876, 10.142570505804876],
                    origin: [10.17242035308442, 10.17242035308442],
                },
            },
        ],
    };
}

describe("SvgAnimationPlayer (React) — the file drives by default; disableActions, showAsStatic (2026-11-13)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.advanceTimersByTime(32);   // drain a pending rAF before the timers go (see the first describe)
        cleanup();
        vi.useRealTimers();
    });

    it("no control prop: plays as the file says — its load trigger starts it", () => {
        const onPlaybackStart = vi.fn();
        render(<SvgAnimationPlayer document={getTestJson()} onPlaybackStart={onPlaybackStart} />);
        expect(onPlaybackStart).toHaveBeenCalledTimes(1);
    });

    it("disableActions: still until the handle presses start", () => {
        const apiRef = createRef<PxAnimationPlayerHandle>();
        render(<SvgAnimationPlayer document={getTestJson()} disableActions playerRef={apiRef} />);
        const ellipse = document.querySelector("ellipse");
        vi.advanceTimersByTime(300);
        expect(ellipse?.getAttribute("transform")).toBe("translate(200,100)");
        assert(apiRef.current, "apiRef.current is set after render");
        apiRef.current.timeline.start();
        expect(apiRef.current.timeline.isPlaying()).toBe(true);
    });

    it("showAsStatic: the picture as drawn — the handle's calls are ignored with PX1506", () => {
        const apiRef = createRef<PxAnimationPlayerHandle>();
        const onWarning = vi.fn();
        render(<SvgAnimationPlayer document={getTestJson()} showAsStatic playerRef={apiRef} onWarning={onWarning} />);
        const ellipse = document.querySelector("ellipse");
        assert(apiRef.current, "apiRef.current is set after render");
        apiRef.current.timeline.start();
        vi.advanceTimersByTime(300);
        expect(ellipse?.getAttribute("transform")).toBe("translate(200,100)");
        expect(apiRef.current.timeline.isPlaying()).toBe(false);
        expect(onWarning.mock.calls.map(call => call[0].code)).toContain(PxDiagnosticCode.showAsStaticIgnoresCall);
    });
});

describe("SvgAnimationPlayer (React) — variables (2026-11-14)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.advanceTimersByTime(32);   // drain a pending rAF before the timers go (see the first describe)
        cleanup();
        vi.useRealTimers();
    });

    /** JSON as a file has it — a binding where the TS type says a number. */
    const varsDoc = (): PxDocument => JSON.parse(JSON.stringify({
        type: 'svg', viewBox: '0 0 400 400',
        animator: { definitions: { variables: { bg: { type: 'color', defaultValue: '#2a7fff' }, r: { type: 'number', defaultValue: 20 } } } },
        children: [{ type: 'circle', id: 'ball', r: '=r', fill: '=bg' }],
    }));

    it("the first render has the values; a new prop value is written on the next frame — the same element, no remount", () => {
        const { container, rerender } = render(<SvgAnimationPlayer document={varsDoc()} variables={{ bg: 'red' }} />);
        const circle = container.querySelector('circle');
        expect(circle?.getAttribute('fill')).toBe('red');
        rerender(<SvgAnimationPlayer document={varsDoc()} variables={{ bg: 'green', r: 30 }} />);
        expect(circle?.getAttribute('fill')).toBe('red');                  // not at once
        vi.advanceTimersByTime(20);
        expect(container.querySelector('circle')).toBe(circle);
        expect(circle?.getAttribute('fill')).toBe('green');
        expect(circle?.getAttribute('r')).toBe('30');
    });

    it("a name that leaves the prop goes back to the file's default", () => {
        const { container, rerender } = render(<SvgAnimationPlayer document={varsDoc()} variables={{ bg: 'red' }} />);
        rerender(<SvgAnimationPlayer document={varsDoc()} variables={{}} />);
        vi.advanceTimersByTime(20);
        expect(container.querySelector('circle')?.getAttribute('fill')).toBe('#2a7fff');
    });

    it("an effect's setting rebuilds inside React's own <svg> — the root element stays, the copies change", () => {
        const doc = (): PxDocument => JSON.parse(JSON.stringify({
            type: 'svg', viewBox: '0 0 400 400',
            animator: { definitions: { variables: { count: { type: 'number', defaultValue: 2 } } } },
            children: [{ type: 'rect', id: 'tile', width: 10, height: 10, effects: { repeater: { copies: '=count', translate: [20, 0] } } }],
        }));
        const { container, rerender } = render(<SvgAnimationPlayer document={doc()} variables={{ count: 2 }} />);
        const svg = container.querySelector('svg');
        expect(container.querySelectorAll('rect')).toHaveLength(2);
        rerender(<SvgAnimationPlayer document={doc()} variables={{ count: 5 }} />);
        vi.advanceTimersByTime(20);
        expect(container.querySelector('svg')).toBe(svg);
        expect(container.querySelectorAll('rect')).toHaveLength(5);
    });

    it("the handle's variables — set from code, read back", () => {
        const apiRef = createRef<PxAnimationPlayerHandle>();
        const { container } = render(<SvgAnimationPlayer document={varsDoc()} playerRef={apiRef} />);
        assert(apiRef.current, "apiRef.current is set after render");
        apiRef.current.variables.setVariables({ bg: '#000' });
        vi.advanceTimersByTime(20);
        expect(container.querySelector('circle')?.getAttribute('fill')).toBe('#000');
        expect(apiRef.current.variables.getAll()).toEqual({ bg: '#000', r: 20 });
    });
});

// A scroll timeline (D3, D16): the scrolling owns the playhead — `scrubbing`, no playback callback, `showAtProgress` and
// the handle's seeks ignored with PX1505; `timelineOptions.follows` takes a ref (resolved when the player is created).
describe("SvgAnimationPlayer (React) — a scroll timeline (2026-11-14)", () => {
    /** A clock file: one rect fading in over a second. */
    const clockDoc = (timeline: Record<string, unknown> = {}): PxDocument => ({
        type: 'svg', viewBox: '0 0 100 100',
        animator: { timelines: [{ engine: 'js', outTime: 1000, ...timeline }] },
        children: [{ type: 'rect', id: 'r1', width: 10, height: 10, opacity: 0, animate: { opacity: { keyframes: [{ time: 0, value: 0 }, { time: 1000, value: 1 }] } } }],
    });

    beforeEach(() => {
        vi.useFakeTimers();
        // jsdom has no layout: a 400 px screen; a <section> 150 px down it, 100 px tall — half-way across (0.5)
        Object.defineProperty(document.documentElement, 'clientHeight', { value: 400, configurable: true });
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element): DOMRect {
            const top = this.tagName === 'SECTION' ? 150 : 0, height = this.tagName === 'SECTION' ? 100 : 0;
            return { top, left: 0, width: 10, height, right: 10, bottom: top + height, x: 0, y: top, toJSON: () => ({}) };
        });
    });

    afterEach(() => {
        vi.advanceTimersByTime(32);   // drain a pending rAF before the timers go (see the first describe)
        cleanup();
        vi.useRealTimers();
        vi.restoreAllMocks();
        Reflect.deleteProperty(document.documentElement, 'clientHeight');
    });

    it("timelineOptions.follows takes a ref — its element is followed, not the animation", () => {
        const apiRef = createRef<PxAnimationPlayerHandle>();
        const onWarning = vi.fn();
        function Page(): JSX.Element {
            const chapterRef = useRef<HTMLElement>(null);
            return <>
                <section ref={chapterRef} />
                <SvgAnimationPlayer document={clockDoc()} timelineOptions={{ type: 'scroll', follows: chapterRef }} playerRef={apiRef} onWarning={onWarning} />
            </>;
        }
        render(<Page />);
        assert(apiRef.current, "apiRef.current is set after render");
        expect(apiRef.current.timeline.getState()).toBe('scrubbing');
        // the svg itself (rect 0 at the top of a 400 px screen) would read 1 — the section reads 0.5
        expect(apiRef.current.timeline.getCurrentProgress()).toBeCloseTo(0.5);
        expect(onWarning).not.toHaveBeenCalled();
    });

    it("timelineOptions.follows takes an element too", () => {
        const section = document.createElement('section');
        document.body.append(section);
        const apiRef = createRef<PxAnimationPlayerHandle>();
        const onWarning = vi.fn();
        render(<SvgAnimationPlayer document={clockDoc()} timelineOptions={{ type: 'scroll', follows: section }} playerRef={apiRef} onWarning={onWarning} />);
        expect(apiRef.current?.timeline.getCurrentProgress()).toBeCloseTo(0.5);
        expect(onWarning).not.toHaveBeenCalled();   // the element never reached the document
        section.remove();
    });

    it("getState() reads 'scrubbing' and no playback callback fires", () => {
        const apiRef = createRef<PxAnimationPlayerHandle>();
        const told = vi.fn();
        render(<SvgAnimationPlayer document={clockDoc({ type: 'scroll' })} playerRef={apiRef} suppressWarnings
            onPlaybackStart={told} onPlaybackStop={told} onPlaybackPause={told} onPlaybackResume={told} onPlaybackFinish={told} />);
        assert(apiRef.current, "apiRef.current is set after render");
        apiRef.current.timeline.start();
        apiRef.current.timeline.stop();
        vi.advanceTimersByTime(100);
        expect(apiRef.current.timeline.getState()).toBe('scrubbing');
        expect(told).not.toHaveBeenCalled();
    });

    it("showAtProgress and the handle's seeks are ignored with PX1505 — the scrolling owns the playhead", () => {
        const apiRef = createRef<PxAnimationPlayerHandle>();
        const onWarning = vi.fn();
        render(<SvgAnimationPlayer document={clockDoc({ type: 'scroll', follows: 'pageScroll' })} showAtProgress={0.5} playerRef={apiRef} onWarning={onWarning} />);
        assert(apiRef.current, "apiRef.current is set after render");
        apiRef.current.timeline.setCurrentTime(700);
        const ignored = onWarning.mock.calls.filter(c => c[0].code === PxDiagnosticCode.scrollOwnsPlayhead).map(c => c[0].data?.[0]);
        expect(ignored).toEqual(['timeline.setCurrentProgress()', 'timeline.setCurrentTime()']);
        expect(apiRef.current.timeline.getCurrentProgress()).toBe(1);   // where the scroll put it: nothing to scroll → the end
    });
});
