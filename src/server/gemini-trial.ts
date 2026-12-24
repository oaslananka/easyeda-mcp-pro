/**
 * Temporary trial, to be reverted: the Gemini app lists the tools and then never
 * calls one. Serving it a short read-only list shows whether the full list is
 * the reason. Other clients are unaffected.
 */
const TRIAL_TOOLS: ReadonlySet<string> = new Set([
  'easyeda_health_check',
  'easyeda_bridge_status',
  'easyeda_project_list',
  'easyeda_schematic_components',
  'easyeda_schematic_nets',
  'easyeda_bom_generate',
]);

export function geminiTrialTools(userAgent: string | undefined): ReadonlySet<string> | undefined {
  return userAgent === 'Google' ? TRIAL_TOOLS : undefined;
}
