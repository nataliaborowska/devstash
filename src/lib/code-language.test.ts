import { describe, expect, it } from "vitest";
import {
  CODE_ITEM_TYPES,
  CODE_LANGUAGE_OPTIONS,
  getCodeLanguageLabel,
  getCodeLanguageOptions,
  getFallbackCodeLanguage,
  getNoLanguageLabel,
  toLanguageOptionValue,
  toMonacoLanguage,
} from "@/lib/code-language";

describe("toMonacoLanguage", () => {
  it.each([
    ["ts", "typescript"],
    ["js", "javascript"],
    ["py", "python"],
    ["bash", "shell"],
    ["zsh", "shell"],
    ["yml", "yaml"],
    ["postgresql", "pgsql"],
  ])("maps the alias %s to %s", (alias, expected) => {
    expect(toMonacoLanguage(alias)).toBe(expected);
  });

  it("trims and lowercases the language before mapping", () => {
    expect(toMonacoLanguage("  TS ")).toBe("typescript");
    expect(toMonacoLanguage("Python")).toBe("python");
  });

  it("passes unknown languages through normalized", () => {
    expect(toMonacoLanguage("TypeScript")).toBe("typescript");
    expect(toMonacoLanguage("sql")).toBe("sql");
  });

  it.each([null, undefined, "", "   "])("returns plaintext for empty language %j", (language) => {
    expect(toMonacoLanguage(language)).toBe("plaintext");
  });

  it("uses the given fallback for empty languages", () => {
    expect(toMonacoLanguage(null, "shell")).toBe("shell");
    expect(toMonacoLanguage("ts", "shell")).toBe("typescript");
  });
});

describe("getFallbackCodeLanguage", () => {
  it("highlights commands as shell", () => {
    expect(getFallbackCodeLanguage("command")).toBe("shell");
  });

  it("falls back to plaintext for other types", () => {
    expect(getFallbackCodeLanguage("snippet")).toBe("plaintext");
  });
});

describe("CODE_ITEM_TYPES", () => {
  it("covers only snippets and commands", () => {
    expect(CODE_ITEM_TYPES).toEqual(["snippet", "command"]);
  });
});

describe("CODE_LANGUAGE_OPTIONS", () => {
  it("is sorted by label with unique values", () => {
    const labels = CODE_LANGUAGE_OPTIONS.map((option) => option.label);
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
    const values = CODE_LANGUAGE_OPTIONS.map((option) => option.value);
    expect(new Set(values).size).toBe(values.length);
  });

  it("uses Monaco ids that the alias map resolves to themselves", () => {
    for (const { value } of CODE_LANGUAGE_OPTIONS) {
      expect(toMonacoLanguage(value)).toBe(value);
    }
  });
});

describe("toLanguageOptionValue", () => {
  it.each([null, undefined, "", "   "])("returns an empty value for %j", (language) => {
    expect(toLanguageOptionValue(language)).toBe("");
  });

  it.each([
    ["typescript", "typescript"],
    ["TS", "typescript"],
    [" bash ", "shell"],
    ["postgres", "pgsql"],
    ["Dockerfile", "dockerfile"],
  ])("maps %j to the known option %j", (language, expected) => {
    expect(toLanguageOptionValue(language)).toBe(expected);
  });

  it("keeps unknown languages as typed (trimmed)", () => {
    expect(toLanguageOptionValue("  Elixir ")).toBe("Elixir");
  });
});

describe("getCodeLanguageOptions", () => {
  it("returns the known options for empty or known values", () => {
    expect(getCodeLanguageOptions("")).toBe(CODE_LANGUAGE_OPTIONS);
    expect(getCodeLanguageOptions("python")).toBe(CODE_LANGUAGE_OPTIONS);
  });

  it("appends an unknown current value so it isn't lost", () => {
    const options = getCodeLanguageOptions("Elixir");
    expect(options).toHaveLength(CODE_LANGUAGE_OPTIONS.length + 1);
    expect(options.at(-1)).toEqual({ value: "Elixir", label: "Elixir" });
  });
});

describe("getCodeLanguageLabel", () => {
  it("returns the option label for known values and the value otherwise", () => {
    expect(getCodeLanguageLabel("csharp")).toBe("C#");
    expect(getCodeLanguageLabel("Elixir")).toBe("Elixir");
  });
});

describe("getNoLanguageLabel", () => {
  it("names the fallback highlighting", () => {
    expect(getNoLanguageLabel("command")).toBe("None (shell)");
    expect(getNoLanguageLabel("snippet")).toBe("None (plain text)");
  });
});
