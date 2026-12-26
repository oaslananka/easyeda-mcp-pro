/** Google publishes the client document of its Gemini app on this origin. */
export const GEMINI_CLIENT_ORIGIN = 'https://accountlinking.google.com';

/**
 * The checks a person asks for in a chat. Google recommends 10 to 20 tools and
 * flags servers that list dozens, so its app gets these instead of all of them.
 */
const GEMINI_TOOLS: ReadonlySet<string> = new Set([
  'easyeda_bridge_status',
  'easyeda_project_list',
  'easyeda_document_activate',
  'easyeda_schematic_components',
  'easyeda_schematic_nets',
  'easyeda_schematic_net_detail',
  'easyeda_erc_run',
  'easyeda_semantic_erc_auto',
  'easyeda_drc_run',
  'easyeda_engineering_review',
  'easyeda_bom_generate',
  'easyeda_bom_quality_report',
  'easyeda_bom_sourcing',
  'easyeda_board_dimensions',
  'easyeda_board_stackup',
  'easyeda_board_design_rules',
  'easyeda_pcb_components',
  'easyeda_canvas_capture',
]);

/**
 * The tools to list for a signed-in AI app, or undefined for every tool.
 * `clientId` must come from a verified access token. This only shortens the
 * list: scopes, pairing and approval still decide what a call may do.
 */
export function hostedClientTools(clientId: string | undefined): ReadonlySet<string> | undefined {
  if (!clientId || !URL.canParse(clientId)) return undefined;
  return new URL(clientId).origin === GEMINI_CLIENT_ORIGIN ? GEMINI_TOOLS : undefined;
}
