import { createDepotTools, createHaushaltsbuchTools } from "../ledger/aiTools.ts";
import {
  createDepotWriteTools,
  createHaushaltsbuchWriteTools,
  createRecurringRuleReadTools,
} from "../ledger/aiWriteTools.ts";
import type { FinanceTool } from "./financeTool.ts";

/** Every tool that this subsystem offers to the OrgMe assistant (ADR-0007). */
export const FINANCE_TOOLS: readonly FinanceTool[] = [
  ...createHaushaltsbuchTools(),
  ...createRecurringRuleReadTools(),
  ...createHaushaltsbuchWriteTools(),
  ...createDepotTools(),
  ...createDepotWriteTools(),
];
