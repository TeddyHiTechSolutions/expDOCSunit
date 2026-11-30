import { Trash2, X } from 'lucide-react';
import React from 'react';
import { Button, Checkbox } from './primitives';

export function BulkSelectionBar({
  selectedCount,
  totalCount,
  itemLabel,
  itemLabelPlural,
  onSelectAll,
  onClear,
  onDeleteSelected,
  busy = false,
}: {
  selectedCount: number;
  totalCount: number;
  itemLabel: string;
  itemLabelPlural?: string;
  onSelectAll: () => void;
  onClear: () => void;
  onDeleteSelected: () => void;
  busy?: boolean;
}) {
  if (selectedCount <= 0) return null;

  const plural = itemLabelPlural || `${itemLabel}s`;
  const countLabel = selectedCount === 1 ? itemLabel : plural;
  const allSelected = totalCount > 0 && selectedCount >= totalCount;

  return (
    <div className="bg-blue-50/90 border border-blue-200 rounded-lg px-3 py-2.5 sm:px-3.5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 animate-in fade-in duration-150">
      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 min-w-0">
        <Checkbox
          checked={allSelected}
          indeterminate={selectedCount > 0 && !allSelected}
          onCheckedChange={(checked) => {
            if (checked) onSelectAll();
            else onClear();
          }}
          ariaLabel={allSelected ? `Deselect all ${plural}` : `Select all ${plural}`}
        />
        <span className="text-xs sm:text-sm font-semibold text-blue-950">
          {selectedCount} {countLabel} selected
        </span>
        {!allSelected && totalCount > 0 && (
          <button
            type="button"
            onClick={onSelectAll}
            className="text-xs font-medium text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
          >
            Select all {totalCount}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto shrink-0">
        <Button variant="outline" size="sm" onClick={onClear} disabled={busy} className="h-8 text-xs bg-white">
          <X className="h-3.5 w-3.5" />
          <span>Clear</span>
        </Button>
        <Button
          variant="destructive"
          size="sm"
          onClick={onDeleteSelected}
          loading={busy}
          className="h-8 text-xs"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Delete Selected ({selectedCount})</span>
        </Button>
      </div>
    </div>
  );
}
