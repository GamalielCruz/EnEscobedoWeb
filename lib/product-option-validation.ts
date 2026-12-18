export function hasEmptyProductOptionLabels(optionGroups: unknown): boolean {
  if (optionGroups == null) return false;
  if (!Array.isArray(optionGroups)) return true;

  return optionGroups.some((group) => {
    if (!group || typeof group !== "object") return true;
    const options = (group as { options?: unknown }).options;
    if (!Array.isArray(options)) return false;

    return options.some((option) => {
      if (!option || typeof option !== "object") return true;
      const label = (option as { label?: unknown }).label;
      return typeof label !== "string" || label.trim().length === 0;
    });
  });
}
