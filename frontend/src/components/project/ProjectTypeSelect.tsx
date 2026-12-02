import React from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HYBRID_COMBINATIONS, type ProjectTypeSelection } from "@/constants/projectTypes";

interface ProjectTypeSelectProps {
  value: ProjectTypeSelection;
  onValueChange: (value: ProjectTypeSelection) => void;
  disabled?: boolean;
}

/** Project type picker: single technologies plus the allowed hybrid combinations. */
export const ProjectTypeSelect: React.FC<ProjectTypeSelectProps> = ({ value, onValueChange, disabled }) => (
  <Select value={value} onValueChange={onValueChange} disabled={disabled}>
    <SelectTrigger>
      <SelectValue placeholder="Select project type" />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value="solar">Solar Project</SelectItem>
      <SelectItem value="bess">BESS Project</SelectItem>
      <SelectItem value="datacenter">Datacenter Project</SelectItem>
      <SelectSeparator />
      <SelectGroup>
        <SelectLabel>Hybrid Project</SelectLabel>
        {HYBRID_COMBINATIONS.map((combo) => (
          <SelectItem key={combo.id} value={combo.id}>
            {combo.label}
          </SelectItem>
        ))}
      </SelectGroup>
    </SelectContent>
  </Select>
);
