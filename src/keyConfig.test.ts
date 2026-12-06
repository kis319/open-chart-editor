import { describe, expect, it } from "vitest";
import { bindingLabel, defaultKeyConfig, editorLaneForEvent, keyConflicts, matchShortcut, playtestLaneForEvent } from "./keyConfig";

const press = (code: string, mods: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {}) => ({
  code, ctrlKey: Boolean(mods.ctrl), metaKey: Boolean(mods.meta), shiftKey: Boolean(mods.shift), altKey: Boolean(mods.alt),
});

describe("key config", () => {
  const config = defaultKeyConfig();

  it("uses the default keys", () => {
    expect(editorLaneForEvent(config, 5, press("KeyW"))).toBe(1);
    expect(editorLaneForEvent(config, 7, press("Digit7"))).toBe(6);
    expect(playtestLaneForEvent(config, 5, "KeyJ")).toBe(2);
    expect(matchShortcut(config, "editor", press("KeyZ", { ctrl: true }))).toBe("undo");
    expect(matchShortcut(config, "editor", press("KeyZ", { meta: true, shift: true }))).toBe("redo");
    expect(matchShortcut(config, "playtest", press("Enter"))).toBe("playtestStart");
  });

  it("ignores Shift only for actions that use Shift themselves", () => {
    expect(matchShortcut(config, "editor", press("ArrowUp", { shift: true }))).toBe("cursorUp");
    expect(matchShortcut(config, "editor", press("Space", { shift: true }))).toBe("playPause");
    expect(matchShortcut(config, "editor", press("KeyA", { ctrl: true, shift: true }))).toBeUndefined();
  });

  it("does not place notes while a modifier is held", () => {
    expect(editorLaneForEvent(config, 5, press("KeyA", { ctrl: true }))).toBeUndefined();
  });

  it("uses custom keys and reports keys used twice", () => {
    const custom = { ...config, editorLanes: { ...config.editorLanes, 5: [["KeyA"], ["KeyM"], ["KeyS"], ["KeyE"], ["KeyD"]] } };
    expect(editorLaneForEvent(custom, 5, press("KeyM"))).toBe(1);
    expect(keyConflicts(custom, 5).some((item) => item.startsWith("M："))).toBe(true);
    expect(keyConflicts(config, 5)).toEqual([]);
  });

  it("初期設定はどのレーン数でもキーが重ならず、Tab でオートプレイを切り替える", () => {
    const config = defaultKeyConfig();
    for (let count = 1; count <= 10; count += 1) expect(keyConflicts(config, count)).toEqual([]);
    expect(matchShortcut(config, "playtest", press("Tab"))).toBe("playtestAuto");
  });

  it("labels keys", () => {
    expect(bindingLabel({ code: "KeyZ", mod: true, shift: true })).toMatch(/^(Ctrl|⌘)\+Shift\+Z$/);
    expect(bindingLabel({ code: "Semicolon" })).toBe(";");
  });
});
