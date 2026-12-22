# High-Level PCB Layout Tools

High-level PCB layout tools turn agent intent into previewable, constraint-checked layout operations before any PCB mutation is applied.

These tools sit above the primitive PCB operations such as component placement and track creation. They are intended for safer agent workflows where a plan must be reviewed before write operations run.

## Tools

```text
easyeda_pcb_place_component_group
easyeda_pcb_route_path_plan
```

Both tools are high-risk write-capable tools, but they support a preview-first workflow:

- `mode: 'preview'` creates a plan and does not call the EasyEDA bridge.
- `mode: 'apply'` applies the generated operations only when `confirmWrite: true` is present.
- Constraint errors block apply before any bridge call.
- Every output includes a transaction id, operations, issues, and a human-readable summary.

## Placement context

`easyeda_pcb_placement_context` (profile `pro`, read-only) returns in one call what a placer needs to reason about the focused PCB:

- every component with its origin, rotation, side, body bounding box and pads (position and net);
- the nets, as lists of component pads;
- the board outline position, with its corner points for a rectangle or a straight-edged polygon;
- optionally, the native ratlines with both ends named as `designator.pad` and their lengths.

Coordinates are EasyEDA's native PCB frame: mil, X to the right, Y up, rotation counter-clockwise. This is the frame `easyeda_pcb_modify_component` and `easyeda_pcb_place_batch` write in, so a position computed from the context can be applied without conversion. It works on a freshly imported board, where the components still sit outside the outline, as well as on a placed one.

The read is fail-closed:

- `expectedPcbUuid` is required and every bridge call carries it, so a focus change is refused by the extension.
- A component without a bounding box or with an unreadable pad fails the whole read; there is no partial context.
- The PCB and its component count are checked again at the end; a change returns `changed_during_read`.
- The outline position is `verified` only when its size matches the independent `board.getDimensions` read. Otherwise it is `unverified` and no component is reported as inside or outside it.
- `inside_outline` compares bounding boxes: exact for a rectangular outline, only a necessary condition for other shapes.
- Ratlines need EasyEDA Pro 4.1.93 or later. When they cannot be read the context is still returned, with `ratlines.status: "unavailable"`.

The body bounding box is the box of all primitives of the footprint, which includes its silkscreen; it is not a courtyard. The tool measures and reports; it does not judge whether a placement is good.

## Placement plan

`easyeda_pcb_plan_placement` (profile `pro`, read-only) reads the placement context itself and searches for a position and a quarter-turn rotation for every movable component. It returns the plan; it never moves anything. The returned `batches` are inputs for `easyeda_pcb_place_batch`, at most 64 moves each, in the same native frame.

What it honours:

- Bodies stay inside the outline with `edgeMarginMm` to spare and keep `clearanceMm` between them. Bodies are the bounding boxes of the context, silkscreen included.
- Requested constraints, by designator:
  - `edge`: the body touches a board edge (`left`, `right`, `top`, `bottom` or `any`);
  - `near`: a pad, or the middle of the body when no pad is named, is pulled toward a pad or body of another component;
  - `apart`: the gap between two bodies is at least `minMm`;
  - `center`: the body is pulled to the middle of the board.
- `keep` lists designators that stay exactly where they are. Locked components and components that are not on the top side always stay; all of them are obstacles for the rest.
- With `deriveRules` (default on) it adds layout habits read from the context alone, each reported with the rule that produced it:
  - `connector_on_edge`: designators `J`, `P`, `CN`, `CON`, `USB`, `DC`, `H` go to an edge, opening away from their pads;
  - `crystal_near_ic` and `load_capacitor_near_crystal`: an `X` or `Y` part sits at the chip pins it shares a signal net with, and capacitors from those nets to ground sit beside it;
  - `decoupling_near_supply_pin` and `decoupling_return_path`: a two-pad capacitor between a supply net and ground goes to a group of supply pins of a `U` or `IC` part.

  These rules come from designator prefixes and net names (`GND`, `VCC`, `3V3`, `+5V` and similar). They are not verified electrical roles. A requested `edge` replaces the derived one for that part, and `deriveRules: false` switches all of them off.

Overlap, the outline and `apart` are requirements: when the best layout found breaks one of them the result is `no_feasible_plan` with the conflicts and no placements. `edge`, `near` and `center` are preferences that the search trades against total connection length; the output reports what each one measured, and `satisfied` for `edge`.

The search is simulated annealing from a seed, so the same board, request and `seed` give the same plan. `effort` sets how many seeds run and for how long (`quick` 2, `standard` 4, `thorough` 8). `start: "scratch"` ignores where the parts are, which suits a freshly imported board; `start: "current"` begins from the present layout and holds back parts that no request names, which suits a change to a placed board; `auto` picks `scratch` when a movable part still lies outside the outline.

Limits:

- The outline must be `verified` and a plain rectangle. Polygons, arcs, rounded corners and cutouts return `unsupported_outline`.
- Rotations are quarter turns from the rotation each part has. Bottom-side parts are not moved.
- `estimated_ratline_*_mm` is the sum of the minimum spanning trees over pad centres, not a routed length.
- At most 150 components (`maxComponents`, default 60). A search that would run longer than 45 seconds returns `budget_exceeded` and no plan.
- The component list is read again after the search; if a component moved, turned, was locked or the focus changed, the result is `changed_during_read` and the plan is withheld.
- The plan says where parts fit and how the constraints came out. It does not check design rules, thermal behaviour or signal integrity; run the DRC and review tools after applying it.

Example request for a board straight after import, with one explicit wish:

```json
{
  "projectId": "<project uuid>",
  "expectedPcbUuid": "<pcb uuid>",
  "constraints": [
    { "type": "edge", "ref": "J1", "edge": "left" },
    { "type": "apart", "ref": "U2", "from": "X1", "minMm": 6 }
  ]
}
```

## Component group placement

`easyeda_pcb_place_component_group` places multiple components on a grid starting from an anchor point.

It validates:

- board dimensions;
- component dimensions and references;
- board boundary fit;
- keepout overlap;
- spacing/collision risk.

Preview example:

```json
{
  "mode": "preview",
  "board": { "widthMm": 60, "heightMm": 40 },
  "anchor": { "x": 10, "y": 10 },
  "columns": 2,
  "spacingMm": 4,
  "components": [
    { "ref": "U1", "primitiveId": "p-u1", "widthMm": 6, "heightMm": 6 },
    { "ref": "C1", "primitiveId": "p-c1", "widthMm": 2, "heightMm": 1.2 }
  ]
}
```

Apply example:

```json
{
  "mode": "apply",
  "confirmWrite": true,
  "board": { "widthMm": 60, "heightMm": 40 },
  "anchor": { "x": 10, "y": 10 },
  "components": [{ "ref": "U1", "primitiveId": "p-u1", "widthMm": 6, "heightMm": 6 }]
}
```

If a component would be outside the board or inside a keepout, the tool returns `blocked: true` and does not call the bridge.

## Route path planning

`easyeda_pcb_route_path_plan` creates a constrained route path for one net from a waypoint list.

It validates:

- at least two waypoints;
- positive trace width;
- minimum trace width constraint;
- optional maximum path length;
- optional board boundary;
- optional keepout crossing.

Preview example:

```json
{
  "mode": "preview",
  "netName": "GND",
  "layer": 1,
  "widthMm": 0.4,
  "board": { "widthMm": 60, "heightMm": 40 },
  "waypoints": [
    { "x": 5, "y": 5 },
    { "x": 15, "y": 5 },
    { "x": 15, "y": 15 }
  ]
}
```

Apply example:

```json
{
  "mode": "apply",
  "confirmWrite": true,
  "netName": "GND",
  "layer": 1,
  "widthMm": 0.4,
  "waypoints": [
    { "x": 0, "y": 0 },
    { "x": 10, "y": 0 }
  ]
}
```

If a route leaves the board, crosses a keepout, or violates minimum width, apply is blocked before `pcb.addTrack` is called.

## Output shape

Both tools return:

```typescript
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: 'preview' | 'apply';
  applied: boolean;
  blocked: boolean;
  operations: Array<{ method: string; params: Record<string, unknown> }>;
  issues: Array<{
    code: string;
    severity: 'error' | 'warning' | 'info';
    message: string;
    remediationHint: string;
    details?: Record<string, unknown>;
  }>;
  summary: string;
}
```

## Safety model

These tools follow the same safety policy as primitive PCB writes:

1. Generate a previewable plan first.
2. Review operations and issues.
3. Apply only with `mode: 'apply'` and `confirmWrite: true`.
4. Run read-only DRC/ERC, production review, and export checks after applying.

The tools are intentionally conservative. When geometry is ambiguous, they prefer blocking the plan over applying potentially unsafe layout changes.

## Floorplanning from CircuitIR

`easyeda_pcb_floorplan` (profile `full`) translates CircuitIR physical constraints into an `easyeda_pcb_place_component_group`-compatible plan, instead of the caller having to hand-build the grid itself. CircuitIR devices carry no physical footprint dimensions, so the caller must supply a `widthMm`/`heightMm` per device alongside the CircuitIR.

It reads:

- **Keepouts** — `circuitIR.pcb.keepoutAreas`, approximated as axis-aligned bounding boxes (not the exact polygon).
- **Top/bottom side** — a `physicalConstraints` entry of `type: 'placement'` with `preferredSide: 'bottom'` routes that device to a separate pass on `bottomLayer` instead of `topLayer`.
- **Connector edges** — any device tagged with role `connector` (see `component-planning.ts`) is placed in its own pass hugging a chosen board edge (`connectorEdge`, default `bottom`) rather than the general grid.
- **Thermal spacing** — a device at or above `thermalDissipationThresholdWatts` (or with an explicit `type: 'thermal'` constraint) boosts the minimum spacing for its whole pass by `thermalSpacingBoostMm`.

Because top and bottom devices genuinely share the same board area on a real two-sided board, each pass is collision-checked independently — cross-side overlaps are not flagged. Every response's `floorplan_notes` field states this and any other simplification made for that specific plan, so nothing is silently assumed.

## Autorouting

`easyeda_pcb_autoroute` (profile `pro`) drives EasyEDA Pro's native autorouter — `PCB_Document.autoRouting`, reached through the existing documented `api.call` path, not a new dedicated bridge method. This is a `@beta` EasyEDA Pro API per `@jlceda/pro-api-types`, so it may not be available in every EasyEDA Pro version; a failed call is reported as `not_available: true`, never a silent success.

The tool never returns success without evidence:

1. **Pre-flight** — requires a verified native focused PCB in the requested project and extension project/document guard support. An optional `expectedPcbUuid` must match. `validatePcbConstraints` then runs on the caller `boardData` merged over the board evidence read from the bridge; any error blocks before the autorouter is called (`blocked_by_preflight: true`). Unknown checks (missing evidence) also block in the default `gateMode: 'block'`; with `gateMode: 'warn'` they are reported in `preflight.unknown_checks` and routing proceeds. There is no mode that lets errors through.
2. **Autoroute** — rechecks the same native project/PCB after pre-flight, passes both IDs to the native write guard and requires matching target evidence. Calls `PCB_Document.autoRouting` with the requested nets/corner-style/optimization/existing-primitive-mode, translated to the exact numeric enum values EasyEDA Pro's runtime expects.
3. **Post-route (mandatory)** — runs `design.drc` and a fresh `validatePcbConstraints` + `buildConstraintReport` pass, and folds both into `overall_verdict`: `success` only when autorouting completed _and_ DRC passed _and_ the constraint report verdict is `approved`; otherwise `partial` (needs review) or `failed`. Missing or changed focus discards post-route evidence. An unverified mutation outcome requires read-back before any retry; no automatic retry or saved-revision claim. The structured response separately reports `persistence_verified: false`, `persistence_status: not_attempted | unverified` and `persistence_guidance`. A native routing acknowledgement, including a partial result, and even a native save acknowledgement do not prove the saved PCB revision. Inspect the intended PCB before retrying or saving; if retaining the result, explicitly save, reopen and independently verify geometry and connectivity. Native cold readback can differ from the in-memory track inventory ([#1126](https://github.com/oaslananka/easyeda-mcp-pro/issues/1126)); electrical equivalence is not established. No automatic save or retry.

## Vendor-neutral route-context export

`easyeda_pcb_export_route_context` (profile `pro`, read-only) exports the board as a **Specctra DSN file** via `PCB_ManufactureData.getDsnFile` — an open interchange format supported by external autorouters such as FreeRouting, not an EasyEDA-specific one. This is the "no vendor lock" escape hatch: if the native autorouter isn't available or doesn't produce a good result, route externally and re-import the result through EasyEDA Pro's own SES/DSN import — this server does not perform that re-import.
