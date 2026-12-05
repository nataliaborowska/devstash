"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getCodeLanguageLabel, getCodeLanguageOptions } from "@/lib/code-language";

// Base UI treats an empty string as a real value, so "no language" uses a sentinel.
const NONE_VALUE = "__none__";

interface LanguageSelectProps {
  id?: string;
  /** Language option value (Monaco id), or "" for none. */
  value: string;
  onChange: (value: string) => void;
  /** Label for the "no language" option, e.g. "None (shell)" for commands. */
  noneLabel?: string;
  disabled?: boolean;
}

export function LanguageSelect({ id, value, onChange, noneLabel = "None", disabled }: LanguageSelectProps) {
  const options = getCodeLanguageOptions(value);

  return (
    <Select
      value={value || NONE_VALUE}
      onValueChange={(next) => onChange(!next || next === NONE_VALUE ? "" : String(next))}
      disabled={disabled}
    >
      <SelectTrigger id={id} className="w-full">
        <SelectValue>
          {(selected: string) => (selected === NONE_VALUE ? noneLabel : getCodeLanguageLabel(selected))}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="scrollbar-thin max-h-72">
        <SelectItem value={NONE_VALUE}>{noneLabel}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
