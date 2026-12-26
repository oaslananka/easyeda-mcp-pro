/** The account has no room for another project in the current month. */
export interface ProjectAllowanceRefusal {
  limit: number;
  /** When a new month starts and the count begins again. */
  resetsAt: string;
}

/**
 * How many different projects an account can work on per UTC month.
 *
 * Only a hosted installation with a billing service has one. A project that was
 * already counted keeps working for the rest of the month, whatever the limit is.
 */
export interface RemoteProjectAllowance {
  /** Looks only, so that nobody is asked to approve a call that would be refused. */
  check(userId: string, projectId: string): Promise<ProjectAllowanceRefusal | undefined>;
  /** Counts the project, unless it needs room that the account does not have. */
  use(userId: string, projectId: string): Promise<ProjectAllowanceRefusal | undefined>;
}

/** AI apps can see this text, so it must not advertise an upgrade. */
export function projectAllowanceMessage({ limit, resetsAt }: ProjectAllowanceRefusal): string {
  const projects = limit === 1 ? '1 EasyEDA project' : `${limit} different EasyEDA projects`;
  return `This Cloud account can work on ${projects} per month and has no room for another one. Projects already used this month keep working. The count starts again on ${resetsAt.slice(0, 10)} (UTC). The user can see it under Usage in their Cloud workspace.`;
}
