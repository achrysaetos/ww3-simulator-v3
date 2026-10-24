// Boundary: the built snapshot file (JSON written by the data scripts) becomes domain
// types here, and nowhere else. Wire shapes stay private to this file.
//
// Every number in the file carries a label. Labels are kept beside the values in
// SnapshotLabels so the lens can show "sourced: NBS 2024 yearbook table 3-1" on hover
// and the harness can report which starting values were guesses.

import type { Day, KindId, Label, OwnerId, RegionId } from './ids';
import type { Rules } from './rules';
import type { Geography, State, Structure } from './world';

/** Parse errors name the JSON path, so a data script bug points at its own output. */
export interface SnapshotError {
  readonly path: string;
  readonly problem: string;
}

export interface SnapshotLabels {
  /** Label of each starting amount, by static cell. Most cells share a few labels, so this is an index into `labels`. */
  readonly cellLabel: Uint16Array;
  readonly labels: readonly Label[];
  readonly attributeLabel: ReadonlyMap<string, Label>;
}

export interface World0 {
  readonly date: string;           // ISO date of the snapshot
  readonly day: Day;               // always 0
  readonly geo: Geography;
  readonly structure: Structure;   // every Stamped fact has by = the snapshot event
  readonly state: State;
  readonly labels: SnapshotLabels;
  /** Resolve data-file names to ids, for the harness and tests. */
  readonly regionByName: (name: string) => RegionId;
  readonly ownerByName: (name: string) => OwnerId;
  readonly kindByName: (name: string) => KindId;
}

/**
 * Validates shape, label presence on every number, link endpoints, one seat per owner,
 * every region held by a known owner, kinds and settings matching Rules. Builds the
 * CSR arrays and the static cell layout. Returns all errors, not the first.
 */
export function parseSnapshot(json: unknown, rules: Rules): { ok: true; world: World0 } | { ok: false; errors: readonly SnapshotError[] } {
  throw new Error('not implemented');
}
