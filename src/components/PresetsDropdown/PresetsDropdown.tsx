import { usePresetsDropdown } from "./hooks/usePresetsDropdown";
import { CategoryFilter, PresetList } from "./components";
import { Dropdown } from "@/components/Dropdown";
import { SlidersHorizontal } from "lucide-react";
import "@/styles/dropdown-shared.css";

function PresetsDropdown({ disabled }: { disabled: boolean }) {
  const {
    isOpen,
    setIsOpen,
    selectedCategory,
    setSelectedCategory,
    currentPreset,
    presetId,
    isModified,
    handlePresetSelect,
    categories,
    filteredPresets,
  } = usePresetsDropdown();

  return (
    <div className="dropdown-container" data-onboarding="presets">
      <Dropdown.Root
        isOpen={isOpen}
        onToggle={() => setIsOpen(!isOpen)}
        ariaLabel={`Select a preset: ${currentPreset ? `${currentPreset}, ${isModified ? "Modified" : "Active"}` : "Custom patch"}`}
        ariaExpanded={isOpen}
        ariaHasPopup="listbox"
        className="dropdown-wrapper"
      >
        <Dropdown.Trigger
          disabled={disabled}
          segmented={true}
          icon={<SlidersHorizontal />}
        >
          <span>Presets</span>
        </Dropdown.Trigger>
        <Dropdown.Content>
          <CategoryFilter
            selectedCategory={selectedCategory}
            categories={categories}
            onChange={setSelectedCategory}
          />
          <Dropdown.Listbox
            aria-label="Available presets"
            options={filteredPresets.map((preset) => ({ id: preset.name }))}
            optionCount={filteredPresets.length}
          >
            <PresetList
              presets={filteredPresets}
              presetId={presetId}
              isModified={isModified}
              onSelect={handlePresetSelect}
            />
          </Dropdown.Listbox>
        </Dropdown.Content>
      </Dropdown.Root>
    </div>
  );
}

export default PresetsDropdown;
