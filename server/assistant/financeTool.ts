import type { ToolKind } from "@rbe/orgme-contract";
import { z } from "zod";

/**
 * One function that the OrgMe assistant may call (ADR-0007, rule 17 of
 * rbe/orgme-contract). `run` gets checked arguments and answers a plain
 * object. A request that it refuses comes back as `{ error }`, never as a
 * throw.
 */
export interface FinanceTool {
  name: string;
  description: string;
  kind: ToolKind;
  /** The arguments as a JSON Schema of type object. */
  input: Record<string, unknown>;
  /** Checks the arguments, then runs the tool. */
  invoke(args: unknown): object;
}

interface ToolFacts<Schema extends z.ZodObject> {
  name: string;
  description: string;
  kind: ToolKind;
  schema: Schema;
}

function inputSchema(schema: z.ZodObject): Record<string, unknown> {
  const { $schema: _dialect, ...input } = z.toJSONSchema(schema, { io: "input" });
  return input;
}

/** Names the first wrong argument. The text holds no value of the request. */
function argumentProblem(error: z.ZodError): string {
  const issue = error.issues[0];
  const where = issue?.path.join(".") || "arguments";
  return `${where}: ${issue?.message ?? "not valid"}`;
}

export function financeTool<Schema extends z.ZodObject>(
  run: (args: z.infer<Schema>) => object,
  { name, description, kind, schema }: ToolFacts<Schema>,
): FinanceTool {
  return {
    name,
    description,
    kind,
    input: inputSchema(schema),
    invoke(args) {
      const parsed = schema.safeParse(args);
      return parsed.success ? run(parsed.data) : { error: argumentProblem(parsed.error) };
    },
  };
}
