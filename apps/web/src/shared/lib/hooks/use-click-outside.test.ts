// @vitest-environment jsdom
import { useRef } from "react";
import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useClickOutside } from "./use-click-outside";

function createTarget() {
  const target = document.createElement("div");
  target.setAttribute("data-testid", "panel");
  document.body.append(target);

  return target;
}

function renderClickOutside(callback: () => void, enabled = true) {
  return renderHook(
    ({ isEnabled }) => {
      const ref = useRef<HTMLDivElement>(null);
      useClickOutside(ref, callback, isEnabled);

      return ref;
    },
    { initialProps: { isEnabled: enabled } },
  );
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("useClickOutside", () => {
  it("calls the callback for a mousedown outside the element", () => {
    const callback = vi.fn();
    const target = createTarget();
    const { result } = renderClickOutside(callback);
    result.current.current = target;

    fireEvent.mouseDown(document.body);

    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("calls the callback for a touchstart outside the element", () => {
    const callback = vi.fn();
    const target = createTarget();
    const { result } = renderClickOutside(callback);
    result.current.current = target;

    fireEvent.touchStart(document.body);

    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("does not call the callback for a click on the element or its descendants", () => {
    const callback = vi.fn();
    const target = createTarget();
    const child = document.createElement("span");
    target.append(child);
    const { result } = renderClickOutside(callback);
    result.current.current = target;

    fireEvent.mouseDown(target);
    fireEvent.mouseDown(child);
    fireEvent.touchStart(child);

    expect(callback).not.toHaveBeenCalled();
  });

  it("does not call the callback when no element is attached", () => {
    const callback = vi.fn();
    renderClickOutside(callback);

    expect(() => fireEvent.mouseDown(document.body)).not.toThrow();
    expect(callback).not.toHaveBeenCalled();
  });

  it("stays inert while disabled", () => {
    const callback = vi.fn();
    const target = createTarget();
    const { result } = renderClickOutside(callback, false);
    result.current.current = target;

    fireEvent.mouseDown(document.body);
    fireEvent.touchStart(document.body);

    expect(callback).not.toHaveBeenCalled();
  });

  it("detaches the listeners when it becomes disabled", () => {
    const callback = vi.fn();
    const target = createTarget();
    const { result, rerender } = renderClickOutside(callback);
    result.current.current = target;

    rerender({ isEnabled: false });
    fireEvent.mouseDown(document.body);

    expect(callback).not.toHaveBeenCalled();
  });

  it("removes both listeners on unmount", () => {
    const callback = vi.fn();
    const target = createTarget();
    const removeListener = vi.spyOn(document, "removeEventListener");
    const { result, unmount } = renderClickOutside(callback);
    result.current.current = target;

    unmount();

    expect(removeListener).toHaveBeenCalledWith("mousedown", expect.any(Function));
    expect(removeListener).toHaveBeenCalledWith("touchstart", expect.any(Function));

    fireEvent.mouseDown(document.body);
    fireEvent.touchStart(document.body);
    expect(callback).not.toHaveBeenCalled();
  });

  it("uses the latest callback when it changes", () => {
    const first = vi.fn();
    const second = vi.fn();
    const target = createTarget();
    const { result, rerender } = renderHook(
      ({ callback }) => {
        const ref = useRef<HTMLDivElement>(null);
        useClickOutside(ref, callback);

        return ref;
      },
      { initialProps: { callback: first } },
    );
    result.current.current = target;

    act(() => {
      fireEvent.mouseDown(document.body);
    });
    expect(first).toHaveBeenCalledTimes(1);

    rerender({ callback: second });
    fireEvent.mouseDown(document.body);

    expect(second).toHaveBeenCalledTimes(1);
  });
});
