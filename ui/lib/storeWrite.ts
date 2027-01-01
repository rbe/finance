import { useEffect, useRef } from "react";
import { failedWrites } from "./failedWrites.ts";

/**
 * The write of a form without a save button. It rejects, so the form shows the
 * failure. A form that is gone shows nothing, so then the page does.
 */
export function useStoreWrite<T, Answer>(write: (value: T) => Promise<Answer>) {
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  return async (value: T): Promise<Answer> => {
    try {
      return await write(value);
    } catch (error) {
      if (gone.current) failedWrites.report(error);
      throw error;
    }
  };
}
