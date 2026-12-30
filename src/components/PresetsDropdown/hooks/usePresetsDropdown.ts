import { useState } from "react";
import { useSynthStore } from "@/store/synthStore";
import { presets, Preset, getCategories } from "@/data/presets";
import { convertPresetToStoreFormat } from "@/utils/data";
import { logger } from "@/utils/core";
import { useToast } from "@/components/Toast/hooks/useToast";
import { track } from "@vercel/analytics";
import { matchingPresetId } from "@/utils/presetIdentity";

export function usePresetsDropdown() {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const presetId = useSynthStore(state => state.presetId);
  const currentPreset = presets.find(preset => preset.id === presetId)?.name ?? null;
  const isModified = useSynthStore(state => Boolean(state.presetId && matchingPresetId(state.presetId, state) !== state.presetId));
  const [error, setError] = useState<string | null>(null);
  const loadPreset = useSynthStore((state) => state.loadPreset);
  const { showToast, removeToast } = useToast();

  const filteredPresets: Preset[] = (() => {
    const filtered =
      selectedCategory === "All"
        ? [...presets]
        : presets.filter((preset) => preset.category === selectedCategory);

    // Sort to put current preset at the top
    if (currentPreset) {
      return filtered.sort((a, b) => {
        if (a.id === presetId) return -1;
        if (b.id === presetId) return 1;
        return 0;
      });
    }

    return filtered;
  })();

  const handlePresetSelect = (preset: Preset) => {
    try {
      const presetParameters = convertPresetToStoreFormat(preset, useSynthStore.getState());
      loadPreset(presetParameters, preset.id);

      // Track preset usage
      track("preset_selected", {
        preset_name: preset.name,
        preset_category: preset.category,
      });

      setIsOpen(false);
      setError(null);
      removeToast("preset-load-error");
    } catch (error) {
      logger.error("Preset loading error:", error);
      const msg =
        "Failed to load preset. Please try another preset or reload the page.";
      setError(msg);
      removeToast("preset-load-error");
      showToast({ id: "preset-load-error", title: "Preset Error", description: msg, variant: "error" });
    }
  };

  const handleCategoryChange = (category: string) => {
    setSelectedCategory(category);
  };

  const clearActivePreset = () => useSynthStore.getState().clearPresetIdentity();

  return {
    isOpen,
    setIsOpen,
    selectedCategory,
    setSelectedCategory: handleCategoryChange,
    currentPreset,
    presetId,
    isModified,
    filteredPresets,
    handlePresetSelect,
    clearActivePreset,
    error,
    categories: ["All", ...getCategories()],
  };
}
