// id: ADR-2027-01-01-n4s
import { renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { failedWrites } from "./failedWrites.ts";
import { useStoreWrite } from "./storeWrite.ts";

afterEach(() => failedWrites.clear());

const refuse = () => Promise.reject(new Error("nein"));

it("rejects and leaves the failure to the open form", async () => {
  const { result } = renderHook(() => useStoreWrite(refuse));

  await expect(result.current(1)).rejects.toThrow("nein");
  expect(failedWrites.read()).toEqual([]);
});

it("also gives the failure to the page when the form is gone", async () => {
  const { result, unmount } = renderHook(() => useStoreWrite(refuse));
  const write = result.current(1);
  unmount();

  await expect(write).rejects.toThrow("nein");
  expect(failedWrites.read()).toHaveLength(1);
});
