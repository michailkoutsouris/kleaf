import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useLineRows } from "./use-line-rows";

const blank = () => ({ item: "" });

describe("useLineRows", () => {
  it("keeps each line's key when another is removed, and one blank line at the end", () => {
    const { result } = renderHook(() => useLineRows(blank));
    act(() => result.current.reset([{ item: "a" }, { item: "b" }, { item: "c" }]));
    const [, second, third] = result.current.rows;

    act(() => result.current.remove(0));
    expect(result.current.rows.map((row) => row.key)).toEqual([second!.key, third!.key]);

    act(() => result.current.remove(0));
    act(() => result.current.remove(0));
    expect(result.current.rows).toEqual([expect.objectContaining({ item: "" })]);
  });

  it("fills the first blank line with a quick-added item, else adds it", () => {
    const { result } = renderHook(() => useLineRows(blank));
    const key = result.current.rows[0]!.key;
    act(() => result.current.fill({ item: "new" }, (row) => !row.item));
    expect(result.current.rows).toEqual([{ item: "new", key }]);
    act(() => result.current.fill({ item: "next" }, (row) => !row.item));
    expect(result.current.rows.map((row) => row.item)).toEqual(["new", "next"]);
  });

  it("can start with no lines, for a list filled by picking", () => {
    const { result } = renderHook(() => useLineRows(blank, { keepOne: false }));
    expect(result.current.rows).toEqual([]);
    act(() => result.current.add({ item: "a" }));
    act(() => result.current.remove(0));
    expect(result.current.rows).toEqual([]);
  });
});
