import { getTooltipDescription } from "@/data/tooltipDescriptions";

export function getTooltipContent(key: string): string {
  const description = getTooltipDescription(key);
  return description || "";
}
