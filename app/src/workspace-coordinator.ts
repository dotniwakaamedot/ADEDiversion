/** Main-process coordination only. Callers perform path validation and process ownership checks. */
export type ReadKind = 'status' | 'changes' | 'diff';
export type SelectionReservation = Readonly<{ kind: 'selection' }>;
export type Session = Readonly<{ projectId: string; workspace: string; generation: number }>;
export type StopReservation = Readonly<{ kind: 'stop'; session: Session }>;
export type ReadReservation = Readonly<{ workspace: string; generation: number; kind: ReadKind }>;
export type TerminalState = 'idle' | 'starting' | 'running' | 'stopping' | 'uncertain';
export type UnverifiedChildren = Readonly<{ workspace: string; generation: number; sequence: number }>;

/**
 * Reservations are synchronous, identity-based capabilities. Never expose them to renderer IPC.
 * An external adapter must enforce trusted sender, validate paths, and own the actual process.
 */
export class WorkspaceCoordinator {
  private workspace: string | null = null;
  private generation = 0;
  private selection: SelectionReservation | null = null;
  private projectId: string | null = null;
  private readonly sessions = new Map<string, {
    session: Session; state: TerminalState; stop?: StopReservation; ptyExited: boolean;
  }>();
  private reads: Partial<Record<ReadKind, ReadReservation>> = {};
  private readonly unverified: UnverifiedChildren[] = [];

  current(): Readonly<{ projectId: string | null; workspace: string | null; generation: number; terminal: TerminalState; selecting: boolean; ptyExited: boolean }> {
    const slot = this.projectId ? this.sessions.get(this.projectId) : undefined;
    return { projectId: this.projectId, workspace: this.workspace, generation: this.generation,
      terminal: slot?.state ?? 'idle', selecting: this.selection !== null, ptyExited: slot?.ptyExited ?? false };
  }

  /** In-memory records only; callers must persist separately if history must survive app restart. */
  unverifiedHistory(): readonly UnverifiedChildren[] { return this.unverified.slice(); }

  reserveSelection(): SelectionReservation | null {
    if (this.selection || this.current().terminal === 'starting') return null;
    const reservation: SelectionReservation = Object.freeze({ kind: 'selection' });
    this.selection = reservation;
    // Invalidate in-flight reads even when the dialog is cancelled or fails.
    this.reads = {};
    return reservation;
  }

  isCurrentSelection(reservation: SelectionReservation, workspace: string | null, generation: number): boolean {
    return this.selection === reservation && this.workspace === workspace && this.generation === generation;
  }

  clearSelection(reservation: SelectionReservation): boolean {
    if (reservation !== this.selection) return false;
    this.workspace = null;
    this.projectId = null;
    this.generation++;
    this.selection = null;
    return true;
  }

  /** Commit only after the caller has validated and persisted the selected path. */
  finishSelection(reservation: SelectionReservation, workspace: string | null, projectId?: string): boolean {
    if (this.selection === null || reservation !== this.selection) return false;
    if (workspace !== null && (typeof workspace !== 'string' || workspace.length === 0)) {
      throw new TypeError('A committed workspace must be a nonempty validated path');
    }
    if (workspace !== null) {
      this.workspace = workspace;
      this.projectId = projectId ?? workspace;
      this.generation++;
    }
    this.selection = null;
    return true;
  }

  hasTerminal(projectId: string): boolean { return this.sessions.has(projectId); }
  get hasTerminals(): boolean { return this.sessions.size > 0; }
  get terminalCount(): number { return this.sessions.size; }

  reserveStart(): Session | null {
    if (this.selection || !this.projectId || this.sessions.has(this.projectId) || this.workspace === null) return null;
    const session = Object.freeze({ projectId: this.projectId, workspace: this.workspace, generation: this.generation });
    this.sessions.set(this.projectId, { session, state: 'starting', ptyExited: false });
    return session;
  }

  private owned(session: Session) {
    const slot = session && this.sessions.get(session.projectId);
    return slot && slot.session === session ? slot : undefined;
  }

  startSucceeded(session: Session): boolean {
    const slot = this.owned(session);
    if (slot?.state !== 'starting') return false;
    slot.state = 'running';
    return true;
  }

  startFailed(session: Session): boolean {
    return this.owned(session)?.state === 'starting' && this.terminalExited(session);
  }

  startUncertain(session: Session): boolean {
    const slot = this.owned(session);
    if (slot?.state !== 'starting') return false;
    slot.state = 'uncertain';
    return true;
  }

  reserveStop(session: Session): StopReservation | null {
    const slot = this.owned(session);
    if (!slot || slot.ptyExited || (slot.state !== 'running' && slot.state !== 'uncertain')) return null;
    slot.state = 'stopping';
    return slot.stop = Object.freeze({ kind: 'stop', session });
  }

  finishStop(reservation: StopReservation, confirmed: boolean): boolean {
    const slot = this.owned(reservation?.session);
    if (!slot || slot.stop !== reservation || slot.state !== 'stopping') return false;
    if (confirmed) return this.terminalExited(slot.session);
    slot.stop = undefined;
    slot.state = 'uncertain';
    return true;
  }

  /** Only release a confirmed process tree, a failed start, or an explicitly acknowledged exit. */
  terminalExited(session: Session): boolean {
    return !!this.owned(session) && this.sessions.delete(session.projectId);
  }

  markPtyExited(session: Session): boolean {
    const slot = this.owned(session);
    if (!slot || slot.ptyExited) return false;
    slot.ptyExited = true;
    slot.stop = undefined;
    slot.state = 'uncertain';
    return true;
  }

  /** The trusted main UI must obtain explicit confirmation before releasing this slot. */
  acknowledgeRemainingChildren(session: Session): boolean {
    if (!this.owned(session)?.ptyExited) return false;
    this.unverified.push(Object.freeze({ workspace: session.workspace, generation: session.generation, sequence: this.unverified.length + 1 }));
    return this.terminalExited(session);
  }

  beginRead(kind: ReadKind): ReadReservation | null {
    if (this.selection || this.workspace === null) return null;
    const reservation: ReadReservation = Object.freeze({ workspace: this.workspace, generation: this.generation, kind });
    this.reads[kind] = reservation;
    return reservation;
  }

  isCurrentRead(reservation: ReadReservation): boolean {
    return !this.selection && this.reads[reservation.kind] === reservation &&
      reservation.generation === this.generation && reservation.workspace === this.workspace;
  }
}
