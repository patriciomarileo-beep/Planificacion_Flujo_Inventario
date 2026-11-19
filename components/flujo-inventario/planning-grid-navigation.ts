import type { KeyboardEvent } from 'react';

const cellSelector = 'td[data-planning-cell]';
const inputSelector = 'input[type="number"]:not(:disabled)';

function focusCell(cell: HTMLTableCellElement) {
  const input = cell.querySelector<HTMLInputElement>(inputSelector);
  const target = input ?? cell;
  target.focus({ preventScroll: true });
  if (input) input.select();
  cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function focusPlanningGrid(root: HTMLElement) {
  // Finish the browser's focus event before transferring focus into the table.
  queueMicrotask(() => {
    if (root.ownerDocument.activeElement !== root) return;
    const first = root.querySelector<HTMLTableCellElement>(`tbody ${cellSelector}`);
    if (first) focusCell(first);
  });
}

export function navigatePlanningGrid(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing || event.defaultPrevented) return;
  const root = event.currentTarget;
  const target = event.target as HTMLElement;
  if (target.closest('button, select, textarea')) return;
  const cell = target.closest<HTMLTableCellElement>(cellSelector);
  if (!cell || !root.contains(cell)) return;
  const input = cell.querySelector<HTMLInputElement>(inputSelector);
  if (event.key === 'F2' && input) {
    event.preventDefault();
    input.setAttribute('data-planning-editing', 'true');
    input.focus();
    return;
  }
  if (event.key === 'Escape' && input?.hasAttribute('data-planning-editing')) {
    event.preventDefault();
    input.removeAttribute('data-planning-editing');
    input.select();
    return;
  }
  if (input?.hasAttribute('data-planning-editing') && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;
  const horizontal = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
  const vertical = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' || event.key === 'Enter' ? event.key === 'Enter' && event.shiftKey ? -1 : 1 : 0;
  if (!horizontal && !vertical) return;
  // Prevent native number-input increments, including at the edges of the sheet.
  event.preventDefault();
  const rows = Array.from(root.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    .map(row => Array.from(row.querySelectorAll<HTMLTableCellElement>(cellSelector)))
    .filter(cells => cells.length > 0);
  const rowIndex = rows.findIndex(cells => cells.includes(cell));
  if (rowIndex < 0) return;
  const columnIndex = rows[rowIndex].indexOf(cell);
  let next: HTMLTableCellElement | undefined;
  if (horizontal) next = rows[rowIndex][columnIndex + horizontal];
  else {
    for (let index = rowIndex + vertical; index >= 0 && index < rows.length; index += vertical) {
      next = rows[index].find(candidate => candidate.cellIndex === cell.cellIndex);
      if (next) break;
    }
  }
  if (next) {
    input?.removeAttribute('data-planning-editing');
    focusCell(next);
  }
}
