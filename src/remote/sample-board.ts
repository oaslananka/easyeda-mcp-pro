export type SampleBoardResponse = { ok: true; result: unknown } | { ok: false; message: string };

/**
 * A recorded design that an account can read without linking an editor.
 *
 * It is an explicit account choice. The gateway never falls back to it when an
 * editor is missing or offline, because its results describe another design.
 */
export interface RemoteSampleBoard {
  readonly projectId: string;
  isActive(userId: string): boolean;
  start(userId: string): void;
  end(userId: string): void;
  respond(userId: string, method: string, params: unknown): SampleBoardResponse;
}

/** Never the ID of a paired extension session: those start with `sess_`. */
export const SAMPLE_BOARD_SESSION_ID = 'sample-board';

export const SAMPLE_BOARD_NOTICE =
  "This result is from the EasyEDA MCP Pro sample board, a recorded demo design with faults planted on purpose. It is not the user's own design. Say so when you report it. To check their own board, the user links EasyEDA in their Cloud account.";
