import { TOOLS_PATH, type Tool, type ToolList } from "@rbe/orgme-contract";
import { Router } from "express";
import type { Request, Response } from "express";
import type { FinanceTool } from "./financeTool.ts";
import { FINANCE_TOOLS } from "./financeTools.ts";

/** Where each tool has its route: `POST /api/assistant/<name>`. */
export const ASSISTANT_PATH = "/api/assistant";

function listed({ name, description, kind, input }: FinanceTool): Tool {
  return {
    name,
    description,
    input,
    method: "POST",
    path: `${ASSISTANT_PATH}/${name}`,
    kind,
    external: false,
  };
}

export const toolListRouter = Router();

toolListRouter.get(TOOLS_PATH, (_req: Request, res: Response<ToolList>) => {
  res.json({ tools: FINANCE_TOOLS.map(listed) });
});

export const assistantRouter = Router();

assistantRouter.post("/:tool", (req: Request, res: Response) => {
  const tool = FINANCE_TOOLS.find(({ name }) => name === req.params.tool);
  if (!tool) return void res.status(404).json({ error: "There is no tool with this name." });
  const answer = tool.invoke(req.body ?? {});
  res.status("error" in answer ? 422 : 200).json(answer);
});
