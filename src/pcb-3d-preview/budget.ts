/** The geometry is valid but larger than the preview accepts; a smaller export may work. */
export class PreviewBudgetError extends Error {
  readonly code = 'PREVIEW_TOO_LARGE';
}

export function overBudget(what: string): never {
  throw new PreviewBudgetError(`Native ${what} exceeds the preview budget.`);
}
