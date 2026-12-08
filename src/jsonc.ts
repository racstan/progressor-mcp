// JSON with comments, as Claude Code allows in its settings files: read it, and change one value without losing the comments.

/**
 * JSON with comments (line and block comments) and trailing commas, as Claude Code allows in its settings files,
 * turned into plain JSON. Text inside strings is left alone. Only for reading: files Progressor writes
 * are read strictly, so a comment is never lost by rewriting the file.
 */
export function stripJsonComments(raw: string): string {
  let out = "";
  let i = 0;
  while (i < raw.length) {
    const c = raw[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < raw.length && raw[j] !== '"') j += raw[j] === "\\" ? 2 : 1;
      out += raw.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && raw[i + 1] === "/") {
      while (i < raw.length && raw[i] !== "\n") i++;
    } else if (c === "/" && raw[i + 1] === "*") {
      const end = raw.indexOf("*/", i + 2);
      i = end < 0 ? raw.length : end + 2;
    } else if (c === ",") {
      let j = i + 1;
      while (j < raw.length && /\s/.test(raw[j]!)) j++;
      if (raw[j] !== "}" && raw[j] !== "]") out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

interface Prop {
  key: string;
  keyStart: number;
  node: Node;
}
interface Node {
  start: number;
  end: number;
  props?: Prop[];
}

/** Where each value and property sits in the text, so one can be changed and the rest left byte for byte. */
function locate(raw: string): Node | undefined {
  let i = 0;
  const skip = () => {
    for (;;) {
      while (i < raw.length && /\s/.test(raw[i]!)) i++;
      if (raw[i] === "/" && raw[i + 1] === "/") while (i < raw.length && raw[i] !== "\n") i++;
      else if (raw[i] === "/" && raw[i + 1] === "*") {
        const end = raw.indexOf("*/", i + 2);
        i = end < 0 ? raw.length : end + 2;
      } else return;
    }
  };
  const string = (): string => {
    const start = i++;
    while (i < raw.length && raw[i] !== '"') i += raw[i] === "\\" ? 2 : 1;
    i++;
    return JSON.parse(raw.slice(start, i)) as string;
  };
  const value = (): Node => {
    skip();
    const start = i;
    const c = raw[i];
    if (c === "{") {
      const props: Prop[] = [];
      i++;
      for (;;) {
        skip();
        if (raw[i] === "}") break;
        if (raw[i] !== '"') throw new Error("not JSON");
        const keyStart = i;
        const key = string();
        skip();
        if (raw[i++] !== ":") throw new Error("not JSON");
        props.push({ key, keyStart, node: value() });
        skip();
        if (raw[i] === ",") i++;
        else if (raw[i] !== "}") throw new Error("not JSON");
      }
      i++;
      return { start, end: i, props };
    }
    if (c === "[") {
      i++;
      for (;;) {
        skip();
        if (raw[i] === "]") break;
        value();
        skip();
        if (raw[i] === ",") i++;
        else if (raw[i] !== "]") throw new Error("not JSON");
      }
      i++;
      return { start, end: i };
    }
    if (c === '"') {
      string();
      return { start, end: i };
    }
    while (i < raw.length && /[^\s,\]}/]/.test(raw[i]!)) i++;
    if (i === start) throw new Error("not JSON");
    return { start, end: i };
  };
  skip();
  if (i >= raw.length) return undefined;
  const root = value();
  skip();
  if (i < raw.length) throw new Error("not JSON");
  return root;
}

const lineIndent = (raw: string, pos: number) => /^[ \t]*/.exec(raw.slice(raw.lastIndexOf("\n", pos - 1) + 1))![0];
const indented = (value: unknown, indent: string) => JSON.stringify(value, null, 2).split("\n").join(`\n${indent}`);
const nested = (path: (string | number)[], value: unknown): unknown => path.reduceRight<unknown>((v, k) => ({ [k]: v }), value);

/**
 * `raw` with the property at `path` (object keys only) set to `value`, or taken out when `value` is undefined.
 * Comments, spacing and every other property stay exactly as they were. Throws when `raw` is not JSON with comments.
 */
export function jsoncSet(raw: string, path: string[], value: unknown): string {
  const root = locate(raw);
  if (!root) return value === undefined ? raw : `${JSON.stringify(nested(path, value), null, 2)}\n`;
  if (!root.props) throw new Error("not an object");
  let node = root;
  for (let depth = 0; depth < path.length; depth++) {
    const key = path[depth]!;
    const prop = node.props?.find((p) => p.key === key);
    const last = depth === path.length - 1;
    if (!prop) {
      if (value === undefined) return raw;
      const rest = path.slice(depth);
      return insert(raw, node, rest[0]!, nested(rest.slice(1), value));
    }
    if (last) {
      if (value === undefined) return remove(raw, node, prop);
      return raw.slice(0, prop.node.start) + indented(value, lineIndent(raw, prop.keyStart)) + raw.slice(prop.node.end);
    }
    if (!prop.node.props) {
      if (value === undefined) return raw;
      throw new Error(`"${key}" is not an object`);
    }
    node = prop.node;
  }
  return raw;
}

function insert(raw: string, obj: Node, key: string, value: unknown): string {
  const props = obj.props!;
  const closeIndent = lineIndent(raw, obj.start);
  const member = (indent: string) => `${indent}${JSON.stringify(key)}: ${indented(value, indent)}`;
  if (props.length === 0) {
    const indent = `${closeIndent}  `;
    // Comments inside an empty object stay: the member goes in right after the brace.
    if (raw.slice(obj.start + 1, obj.end - 1).trim() !== "") return `${raw.slice(0, obj.start + 1)}\n${member(indent)}${raw.slice(obj.start + 1)}`;
    return `${raw.slice(0, obj.start + 1)}\n${member(indent)}\n${closeIndent}${raw.slice(obj.end - 1)}`;
  }
  const lastProp = props[props.length - 1]!;
  const indent = lineIndent(raw, lastProp.keyStart);
  const after = /^\s*,/.exec(raw.slice(lastProp.node.end));
  if (after) {
    const at = lastProp.node.end + after[0].length;
    return `${raw.slice(0, at)}\n${member(indent)},${raw.slice(at)}`;
  }
  return `${raw.slice(0, lastProp.node.end)},\n${member(indent)}${raw.slice(lastProp.node.end)}`;
}

function remove(raw: string, obj: Node, prop: Prop): string {
  const props = obj.props!;
  let start = prop.keyStart;
  let end = prop.node.end;
  const comma = /^[ \t]*,/.exec(raw.slice(end));
  if (comma) end += comma[0].length;
  else {
    const before = props[props.indexOf(prop) - 1];
    if (before) start = before.node.end + raw.slice(before.node.end, start).indexOf(",");
  }
  // A line comment after it on the same line goes with it only when it is the whole line's tail.
  const lineStart = raw.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = raw.indexOf("\n", end);
  const tail = raw.slice(end, lineEnd < 0 ? raw.length : lineEnd);
  if (/^[ \t]*$/.test(raw.slice(lineStart, start)) && /^[ \t\r]*$/.test(tail)) {
    start = lineStart;
    end = lineEnd < 0 ? raw.length : lineEnd + 1;
  }
  return raw.slice(0, start) + raw.slice(end);
}
