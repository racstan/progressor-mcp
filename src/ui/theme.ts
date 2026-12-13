// The dashboard's themes: Light (colourful), Dark (greys only) and System (Light or Dark, following the computer).
// A browser that saved "vibrant" (the old colourful theme) or "light" (the old grey one) now opens as Light.
export type Theme = "light" | "dark" | "system";
export type Shown = "light" | "dark";

/** What a stored value means today; undefined when nothing, or nothing known, was saved. */
export function savedTheme(raw: string | null | undefined): Theme | undefined {
  if (raw === "light" || raw === "vibrant") return "light";
  if (raw === "dark" || raw === "system") return raw;
  return undefined;
}

/** The look to show: Light unless Dark was picked, or System was picked and the computer is dark. */
export function resolveTheme(raw: string | null | undefined, systemDark: boolean): Shown {
  const t = savedTheme(raw);
  return t === "dark" || (t === "system" && systemDark) ? "dark" : "light";
}
