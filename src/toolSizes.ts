/**
 * How many tokens each tool costs an AI app that lists it: its description and its input schema,
 * counted roughly as four characters a token. scripts/tool-sizes.mjs prints it; a test keeps a budget.
 */

export interface ListedTool {
  name: string;
  description?: string;
  inputSchema: unknown;
}

export interface ToolSize {
  name: string;
  description: number;
  schema: number;
  total: number;
}

const tokens = (text: string): number => Math.ceil(text.length / 4);

/** Each tool's size in tokens, biggest first, and the sum. */
export function toolSizes(tools: ListedTool[]): { tools: ToolSize[]; total: number } {
  const sized = tools.map((t) => {
    const description = tokens(t.description ?? "");
    const schema = tokens(JSON.stringify(t.inputSchema ?? {}));
    return { name: t.name, description, schema, total: description + schema };
  });
  sized.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return { tools: sized, total: sized.reduce((n, t) => n + t.total, 0) };
}

/** The sizes as a plain table, with a total line. */
export function sizeTable(sizes: { tools: ToolSize[]; total: number }): string {
  const sum = (k: "description" | "schema") => sizes.tools.reduce((n, t) => n + t[k], 0);
  const rows: [string, number, number, number][] = [
    ...sizes.tools.map((t) => [t.name, t.description, t.schema, t.total] as [string, number, number, number]),
    [`total (${sizes.tools.length} tools)`, sum("description"), sum("schema"), sizes.total],
  ];
  const width = Math.max(4, ...rows.map((r) => r[0].length));
  const line = (c: [string, string | number, string | number, string | number]) =>
    `${c[0].padEnd(width)}  ${String(c[1]).padStart(11)}  ${String(c[2]).padStart(6)}  ${String(c[3]).padStart(6)}`;
  return [line(["tool", "description", "schema", "total"]), ...rows.map(line)].join("\n");
}
