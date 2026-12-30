import { Dropdown } from "@/components/Dropdown";
import { Preset } from "@/data/presets";
import { cn } from "@/utils";
import styles from "../PresetsDropdown.module.css";

type PresetListProps = {
  presets: Preset[];
  presetId: string | null | undefined;
  isModified: boolean;
  onSelect: (preset: Preset) => void;
};

export function PresetList({
  presets,
  presetId,
  isModified,
  onSelect,
}: PresetListProps) {
  return (
    <div
      className={cn(styles.presetList, "dropdown-scrollable-list")}
      data-preset-count={presets.length}
    >
      {presets.map((preset) => (
        <Dropdown.Item
          key={preset.id}
          role="option"
          aria-selected={presetId === preset.id}
          className="dropdown-option"
        >
          <Dropdown.ItemButton
            onClick={() => onSelect(preset)}
            className={cn(
              styles.presetButton,
              "dropdown-button",
              presetId === preset.id && "selected"
            )}
          >
            <div className={styles.presetHeader}>
              <div className="dropdown-label-container">
                <span className={cn(styles.presetName, "dropdown-label")}>
                  {preset.name}
                </span>
                {presetId === preset.id && (
                  <span className={isModified ? cn("inactive-label", styles.modifiedLabel) : "active-label"}>{isModified ? "Modified" : "Active"}</span>
                )}
              </div>
              <span className={cn(styles.presetCategory, "dropdown-label")}>
                {preset.category}
              </span>
            </div>
            <p className={cn(styles.presetDescription, "dropdown-description")}>
              {preset.description}
            </p>
          </Dropdown.ItemButton>
        </Dropdown.Item>
      ))}
    </div>
  );
}
