// Common aliases users type for an item's language, mapped to Monaco language ids.
const MONACO_LANGUAGE_ALIASES: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  node: "javascript",
  ts: "typescript",
  tsx: "typescript",
  py: "python",
  rb: "ruby",
  rs: "rust",
  golang: "go",
  cs: "csharp",
  "c#": "csharp",
  "c++": "cpp",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  ps: "powershell",
  ps1: "powershell",
  pwsh: "powershell",
  yml: "yaml",
  md: "markdown",
  htm: "html",
  kt: "kotlin",
  dockerfile: "dockerfile",
  docker: "dockerfile",
  postgres: "pgsql",
  postgresql: "pgsql",
  text: "plaintext",
  txt: "plaintext",
};

export interface CodeLanguageOption {
  /** Monaco language id, stored as the item's language. */
  value: string;
  label: string;
}

// Languages offered in the Language dropdown, sorted by label.
export const CODE_LANGUAGE_OPTIONS: readonly CodeLanguageOption[] = [
  { value: "c", label: "C" },
  { value: "csharp", label: "C#" },
  { value: "cpp", label: "C++" },
  { value: "css", label: "CSS" },
  { value: "dockerfile", label: "Dockerfile" },
  { value: "go", label: "Go" },
  { value: "graphql", label: "GraphQL" },
  { value: "html", label: "HTML" },
  { value: "java", label: "Java" },
  { value: "javascript", label: "JavaScript" },
  { value: "json", label: "JSON" },
  { value: "kotlin", label: "Kotlin" },
  { value: "markdown", label: "Markdown" },
  { value: "php", label: "PHP" },
  { value: "plaintext", label: "Plain text" },
  { value: "pgsql", label: "PostgreSQL" },
  { value: "powershell", label: "PowerShell" },
  { value: "python", label: "Python" },
  { value: "ruby", label: "Ruby" },
  { value: "rust", label: "Rust" },
  { value: "scss", label: "SCSS" },
  { value: "shell", label: "Shell" },
  { value: "sql", label: "SQL" },
  { value: "swift", label: "Swift" },
  { value: "typescript", label: "TypeScript" },
  { value: "xml", label: "XML" },
  { value: "yaml", label: "YAML" },
];

/**
 * Maps a stored language to a dropdown value: known options and their aliases resolve
 * to the option's Monaco id, unknown free-text languages are kept as typed, empty is "".
 */
export function toLanguageOptionValue(language: string | null | undefined): string {
  const trimmed = language?.trim() ?? "";
  if (!trimmed) return "";
  const monaco = toMonacoLanguage(trimmed);
  return CODE_LANGUAGE_OPTIONS.some((option) => option.value === monaco) ? monaco : trimmed;
}

/** Dropdown options, plus the current value when it isn't a known language so it isn't lost. */
export function getCodeLanguageOptions(current: string): readonly CodeLanguageOption[] {
  if (!current || CODE_LANGUAGE_OPTIONS.some((option) => option.value === current)) {
    return CODE_LANGUAGE_OPTIONS;
  }
  return [...CODE_LANGUAGE_OPTIONS, { value: current, label: current }];
}

export function getCodeLanguageLabel(value: string): string {
  return CODE_LANGUAGE_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

// Item types whose content is shown and edited in the code editor instead of a textarea.
export const CODE_ITEM_TYPES: readonly string[] = ["snippet", "command"];

// Commands without a language are highlighted as shell.
export function getFallbackCodeLanguage(typeName: string) {
  return typeName === "command" ? "shell" : "plaintext";
}

/** Label for the "no language" dropdown option, naming the highlighting it falls back to. */
export function getNoLanguageLabel(typeName: string) {
  return typeName === "command" ? "None (shell)" : "None (plain text)";
}

export function toMonacoLanguage(language: string | null | undefined, fallback = "plaintext") {
  const normalized = language?.trim().toLowerCase();
  if (!normalized) return fallback;
  return MONACO_LANGUAGE_ALIASES[normalized] ?? normalized;
}
