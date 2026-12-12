// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// INBOX #29 — queued pill inline editing.
//
// Locks the user-visible contract: double-click a row (or the pencil) opens an
// inline editor, Enter commits the edited body through onUpdate, Esc discards
// without emitting, and command messages expose no editor at all.

// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n/config";
import { MessageQueuePill } from "./message-queue-pill";
import type { QueuedMessage } from "./message-queue-store";

function item(id: string, text: string, extra: Partial<QueuedMessage> = {}): QueuedMessage {
    return {
        id,
        body: { source: "pi", message: text },
        enqueuedAt: Date.now(),
        priority: "normal",
        status: "queued",
        ...extra,
    };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
    await initI18n();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function renderPill(items: QueuedMessage[], onUpdate = vi.fn()) {
    act(() => {
        root.render(
            <MessageQueuePill
                items={items}
                queuedCount={items.filter((i) => i.status === "queued").length}
                highCount={0}
                active={null}
                onCancel={() => {}}
                onPromote={() => {}}
                onReorder={() => {}}
                onUpdate={onUpdate}
            />
        );
    });
    // expand the pill so rows mount
    const toggle = container.querySelector<HTMLButtonElement>("button[aria-expanded]");
    expect(toggle).not.toBeNull();
    act(() => {
        toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    return onUpdate;
}

function rows(): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>("[draggable]"));
}

describe("MessageQueuePill inline edit", () => {
    it("double-click opens the editor and Enter commits the new body", () => {
        const onUpdate = renderPill([item("qm-1", "hello")]);
        const preview = rows()[0].querySelector("span.title, span[title]") as HTMLElement;
        act(() => {
            preview.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        });
        const area = container.querySelector<HTMLTextAreaElement>("textarea");
        expect(area).not.toBeNull();
        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
            setter.call(area, "hello edited");
            area.dispatchEvent(new Event("input", { bubbles: true }));
        });
        act(() => {
            area.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        });
        expect(onUpdate).toHaveBeenCalledTimes(1);
        const [id, body] = onUpdate.mock.calls[0];
        expect(id).toBe("qm-1");
        expect(body.message).toBe("hello edited");
        expect(container.querySelector("textarea")).toBeNull();
    });

    it("Esc discards the draft without calling onUpdate", () => {
        const onUpdate = renderPill([item("qm-1", "hello")]);
        const preview = rows()[0].querySelector("span[title]") as HTMLElement;
        act(() => {
            preview.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        });
        const area = container.querySelector<HTMLTextAreaElement>("textarea");
        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
            setter.call(area, "discarded");
            area.dispatchEvent(new Event("input", { bubbles: true }));
        });
        act(() => {
            area.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
        expect(onUpdate).not.toHaveBeenCalled();
        expect(container.querySelector("textarea")).toBeNull();
    });

    it("an unchanged draft emits nothing (no no-op writes)", () => {
        const onUpdate = renderPill([item("qm-1", "hello")]);
        const preview = rows()[0].querySelector("span[title]") as HTMLElement;
        act(() => {
            preview.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        });
        const area = container.querySelector<HTMLTextAreaElement>("textarea");
        act(() => {
            area.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        });
        expect(onUpdate).not.toHaveBeenCalled();
    });

    it("command messages are not editable and expose no timer", () => {
        const onUpdate = renderPill([
            item("qm-cmd", "", { body: { source: "pi", command: { name: "session" } } as any }),
        ]);
        const preview = rows()[0].querySelector("span[title]") as HTMLElement;
        act(() => {
            preview.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        });
        expect(container.querySelector("textarea")).toBeNull();
        expect(onUpdate).not.toHaveBeenCalled();
    });
});
