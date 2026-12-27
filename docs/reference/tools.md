# MCP Tools Reference

This page details all available Model Context Protocol (MCP) tools exposed by `easyeda-mcp-pro`.
These tools are profile-gated. Set the `TOOL_PROFILE` environment variable to enable them.

## Summary of Tools

| Tool Name                                          | Profile        | Risk     | Description                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------- | -------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `easyeda_api_call`                                 | `full`         | `high`   | Controlled call to a documented EasyEDA class method by path, for example SCH_PrimitiveWire.getAll. Polygon-typed parameters use explicit $polygon/$complexPolygon tagged arguments. This is not raw JavaScript execution.                                                                                                    |
| `easyeda_api_inventory`                            | `core`         | `low`    | Inspect the live EasyEDA extension runtime and list available documented API classes, runtime paths, and methods.                                                                                                                                                                                                             |
| `easyeda_api_read`                                 | `full`         | `low`    | Read explicitly reviewed EasyEDA getters (some beta/version-sensitive) with independent server/extension allowlists and no design writes. PCB/SCH queries require matching document focus; wrong focus reports CONTEXT_UNAVAILABLE. Results omit __methods unless includeMethods is true.                                     |
| `easyeda_board_design_rules`                       | `core`         | `low`    | Read the active EasyEDA DRC profile and its global safe-spacing matrix. Net-class membership and per-net overrides are reported separately and are not inferred.                                                                                                                                                              |
| `easyeda_board_dimensions`                         | `core`         | `low`    | Get PCB outline dimensions, drilled-pad counts and minimum drill from verified pad/via inventories. Missing native drill evidence remains unknown; mounting-hole classification requires explicit evidence.                                                                                                                   |
| `easyeda_board_features`                           | `core`         | `low`    | Get counts of board features. zones counts copper Pour boundaries only; native Fill and Region primitives are reported separately as fills and regions.                                                                                                                                                                       |
| `easyeda_board_layers`                             | `core`         | `low`    | List all layers in the PCB design including signal, power, plane, and mechanical layers.                                                                                                                                                                                                                                      |
| `easyeda_board_stackup`                            | `core`         | `low`    | Get the PCB layer stackup including thickness, material, and dielectric constants.                                                                                                                                                                                                                                            |
| `easyeda_bom_export`                               | `core`         | `low`    | Export BOM to a local artifact file, or return downloadable CSV/JSON data directly to an MCP client in hosted Cloud mode. An inline payload is not automatically saved on the client device.                                                                                                                                  |
| `easyeda_bom_generate`                             | `core`         | `low`    | Generate a bill of materials for the current schematic with grouping and formatting options. In a project with several schematics, focus a page of the one to list.                                                                                                                                                           |
| `easyeda_bom_quality_report`                       | `core`         | `medium` | Generate a BOM quality report that identifies unavailable, single-source, missing-MPN, missing-footprint, and low-stock items across configured suppliers.                                                                                                                                                                    |
| `easyeda_bom_sourcing`                             | `core`         | `medium` | Retrieve pricing and availability information for all parts in the project BOM from specified suppliers.                                                                                                                                                                                                                      |
| `easyeda_bom_validate`                             | `core`         | `medium` | Validate the project BOM against LCSC inventory to identify missing, obsolete, or alternate parts.                                                                                                                                                                                                                            |
| `easyeda_bridge_probe_methods`                     | `dev`          | `medium` | Query the EasyEDA Pro bridge for available API methods. Requires bridge connection. (dev/pro only)                                                                                                                                                                                                                            |
| `easyeda_bridge_status`                            | `core`         | `low`    | Check EasyEDA Pro bridge connection status, version, and capabilities.                                                                                                                                                                                                                                                        |
| `easyeda_canvas_capture`                           | `core`         | `low`    | Capture the visible EasyEDA schematic/PCB canvas as PNG. Captures the given tab or last-focused tab. Oversized PNGs are downsampled without cropping and report original/final dimensions.                                                                                                                                    |
| `easyeda_canvas_capture_region`                    | `core`         | `low`    | Zoom to a rectangular document/canvas region and capture it as PNG. This moves the visible viewport. Oversized PNGs are downsampled without cropping, preserving the complete requested region.                                                                                                                               |
| `easyeda_canvas_locate`                            | `core`         | `low`    | Zoom canvas to x/y (PCB/footprint: mil; schematic/symbol: 0.01 inch). Needs both x and y; scaleRatio 200 means 200%, default 100. Returned viewport bounds use requested document units only when center-based 1x/10x scaling is verified; otherwise the unit is unverified. Changes the user's viewport.                     |
| `easyeda_catalog_list`                             | `pro`          | `low`    | List devices cached by easyeda_catalog_verify_device, with their validation status and provenance. Optionally filter by status (resolved/partial/unresolved). This is a local cache only — never redistributed.                                                                                                               |
| `easyeda_catalog_verify_device`                    | `pro`          | `medium` | Resolve an LCSC part number into a catalog device entry (keyless LCSC metadata plus an EasyEDA symbol/footprint reference, if already known locally), validate it, and write it to the local device cache (confirmWrite required). Does NOT verify pin/pad geometry — see docs/catalog-ingestion.md.                          |
| `easyeda_component_probe`                          | `dev`          | `low`    | Inspect live schematic component objects, including available methods and state getter values, to validate EasyEDA runtime mappings.                                                                                                                                                                                          |
| `easyeda_design_rules_lookup`                      | `core`         | `low`    | Look up bounded trace/current, clearance, routing, decoupling, bulk capacitance and DFM guidance. Source-declared isolation, creepage and ESD/EMC review reports warnings or UNKNOWN, never safety certification.                                                                                                             |
| `easyeda_document_activate`                        | `core`         | `low`    | Open if needed and focus one schematic page or PCB of the active project by document UUID, then verify the focus by read-back. Changes only UI focus, never design data.                                                                                                                                                      |
| `easyeda_drc_run`                                  | `core`         | `medium` | Run EasyEDA Pro's native PCB DRC and refresh its visible DRC panel. Requires a PCB document to be focused; otherwise returns an indeterminate not_available result with an actionable focus error. Returns coarse severity counts; per-violation detail stays in EasyEDA Pro.                                                 |
| `easyeda_engineering_review`                       | `core`         | `low`    | Read PCB inspection evidence and summarize existing constraint rules with stable findings, source provenance and explicit unknowns. Does not execute ERC, DRC, design writes or exports, and cannot approve fabrication.                                                                                                      |
| `easyeda_erc_run`                                  | `core`         | `medium` | Run native schematic ERC and supplement aggregate counts with inferred_floating_pins. Requires a focused schematic. Explicit focused is supported; page/all_pages fail closed on EasyEDA Pro 3.2.149. Native counts remain authoritative; unavailable focus returns not_available.                                            |
| `easyeda_export_3d`                                | `pro`          | `low`    | Export the focused PCB as STEP or OBJ (PCB_ManufactureData.get3DFile, beta) for mechanical integration. Only component models imported as STEP appear; others can be boxed by height.                                                                                                                                         |
| `easyeda_export_design_file`                       | `experimental` | `low`    | Experimental: export IPC-2581C, IPC-D-356A, PCB info, test points or PADS (PCB focused) or schematic SVG (schematic focused) via beta EasyEDA APIs. Payloads are format-checked; file delivery writes to the server ARTIFACT_DIR, inline (Cloud) returns up to 1 MiB.                                                         |
| `easyeda_export_fabrication_package`               | `pro`          | `medium` | Export the focused PCB as one folder inside ARTIFACT_DIR: the Gerber archive plus, for assembly, a JLCPCB-layout BOM and the placement file, with a checksummed manifest. Requires expectedPcbUuid and writes nothing unless every part is valid. No order is placed.                                                         |
| `easyeda_export_gerbers`                           | `core`         | `medium` | Export PCB design to Gerber files for PCB fabrication.                                                                                                                                                                                                                                                                        |
| `easyeda_export_netlist`                           | `pro`          | `low`    | Export the schematic netlist in a specified EDA tool format (PADS, Allegro, or Altium).                                                                                                                                                                                                                                       |
| `easyeda_export_odb`                               | `experimental` | `low`    | Experimental ODB++ archive export using EasyEDA Pro BETA API. Returns an archive for inspection, not verified fabrication data. Do not use in production.                                                                                                                                                                     |
| `easyeda_export_pdf`                               | `pro`          | `low`    | Export the schematic and/or board layout to PDF.                                                                                                                                                                                                                                                                              |
| `easyeda_export_pick_place`                        | `pro`          | `low`    | Export pick-and-place (centroid) file for PCB assembly. Contains component reference, position, rotation, and layer.                                                                                                                                                                                                          |
| `easyeda_extension_call`                           | `experimental` | `high`   | Experimental: call a service another EasyEDA extension registered with sys_MessageBus.rpcServicePublic under an mcp. topic. Disabled unless the topic is listed in BRIDGE_EXTENSION_RPC_TOPICS. Sends JSON data only; the service, not this server, decides what it does. May mutate designs; requires confirmWrite=true.     |
| `easyeda_get_capabilities`                         | `core`         | `low`    | Return server capabilities, including available profiles, enabled feature flags, and supported operations.                                                                                                                                                                                                                    |
| `easyeda_get_feature_flags`                        | `core`         | `low`    | Return current feature flag values.                                                                                                                                                                                                                                                                                           |
| `easyeda_get_server_config`                        | `core`         | `low`    | Return safe (redacted) server configuration. Secrets are never exposed.                                                                                                                                                                                                                                                       |
| `easyeda_get_tool_profiles`                        | `core`         | `low`    | List available tool profiles and their descriptions.                                                                                                                                                                                                                                                                          |
| `easyeda_health_check`                             | `core`         | `low`    | Return server health status in one call: runtime version, active profile, bridge state and whether another local server owns it, EasyEDA version, keyless sourcing state, and starter catalog size. Intended as the single actionable status check after first connecting the bridge extension.                               |
| `easyeda_jlcpcb_quote_workflow`                    | `pro`          | `medium` | Prepare a non-binding JLCPCB quote workflow snapshot with explicit human-review gates and audit evidence. This tool never places orders or performs paid operations.                                                                                                                                                          |
| `easyeda_library_update_device_metadata`           | `core`         | `medium` | Preview/apply string-valued Personal Device properties with explicit thumbnail reinsertion. Requires preview fingerprint, image hash and confirmWrite. Verifies saved metadata, identical image bytes and preserved fields. Limited to exact EasyEDA versions 3.2.206 and 4.1.126; never infers engineering approval.         |
| `easyeda_live_smoke_report`                        | `dev`          | `low`    | Run a read-only live smoke report against the connected EasyEDA bridge and return status, API inventory, components, wires, and schematic nets in one response.                                                                                                                                                               |
| `easyeda_live_write_regression`                    | `dev`          | `medium` | Exercise real schematic (and optionally PCB) write paths against the bridge — place, connect, wire, delete — reporting pass/fail per step, then clean up its own scratch primitives. Needs a test device from schematic_search_device and the matching tab focused.                                                           |
| `easyeda_observability_report`                     | `core`         | `low`    | Return latency budgets, runtime metrics, cache/vendor timing snapshot, and storage retention policy for performance diagnostics.                                                                                                                                                                                              |
| `easyeda_pcb_3d_preview`                           | `pro`          | `low`    | Render the focused PCB native OBJ export as a PNG without design edits. Beta export API, tested on EasyEDA Pro 4.1.140. Not a native screenshot. Models may be missing, placeholders, or omitted on large boards; not clearance, dimension or manufacturing evidence. Requires export permission.                             |
| `easyeda_pcb_add_region`                           | `full`         | `high`   | Create a native EasyEDA PCB Region/keepout from a typed polygon and documented rule values. This is not a copper pour/zone. Success requires getAll-backed read-back; unconfirmed optional name/lineWidth values cause rollback.                                                                                              |
| `easyeda_pcb_add_silkscreen_line`                  | `full`         | `medium` | Draw a non-electrical line on the PCB (e.g. Top/Bottom Silkscreen) for section dividers or board art — reuses the same PCB_PrimitiveLine primitive as add_track but with an empty net name, so it never appears in the netlist or ratsnest.                                                                                   |
| `easyeda_pcb_add_text`                             | `full`         | `medium` | Place a text primitive on a PCB layer (typically Top/Bottom Silkscreen) — reference labels, section titles, assembly notes. Signature recovered from PCB_PrimitiveString: fontFamily must be a name the runtime's font list actually contains — "default" (font 45, width 6, align 3) verified live in Web 3.2.209.           |
| `easyeda_pcb_add_track`                            | `core`         | `medium` | Draw a copper track/trace on the PCB board. A multi-point path is written as one line segment per consecutive point pair (all sharing netName, so they form one electrical track — same coordinate/name merge model as schematic wires).                                                                                      |
| `easyeda_pcb_add_via`                              | `core`         | `high`   | Place a via to connect different copper layers on the PCB board. outerDiameter/holeSize are passed through to the native API unconverted (same native unit as x/y) — their real-world scale was not independently verified against a known physical dimension, so confirm the resulting via size visually before trusting it. |
| `easyeda_pcb_add_zone`                             | `full`         | `high`   | Preview a strictly typed rectangular native copper-zone create plan without any bridge writes. Apply remains unavailable pending complete capability, approval, read-back and recovery gates. Existing zone write requests continue to fail closed.                                                                           |
| `easyeda_pcb_autoroute`                            | `pro`          | `high`   | Drive EasyEDA Pro's native autorouter (PCB_Document.autoRouting, @beta) after a pre-flight check on the verified focused project and PCB (boardData merged over bridge evidence; errors block, unknown checks block unless gateMode is 'warn'), then attach DRC and a constraint report (confirmWrite required).              |
| `easyeda_pcb_components`                           | `core`         | `low`    | List native PCB components, designators, footprints and positions. Requires exact active project UUID and a focused PCB document; mismatched or missing focus returns not_available, not a successful empty list.                                                                                                             |
| `easyeda_pcb_constraint_check`                     | `core`         | `low`    | Run PCB constraint validation against the board design. Checks board outline, layer stackup, net classes, clearance rules, keepout areas, placement zones, mounting holes, fiducials, and manufacturing constraints.                                                                                                          |
| `easyeda_pcb_constraint_report`                    | `core`         | `low`    | Generate a human-readable report explaining which PCB constraints were applied and which require manual review.                                                                                                                                                                                                               |
| `easyeda_pcb_delete_component`                     | `full`         | `high`   | Delete components, tracks, vias, or other PCB primitives by ID. Checks each id against every deletable PCB class instead of assuming component, since PCB_PrimitiveComponent.delete() reports success for ids it does not own without deleting them.                                                                          |
| `easyeda_pcb_export_route_context`                 | `pro`          | `low`    | Export the board as a Specctra DSN file (PCB_ManufactureData.getDsnFile) — an open, vendor-neutral format supported by external autorouters such as FreeRouting. Re-import the routed result through EasyEDA Pro's own SES/DSN import, not through this server.                                                               |
| `easyeda_pcb_fills`                                | `core`         | `low`    | List native PCB Fill primitives separately from copper pours/zones, including net/layer, fill mode, line width, lock state, and a bounded normalized polygon representation. Netless fills are returned explicitly with netless=true. Read-only; no Fill mutation is exposed.                                                 |
| `easyeda_pcb_floorplan`                            | `full`         | `high`   | Translate CircuitIR physical constraints (keepouts, top/bottom side, connector-edge, thermal spacing) into a component group placement plan, then optionally apply it. CircuitIR devices carry no physical dimensions, so widths/heights must be supplied per device (confirmWrite required).                                 |
| `easyeda_pcb_import_dxf_outline`                   | `pro`          | `high`   | Draw the closed contours of an ASCII DXF inside ARTIFACT_DIR as the board outline and its cutouts on the focused PCB when it has none, then verify the measured size. Requires confirmWrite and expectedPcbUuid; refuses open or unsupported geometry and rolls back on mismatch.                                             |
| `easyeda_pcb_import_from_schematic`                | `core`         | `medium` | Import schematic changes into the focused PCB of the active project without the confirmation dialog (PCB_Document.importChanges with force). Prefer this over easyeda_schematic_sync_to_pcb: the user does not have to click Apply. Run DRC afterwards: new nets arrive unrouted.                                             |
| `easyeda_pcb_modify_component`                     | `core`         | `medium` | Preview or apply a PCB component transform for top/bottom side, native X/Y coordinates in mils, and rotation in degrees. Apply requires confirmation, captures a transaction snapshot, verifies fresh native read-back, and restores on mismatch. EasyEDA Pro has no independent component mirror field.                      |
| `easyeda_pcb_place_batch`                          | `full`         | `high`   | Compact placement results for up to 64 existing PCB components. Each apply executes the existing transactional component transform and checks native read-back. Stops at the first failure; previous successful placements are NOT rolled back as a group. Use smaller batches as needed.                                     |
| `easyeda_pcb_place_component`                      | `full`         | `high`   | Direct PCB component creation is unavailable because the verified EasyEDA runtime does not complete PCB_PrimitiveComponent.create(). This tool fails closed. Place the part in the schematic, sync to PCB, confirm the native dialog, then reposition it with easyeda_pcb_modify_component.                                   |
| `easyeda_pcb_place_component_group`                | `full`         | `high`   | Create a high-level, constraint-checked placement plan for a group of components and optionally apply it after explicit confirmation.                                                                                                                                                                                         |
| `easyeda_pcb_placement_context`                    | `pro`          | `low`    | Read what a component placer needs from the focused PCB in one call: components with body box and pads (position, net), nets, board outline position and optional native ratlines. Native mil, Y up, counter-clockwise rotation, as the move tools write. Read-only; requires expectedPcbUuid; no partial context.            |
| `easyeda_pcb_plan_placement`                       | `pro`          | `low`    | Plan positions and quarter-turn rotations for the focused PCB components: a seeded, repeatable search over its placement context honouring edge, near, apart and center constraints plus optional derived layout rules. Needs a verified rectangular outline. Read-only; apply the batches with easyeda_pcb_place_batch.      |
| `easyeda_pcb_pours`                                | `core`         | `low`    | Read native copper Pour boundaries and associated Poured fills: IDs, net, layer, count and bounded unique fill record IDs when available. Distinguishes missing, unsupported and mismatched beta API results from verified associations. Requires exact focused project and PCB. Read-only; no rebuild, create, or edit.      |
| `easyeda_pcb_preview_dxf_outline`                  | `pro`          | `low`    | Read an ASCII DXF inside ARTIFACT_DIR and report what it would become as a board outline: unit, layers, size, the outline and its cutouts, and anything that blocks the import. Reads the file only; EasyEDA is not contacted and no design is changed.                                                                       |
| `easyeda_pcb_production_review`                    | `core`         | `medium` | Review PCB DFM/DFA/DFT findings with optional caller-declared manufacturer process limits. Missing native measurements remain UNKNOWN; no fabrication approval or ordering action.                                                                                                                                            |
| `easyeda_pcb_rebuild_copper`                       | `full`         | `high`   | Rebuild existing copper with beta native API and Poured read-back. Requires confirmWrite; not transactional. Undefined after PCB edits? See per-pour recovery hint; save and reopen the PCB tab, verify IDs/geometry, never bypass reconciliation lock. PlaneZone unsupported.                                                |
| `easyeda_pcb_regions`                              | `core`         | `low`    | List native PCB Region primitives separately from copper pours/zones, including layer, region rule types/name, line width, lock state, and a bounded normalized polygon representation. Read-only; no Region mutation is exposed.                                                                                             |
| `easyeda_pcb_route_geometry_review`                | `core`         | `low`    | Read native PCB tracks/vias in 200-row pages, bounded at 1200 tracks and 600 vias, plus opt-in source-declared component-origin/pad-pair and exact native endpoint-chain observations. Incomplete/non-atomic evidence remains UNKNOWN; no DRC or fabrication approval.                                                        |
| `easyeda_pcb_route_path_plan`                      | `full`         | `high`   | Create a high-level, constraint-checked route path plan for one net and optionally apply it after explicit confirmation.                                                                                                                                                                                                      |
| `easyeda_pcb_set_board_outline`                    | `core`         | `high`   | Draw a rectangular board outline (one board-outline polyline) on the focused PCB when it has none, then verify the measured size on the same PCB and project. Requires confirmWrite and expectedPcbUuid; refuses unknown geometry and verifies rollback before claiming removal.                                              |
| `easyeda_pcb_tracks`                               | `core`         | `low`    | List native copper track segments and net/layer geometry. Requires exact active project UUID and focused PCB; mismatched or missing focus returns not_available, not a successful empty list.                                                                                                                                 |
| `easyeda_pcb_vias`                                 | `core`         | `low`    | List native PCB vias, nets and dimensions. Requires exact active project UUID and focused PCB; mismatched or missing focus returns not_available, not a successful empty list. Units follow native PCB coordinate scale.                                                                                                      |
| `easyeda_pcb_zone_preflight`                       | `full`         | `low`    | Verify the live EasyEDA Pro version, focused PCB, exact net membership, supported copper layer and native zone capabilities. This is a read-only diagnostic of supported rectangular or simple closed-polyline outlines, never proof of copper continuity or permission for zone writes.                                      |
| `easyeda_post_write_qa`                            | `core`         | `medium` | Run and classify post-write schematic QA after generated edits. Combines native DRC/ERC results with policy-aware classification so duplicate net names, free networks, and unconnected pins are reported as pass/fail/inconclusive instead of raw warning counts.                                                            |
| `easyeda_power_tree_analyze`                       | `core`         | `medium` | Analyze supply sources, regulators, loads, protection, bulk capacitance, current budget, dropout, and regulator thermal risk. Returns machine-readable issues and a human-readable summary.                                                                                                                                   |
| `easyeda_production_qa_artifacts`                  | `pro`          | `low`    | Generate testpoint, assembly and bring-up QA handoff artifacts; explicit human review is required and generated files never certify fabrication approval.                                                                                                                                                                     |
| `easyeda_project_begin_transaction`                | `core`         | `medium` | Reserve one document write lock for snapshot-backed schematic writes. Only tools with transactionId participate; standalone schematic writes are not auto-captured. Requires project-write authorization but does not change EasyEDA.                                                                                         |
| `easyeda_project_close`                            | `core`         | `high`   | Default refuses when dirty status is unknown. Explicit confirmed save-and-close requires a trusted native save; schematic pages with unverified durable persistence fail closed instead of risking data loss. Explicit discard is destructive.                                                                                |
| `easyeda_project_commit_transaction`               | `core`         | `medium` | Finalize a transaction after its writes and validation gates succeed. Commit removes rollback eligibility and releases the document transaction lock.                                                                                                                                                                         |
| `easyeda_project_create`                           | `core`         | `medium` | Create a project and, by default, open it once EasyEDA has built its default board (schematic + PCB). Opening is refused while other documents may hold unsaved edits.                                                                                                                                                        |
| `easyeda_project_get_transaction_status`           | `core`         | `low`    | Read transaction state, validation results, operation hashes, and rollback status without exposing captured primitive snapshots.                                                                                                                                                                                              |
| `easyeda_project_list`                             | `core`         | `low`    | Read team-scoped EasyEDA projects, the active project and its schematic and PCB document UUIDs for easyeda_document_activate. Only the active project can be verified open. No native project or document changes.                                                                                                            |
| `easyeda_project_open`                             | `core`         | `medium` | Open an EasyEDA project by UUID only when no other document is open. Requires explicit write confirmation and read-back of active project. Never silently switches away from an open document.                                                                                                                                |
| `easyeda_project_rollback_transaction`             | `core`         | `medium` | Controlled write: restore applied schematic primitive snapshots in reverse order, verify each restored hash, and report partial rollback explicitly instead of hiding inconsistencies.                                                                                                                                        |
| `easyeda_project_save`                             | `core`         | `medium` | Save only the exact focused EasyEDA project/document. Native acknowledgment is NOT durable persistence: success=false until verified after cold reopen. On Pro 3.2.209, use GUI Ctrl+S then reopen the document to verify. Never blindly retry unverified writes.                                                             |
| `easyeda_project_validate_transaction`             | `core`         | `low`    | Run transaction consistency gates before commit: bridge availability, pending/failed operation checks, optional expected operation count, and optional requirement for at least one applied write.                                                                                                                            |
| `easyeda_rule_check_summary`                       | `core`         | `low`    | Get a summary of all design and electrical rule check results for the project.                                                                                                                                                                                                                                                |
| `easyeda_run_self_test`                            | `core`         | `low`    | Run internal self-test to verify server integrity, config, and bridge connectivity.                                                                                                                                                                                                                                           |
| `easyeda_schematic_add_circle`                     | `core`         | `medium` | Draw a circle on the schematic sheet — decorative marker or custom symbol element. Cosmetic only, no electrical meaning. fillColor "none" leaves it unfilled.                                                                                                                                                                 |
| `easyeda_schematic_add_polygon`                    | `core`         | `medium` | Draw a closed polygon on the schematic sheet from 3+ vertices — custom decorative shapes, callout arrows, or block diagram elements. Cosmetic only, no electrical meaning.                                                                                                                                                    |
| `easyeda_schematic_add_rectangle`                  | `core`         | `medium` | Draw a rectangle on the schematic sheet — section dividers/grouping boxes for organizing a busy schematic into labeled functional blocks (pair with add_text for the title). Cosmetic only. x/y is the top-left corner; fillColor "none" leaves it unfilled.                                                                  |
| `easyeda_schematic_add_text`                       | `core`         | `medium` | Place free-standing text on the schematic sheet (section headers, notes, block labels) — cosmetic/organizational, not a net label. color must be a hex string and fontName a real font (e.g. "Arial") — untyped placeholders create nothing despite returning ok.                                                             |
| `easyeda_schematic_add_wire`                       | `core`         | `medium` | Add a wire connecting schematic coordinates/pins — real native connectivity. Same `netName` connects pins globally: separate stubs sharing one name merge into one net (no label needed). NET_COLLISION guards touched points against a foreign net's wire, pin, or flag/port — not mid-segment crossings.                    |
| `easyeda_schematic_audit_imported_design`          | `core`         | `low`    | Read the live schematic without modifying it, build a canonical model, and report imported net aliases, duplicate or missing references, unresolved metadata expressions, missing values/footprints, and ambiguous BOM classification. Includes a preview only; it never renames nets or changes components.                  |
| `easyeda_schematic_batch_write`                    | `core`         | `high`   | Apply up to 200 schematic drawing creates/deletes, modifies or pin no-connect operations in a transaction. Creates require verified native scope, inventory and returned ID. Rollback only removes verified owned creates; inspect unresolved writes. Component and marker creates/deletes are not supported.                 |
| `easyeda_schematic_capture_full_page`              | `pro`          | `low`    | Frame and capture the complete schematic sheet with a sheet-to-image transform. Oversized PNGs are downsampled without cropping; transforms use final image dimensions. Guessed geometry is opt-in.                                                                                                                           |
| `easyeda_schematic_check_collisions`               | `core`         | `low`    | Scan every component's real pin coordinates and report any (x,y) shared by two or more components — a silent-short risk the native NET_COLLISION guard misses for never-wired pins. Run after manual placement outside easyeda_workflow_* tools (which reconcile this automatically).                                         |
| `easyeda_schematic_check_placement`                | `pro`          | `low`    | Check candidate bounds, clearances and conflicts or search a safe region when x/y are omitted. Requires a verified native A4 frame and bounds for all non-excluded components. Read-only, no writes.                                                                                                                          |
| `easyeda_schematic_component_pins`                 | `core`         | `low`    | Get exact pin primitive IDs, numbers, names, coordinates, native no-connect state, and pinType for a schematic component by its primitive ID. pinType is EasyEDA's own symbol-library field and is unreliably authored (often "Undefined" even on real ICs) — treat it as a weak hint, not ground truth.                      |
| `easyeda_schematic_components`                     | `core`         | `low`    | List schematic components with IDs, references, values, footprints, placement, and project-instance device IDs. Omitted scope preserves legacy all-pages; focused/all_pages are supported, pageUuid is not. Project-instance device IDs are not valid place_component deviceItem values; use schematic_search_device.         |
| `easyeda_schematic_connect_pin_to_net`             | `core`         | `medium` | Create real EasyEDA connectivity for a pin: draws a short wire stub from its exact coordinate, tagged with netName. Same-netName wires merge globally, so this joins the pin to everything else on that net — visible to ERC, ratsnest, and autorouting.                                                                      |
| `easyeda_schematic_connect_pins_by_net`            | `core`         | `medium` | Bulk variant of connect_pin_to_net: draws a real wire stub from each pin, tagged with netName, so all listed pins (and anything else already on that net) merge into one net. Visible to ERC, ratsnest, and autorouting. A pin that fails (e.g. collision) is reported in failures rather than aborting the batch.            |
| `easyeda_schematic_connectivity_fingerprint`       | `pro`          | `low`    | Read a deterministic fingerprint of live schematic pin/net membership, wire endpoints, labels/ports and NoConnect state. Multiple geometric pin matches remain unresolved with candidatePinIds. Compare hashes in layout QA; equal hashes alone do not prove complete connectivity.                                           |
| `easyeda_schematic_create_net_flag`                | `core`         | `medium` | Create a named net flag/label. With `identification` (Power/Ground/AnalogGround/ProtectGround) it places a power-flag symbol binding to a coincident pin (use for VCC/GND). Without it, a generic net label — cosmetic only; connect pins with add_wire stubs sharing one netName.                                            |
| `easyeda_schematic_create_net_port`                | `core`         | `medium` | Place a hierarchical net port (off-sheet connector) on the schematic. Net ports create named connections that span multiple schematic sheets, appearing as real SCH_Net entries in the netlist.                                                                                                                               |
| `easyeda_schematic_delete_primitive`               | `core`         | `medium` | Delete primitives by UUID. Single text deletion is supported only on EasyEDA Pro 4.1.105; unknown versions and mixed batches fail closed. Native success does not prove persistence: cold reopen to verify. Use projectId + transactionId for rollback-backed deletion. Without transactionId, deletion is standalone.        |
| `easyeda_schematic_device_subparts`                | `core`         | `low`    | Read the exact sub-part names and declared footprint from a device library record. Use the UUIDs returned by search_device. This is read-only metadata: it does not place units, prove shared designators, pin connectivity, or a single BOM component.                                                                       |
| `easyeda_schematic_layout_autofix`                 | `pro`          | `low`    | Preview cosmetic moves for title-block, boundary and component overlaps on verified native A4. Unknown frames are refused; missing component bounds are reported and block moves. Read-only. Apply requires confirmation and connectivity verification.                                                                       |
| `easyeda_schematic_layout_autofix_apply`           | `pro`          | `high`   | Apply component moves with complete bounds and unambiguous pins; connected or whitespace-sensitive components may be refused. Checks position, properties, geometry and connectivity; failures roll back or report unverified recovery. dryRun:true previews only.                                                            |
| `easyeda_schematic_layout_qa`                      | `pro`          | `low`    | Run a normalized post-write QA pass combining runtime DRC/ERC, expected component/pin topology, rendered primitive bounds, title-block and page constraints, wiring/grouping checks, and connectivity fingerprints, with optional full-page visual evidence. Critical geometry or connectivity findings always block commit.  |
| `easyeda_schematic_modify_primitive`               | `core`         | `medium` | Modify a schematic primitive while preserving omitted fields. With transactionId and projectId, snapshot and restore after failed writes/read-back. Connected or unverified component moves fail closed before mutation.                                                                                                      |
| `easyeda_schematic_net_detail`                     | `core`         | `low`    | Get full details for a specific net in the current schematic context including connected pins and components. Explicit focused scope is supported; page/all_pages scopes fail closed on EasyEDA Pro 3.2.149.                                                                                                                  |
| `easyeda_schematic_nets`                           | `core`         | `low`    | List nets from the current schematic context. Explicit focused scope is supported; page/all_pages scopes fail closed on EasyEDA Pro 3.2.149.                                                                                                                                                                                  |
| `easyeda_schematic_place_component`                | `core`         | `medium` | Place device from schematic_search_device (project-local IDs invalid). For multi-unit parts provide exact subPartName + shared designator and uniqueId; native readback checks linkage. On timeout inspect before retry. projectId + transactionId enables rollback; without transactionId the write is standalone.           |
| `easyeda_schematic_plan_layout`                    | `pro`          | `low`    | Plan functional blocks from verified native A4 frame and rendered component bounds. Returns reservations, coordinates, occupancy, score and optional hypothetical A3 fallback. Unverified frames or missing component bounds are refused. Caller supplies roles/blockId/parentId. No writes.                                  |
| `easyeda_schematic_plan_safe_region`               | `core`         | `low`    | Compute a safe schematic drawing region before placing components. Uses live sheet info when available, assumes EasyEDA bottom-left coordinates, reserves the default lower-right title-block keep-out, and returns an anchor/bounds plan that avoids title-block overlap.                                                    |
| `easyeda_schematic_preview_imported_normalization` | `core`         | `low`    | Read the live schematic and produce a deterministic, read-only normalization plan with a stable plan ID, model hash, proposed net-name/reference/metadata operations, validation gates, warnings, and blockers. This tool never writes to EasyEDA.                                                                            |
| `easyeda_schematic_primitive_bounds`               | `pro`          | `low`    | Read real rendered (sheet-space, rotation-aware) component bounding boxes from the live bridge, batched in one call. Origin is not a collision bound -- use combinedBounds for overlap/page/title-block checks. Reference/value text is not independently addressable here and reports not_available.                         |
| `easyeda_schematic_search_device`                  | `core`         | `low`    | Search for schematic symbols/devices in the EasyEDA library by keywords. Full results carry the library's complete metadata object per device; pass minimal:true to get back only uuid/libraryUuid/name/pin_count/symbol_type when that is all you need.                                                                      |
| `easyeda_schematic_set_pin_no_connect`             | `core`         | `medium` | Set or clear EasyEDA Pro's native No Connect marker on one exact component pin. This changes the component pin noConnected state; it does not create a net, label, power flag, or short-circuit flag. The bridge rejects missing/ambiguous pins and verifies the native readback after the write.                             |
| `easyeda_schematic_set_title_block`                | `core`         | `medium` | Update schematic title block text fields (Company, Version, Drawn, Reviewed, Page Size). Only these 5 are exposed — writing Symbol/Border/Device/etc once corrupted a real title block; those are read-only natively and must be fixed via the EasyEDA Pro UI.                                                                |
| `easyeda_schematic_sheet_info`                     | `core`         | `low`    | Return read-only schematic sheet metadata. Supports focused, pageUuid/page, and all_pages page-list reads without changing EasyEDA focus; aggregate geometry is never invented.                                                                                                                                               |
| `easyeda_schematic_sync_to_pcb`                    | `core`         | `medium` | Prefer easyeda_pcb_import_from_schematic (no click). This request opens a dialog in EasyEDA Pro that a HUMAN must approve before the PCB write (live-verified): success only means the request was sent. Ask the user to approve it, then verify with pcb_components.                                                         |
| `easyeda_schematic_validate_netlist`               | `core`         | `low`    | Validate inferred nets/floating pins and cross-check native ERC. Only native noConnected=true excludes a pin; unavailable/malformed state stays visible. `valid` requires clean inference and zero native errors. Explicit focused is supported; page/all_pages fail closed on EasyEDA Pro 3.2.149.                           |
| `easyeda_schematic_verify_write`                   | `core`         | `low`    | Read back schematic state after an agent-authored write. Returns component-count delta evidence and optional netlist validation so agents can confirm a placement or connection before continuing.                                                                                                                            |
| `easyeda_schematic_wires`                          | `core`         | `low`    | List wire segments with primitiveId, coordinates, net, color, and style; paginate past 50 with offset. Explicit focused is supported; page/all_pages fail closed on EasyEDA Pro 3.2.149. primitiveId is required by delete_primitive/modify_primitive.                                                                        |
| `easyeda_semantic_erc_auto`                        | `core`         | `low`    | Read LIVE nets, devices and pins of the focused schematic page for semantic ERC. Optional caller-declared datasheet rules compare pin/net identity without source authentication; UNKNOWN evidence never yields passed=true or electrical approval. Pin types remain inferred; incomplete inventories block datasheet review. |
| `easyeda_semantic_erc_validate`                    | `core`         | `medium` | Run typed semantic ERC over caller-supplied pin/net metadata. Optional exact part/package/revision constraints report source-declared voltage, I/O supply-domain, intentional NC, support-part and headroom evidence; a requested but unverified datasheet review never yields passed=true or electrical approval.            |
| `easyeda_simulate_operating_point`                 | `pro`          | `low`    | Translate a typed circuit description into a SPICE deck and run an offline ngspice operating-point (.op) simulation, optionally checking rail node voltages against a spec. Read-only, local-only. Reports a capability gap rather than failing when ngspice is absent.                                                       |
| `easyeda_simulate_transient`                       | `pro`          | `low`    | Translate a typed circuit description into a SPICE deck and run an offline ngspice transient (.tran) simulation, optionally checking the final rail voltage against a spec. Read-only, local-only. Reports a capability gap rather than failing when ngspice is absent.                                                       |
| `easyeda_wire_probe`                               | `dev`          | `low`    | Inspect live schematic wire objects, including line coordinates, net names, methods, and state getter values, to validate EasyEDA runtime mappings.                                                                                                                                                                           |
| `easyeda_workflow_connector_breakout`              | `pro`          | `medium` | Place a connector, wire each declared pin to its net, and create a net port for each net so the breakout is accessible off-sheet — all as a single atomic transaction (confirmWrite required).                                                                                                                                |
| `easyeda_workflow_decouple_ic`                     | `pro`          | `medium` | Place one decoupling capacitor per declared IC power pin and wire each to the pin's net and ground, in a single atomic transaction. Cites design-rules decoupling guidance (rule-of-thumb, not datasheet-specific) alongside the plan (confirmWrite required).                                                                |
| `easyeda_workflow_layout_section`                  | `pro`          | `medium` | Compute and create a section rectangle + title sized from the real pin extents of the given already-placed components (or replace an existing rectangle/title pair). Reports overlap with other rectangles and page-size overflow as warnings; never resizes the page.                                                        |
| `easyeda_workflow_led_blinker`                     | `pro`          | `medium` | Create a deterministic LED blinker workflow: a switch, current-limiting resistor, and indicator LED. Uses safe sheet-region planning, left-to-right layout, generic wire stubs, and optional post-write QA. Caller supplies resolved device items (confirmWrite required); simplest circuit for validating the MCP pipeline.  |
| `easyeda_workflow_ne555_astable`                   | `pro`          | `medium` | Create a deterministic NE555 astable LED flasher workflow using safe sheet-region planning, component-level layout offsets, explicit pin-to-net connectivity, and optional post-write QA. Caller supplies already-resolved EasyEDA device items; this tool does not guess catalog parts (confirmWrite required).              |
| `easyeda_workflow_place_block`                     | `pro`          | `medium` | Place a group of components, wire their pin-to-net connections (new and/or pre-existing components), and create net ports for block-external nets — all as a single atomic transaction with rollback on partial failure (confirmWrite required).                                                                              |
| `easyeda_workflow_power_rail`                      | `pro`          | `medium` | Place a regulator and its supporting passives and wire them to input/output/ground nets in a single atomic transaction, instead of one primitive call per component. Caller supplies already-resolved device items and pin connections; this tool does not select parts (confirmWrite required).                              |
| `easyeda_workflow_rp2040_servo_module`             | `pro`          | `medium` | Plan or apply an RP2040 servo-module scaffold: 56 BOM parts in seven visible rollback-backed sections with deterministic titles and completeness diagnostics. Exact pin-to-net wiring stays intentionally absent until later block netlists supply it (confirmWrite required).                                                |

---

## `easyeda_api_call`

**Profile:** `full` | **Risk Level:** `high`

> Controlled call to a documented EasyEDA class method by path, for example SCH_PrimitiveWire.getAll. Polygon-typed parameters use explicit $polygon/$complexPolygon tagged arguments. This is not raw JavaScript execution.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                                                                                                                                                                                                                          |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `path`                      | `string`            | Yes      |                                                                                                                                                                                                                                                                                      |
| `args`                      | `any[]`             | Yes      | Positional EasyEDA API arguments. For documented IPCB_Polygon parameters on PCB_PrimitiveRegion/Pour/Fill/Polyline create or modify and PCB_PrimitiveImage.create, pass {$polygon: [...]} or {$complexPolygon: [[...], ...]}; serialized __class/__methods descriptors are rejected. |
| `confirmWrite`              | `boolean`           | Yes      |                                                                                                                                                                                                                                                                                      |
| `includeMethods`            | `boolean`           | Yes      | Include native __methods metadata on every serialized object (false by default to avoid duplicate result bloat).                                                                                                                                                                     |
| `maxDepth`                  | `number (optional)` | No       | Nesting depth of the returned result (default 5); deeper levels come back as "[MaxDepth]". DRC details (PCB_Drc.check with details) need about 8.                                                                                                                                    |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.                                                                                                                                                                                                   |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write.                                                                                                                                                                                                |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  ok: boolean;
  path: string;
  resolvedPath: string(optional);
  result: any(optional);
  error: string(optional);
  requires_confirmation: boolean(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_api_inventory`

**Profile:** `core` | **Risk Level:** `low`

> Inspect the live EasyEDA extension runtime and list available documented API classes, runtime paths, and methods.

### Input Parameters

| Parameter | Type                | Required | Description |
| --------- | ------------------- | -------- | ----------- |
| `filter`  | `string (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  classes: object[];
  total: number;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_api_read`

**Profile:** `full` | **Risk Level:** `low`

> Read explicitly reviewed EasyEDA getters (some beta/version-sensitive) with independent server/extension allowlists and no design writes. PCB/SCH queries require matching document focus; wrong focus reports CONTEXT_UNAVAILABLE. Results omit __methods unless includeMethods is true.

### Input Parameters

| Parameter        | Type                                         | Required | Description                                                                                                                                       |
| ---------------- | -------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `path`           | `string`                                     | Yes      |                                                                                                                                                   |
| `includeMethods` | `boolean`                                    | Yes      | Include native __methods metadata on every serialized object (false by default to avoid duplicate result bloat).                                  |
| `maxDepth`       | `number (optional)`                          | No       | Nesting depth of the returned result (default 5); deeper levels come back as "[MaxDepth]". DRC details (PCB_Drc.check with details) need about 8. |
| `args`           | `string` \| `number` \| `boolean` \| `any[]` | Yes      |                                                                                                                                                   |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  ok: boolean;
  path: string;
  resolvedPath: string(optional);
  result: any(optional);
  error: string(optional);
  error_code: string(optional);
  details: Record<string, any>(optional);
}
```

---

## `easyeda_board_design_rules`

**Profile:** `core` | **Risk Level:** `low`

> Read the active EasyEDA DRC profile and its global safe-spacing matrix. Net-class membership and per-net overrides are reported separately and are not inferred.

### Input Parameters

| Parameter   | Type     | Required | Description |
| ----------- | -------- | -------- | ----------- |
| `projectId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  active_rule_configuration_name: string (optional);
  has_clearance_rules: boolean (optional);
  minimum_clearance_mm: number (optional);
  clearance_rule_count: number (optional);
  active_spacing_matrices: string[];
  data_source: 'active_rule_configuration';
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_board_dimensions`

**Profile:** `core` | **Risk Level:** `low`

> Get PCB outline dimensions, drilled-pad counts and minimum drill from verified pad/via inventories. Missing native drill evidence remains unknown; mounting-hole classification requires explicit evidence.

### Input Parameters

| Parameter   | Type     | Required | Description |
| ----------- | -------- | -------- | ----------- |
| `projectId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  width_mm: number (optional);
  height_mm: number (optional);
  shape: string (optional);
  mounting_hole_count: number (optional);
  drilled_pad_count: number (optional);
  plated_drill_pad_count: number (optional);
  unplated_drill_pad_count: number (optional);
  min_drill_mm: number (optional);
  area_mm2: number (optional);
  has_outline: boolean;
  unknown_fields: 'mounting_hole_count' | 'drilled_pad_count' | 'plated_drill_pad_count' | 'unplated_drill_pad_count' | 'min_drill_mm'[] (optional);
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_board_features`

**Profile:** `core` | **Risk Level:** `low`

> Get counts of board features. zones counts copper Pour boundaries only; native Fill and Region primitives are reported separately as fills and regions.

### Input Parameters

| Parameter   | Type     | Required | Description |
| ----------- | -------- | -------- | ----------- |
| `projectId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  vias: number (optional);
  tracks: number (optional);
  zones: number (optional);
  fills: number (optional);
  regions: number (optional);
  pads: number (optional);
  unknown_features: 'vias' | 'tracks' | 'zones' | 'fills' | 'regions' | 'pads' | 'components'[];
  components: number (optional);
  not_available: boolean (optional);
}
```

---

## `easyeda_board_layers`

**Profile:** `core` | **Risk Level:** `low`

> List all layers in the PCB design including signal, power, plane, and mechanical layers.

### Input Parameters

| Parameter   | Type     | Required | Description |
| ----------- | -------- | -------- | ----------- |
| `projectId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  layers: object[];
  total: number;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_board_stackup`

**Profile:** `core` | **Risk Level:** `low`

> Get the PCB layer stackup including thickness, material, and dielectric constants.

### Input Parameters

| Parameter   | Type     | Required | Description |
| ----------- | -------- | -------- | ----------- |
| `projectId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  total_layers: number;
  board_thickness_mm: number (optional);
  layers: object[];
  data_source: 'physical_stackup' | 'copper_layer_count_only' (optional);
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_bom_export`

**Profile:** `core` | **Risk Level:** `low`

> Export BOM to a local artifact file, or return downloadable CSV/JSON data directly to an MCP client in hosted Cloud mode. An inline payload is not automatically saved on the client device.

### Input Parameters

| Parameter   | Type                              | Required | Description                                                                                        |
| ----------- | --------------------------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `projectId` | `string`                          | Yes      |                                                                                                    |
| `format`    | `'csv'` \| `'json'` \| `'xlsx'`   | Yes      |                                                                                                    |
| `filePath`  | `string (optional)`               | No       | Local mode only: destination inside ARTIFACT_DIR. Omit for Cloud inline delivery.                  |
| `delivery`  | `'file'` \| `'inline' (optional)` | No       | Cloud defaults to inline CSV/JSON content for the MCP client to save; local mode defaults to file. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  format: string;
  file_path: string(optional);
  delivery: 'file' | 'inline'(optional);
  file_name: string(optional);
  mime_type: string(optional);
  content: string(optional);
  byte_length: number(optional);
  error: string(optional);
  exported: boolean;
  entry_count: number(optional);
  not_available: boolean(optional);
}
```

---

## `easyeda_bom_generate`

**Profile:** `core` | **Risk Level:** `low`

> Generate a bill of materials for the current schematic with grouping and formatting options. In a project with several schematics, focus a page of the one to list.

### Input Parameters

| Parameter   | Type                                   | Required | Description |
| ----------- | -------------------------------------- | -------- | ----------- |
| `projectId` | `string`                               | Yes      |             |
| `format`    | `'csv'` \| `'json'` \| `'xlsx'`        | Yes      |             |
| `groupBy`   | `'value'` \| `'lcsc'` \| `'footprint'` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  format: string;
  group_by: string;
  entries: object[];
  total_entries: number;
  not_available: boolean (optional);
  error_code: string (optional);
  error: string (optional);
}
```

---

## `easyeda_bom_quality_report`

**Profile:** `core` | **Risk Level:** `medium`

> Generate a BOM quality report that identifies unavailable, single-source, missing-MPN, missing-footprint, and low-stock items across configured suppliers.

### Input Parameters

| Parameter                   | Type                 | Required | Description |
| --------------------------- | -------------------- | -------- | ----------- |
| `projectId`                 | `string`             | Yes      |             |
| `low_stock_threshold`       | `number (optional)`  | No       |             |
| `require_mpn`               | `boolean (optional)` | No       |             |
| `require_footprint`         | `boolean (optional)` | No       |             |
| `stale_vendor_data_seconds` | `number (optional)`  | No       |             |
| `minimum_quality_score`     | `number (optional)`  | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  bom_id: string;
  generated_at: string;
  total_entries: number;
  summary: object;
  entries: object[];
  has_supplier_errors: boolean;
  not_available: boolean (optional);
}
```

---

## `easyeda_bom_sourcing`

**Profile:** `core` | **Risk Level:** `medium`

> Retrieve pricing and availability information for all parts in the project BOM from specified suppliers.

### Input Parameters

| Parameter   | Type                  | Required | Description |
| ----------- | --------------------- | -------- | ----------- |
| `projectId` | `string`              | Yes      |             |
| `suppliers` | `string[] (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  parts: object[];
  total_parts: number;
  keyless_sourcing_enabled: boolean (optional);
  not_available: boolean (optional);
}
```

---

## `easyeda_bom_validate`

**Profile:** `core` | **Risk Level:** `medium`

> Validate the project BOM against LCSC inventory to identify missing, obsolete, or alternate parts.

### Input Parameters

| Parameter   | Type     | Required | Description |
| ----------- | -------- | -------- | ----------- |
| `projectId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  total_parts: number;
  missing_lcsc: string[];
  invalid_lcsc: string[];
  unverified_lcsc: string[] (optional);
  obsolete: string[];
  valid_count: number;
  validated: boolean;
  not_available: boolean (optional);
}
```

---

## `easyeda_bridge_probe_methods`

**Profile:** `dev` | **Risk Level:** `medium`

> Query the EasyEDA Pro bridge for available API methods. Requires bridge connection. (dev/pro only)

### Input Parameters

| Parameter | Type                | Required | Description |
| --------- | ------------------- | -------- | ----------- |
| `filter`  | `string (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  methods: object[];
  total: number;
  source: 'loader_status' | 'server_registry' (optional);
  dispatcher_build_id: string (optional);
}
```

---

## `easyeda_bridge_status`

**Profile:** `core` | **Risk Level:** `low`

> Check EasyEDA Pro bridge connection status, version, and capabilities.

### Input Parameters

No parameters required.

### Output Format

Returns a JSON object matching the schema:

```ts
{
  connected: boolean;
  bridge_version: string (optional);
  easyeda_version: string (optional);
  capabilities: string[] (optional);
  dev_mode: boolean (optional);
  last_heartbeat_ms: number (optional);
  uptime_ms: number (optional);
  status_error: string (optional);
  blocked_by_other_instance: boolean (optional);
  owner_pid: number (optional);
  owner_port: number (optional);
  diagnostics: object (optional);
  native_zone_safety: object (optional);
  native_zone_safety_warning: string (optional);
  native_zone_host_reservation: 'unreserved' | 'reserved' | 'unknown';
}
```

---

## `easyeda_canvas_capture`

**Profile:** `core` | **Risk Level:** `low`

> Capture the visible EasyEDA schematic/PCB canvas as PNG. Captures the given tab or last-focused tab. Oversized PNGs are downsampled without cropping and report original/final dimensions.

### Input Parameters

| Parameter | Type                | Required | Description |
| --------- | ------------------- | -------- | ----------- |
| `tabId`   | `string (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  captured: boolean;
  mime_type: string(optional);
  file_name: string(optional);
  byte_length: number(optional);
  image_base64: string(optional);
  original_image_dimensions: object(optional);
  image_dimensions: object(optional);
  downsampled: boolean(optional);
  payload_budget_bytes: number(optional);
  capture_warning: string(optional);
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_canvas_capture_region`

**Profile:** `core` | **Risk Level:** `low`

> Zoom to a rectangular document/canvas region and capture it as PNG. This moves the visible viewport. Oversized PNGs are downsampled without cropping, preserving the complete requested region.

### Input Parameters

| Parameter | Type                | Required | Description                                            |
| --------- | ------------------- | -------- | ------------------------------------------------------ |
| `left`    | `number`            | Yes      | First horizontal edge in document/canvas coordinates.  |
| `right`   | `number`            | Yes      | Second horizontal edge; either edge order is accepted. |
| `top`     | `number`            | Yes      | First vertical edge in document/canvas coordinates.    |
| `bottom`  | `number`            | Yes      | Second vertical edge; either edge order is accepted.   |
| `tabId`   | `string (optional)` | No       |                                                        |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  captured: boolean;
  mime_type: string(optional);
  file_name: string(optional);
  byte_length: number(optional);
  image_base64: string(optional);
  original_image_dimensions: object(optional);
  image_dimensions: object(optional);
  downsampled: boolean(optional);
  payload_budget_bytes: number(optional);
  capture_warning: string(optional);
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_canvas_locate`

**Profile:** `core` | **Risk Level:** `low`

> Zoom canvas to x/y (PCB/footprint: mil; schematic/symbol: 0.01 inch). Needs both x and y; scaleRatio 200 means 200%, default 100. Returned viewport bounds use requested document units only when center-based 1x/10x scaling is verified; otherwise the unit is unverified. Changes the user's viewport.

### Input Parameters

| Parameter    | Type                | Required | Description |
| ------------ | ------------------- | -------- | ----------- |
| `x`          | `number (optional)` | No       |             |
| `y`          | `number (optional)` | No       |             |
| `scaleRatio` | `number (optional)` | No       |             |
| `tabId`      | `string (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  located: boolean;
  left: number(optional);
  right: number(optional);
  top: number(optional);
  bottom: number(optional);
  viewport_unit: 'document' | 'unverified'(optional);
  coordinate_alignment: 'verified' | 'unverified'(optional);
  viewport_scale_applied: number(optional);
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_catalog_list`

**Profile:** `pro` | **Risk Level:** `low`

> List devices cached by easyeda_catalog_verify_device, with their validation status and provenance. Optionally filter by status (resolved/partial/unresolved). This is a local cache only — never redistributed.

### Input Parameters

| Parameter | Type                                                     | Required | Description |
| --------- | -------------------------------------------------------- | -------- | ----------- |
| `status`  | `'resolved'` \| `'partial'` \| `'unresolved' (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  devices: object[];
  total: number;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_catalog_verify_device`

**Profile:** `pro` | **Risk Level:** `medium`

> Resolve an LCSC part number into a catalog device entry (keyless LCSC metadata plus an EasyEDA symbol/footprint reference, if already known locally), validate it, and write it to the local device cache (confirmWrite required). Does NOT verify pin/pad geometry — see docs/catalog-ingestion.md.

### Input Parameters

| Parameter      | Type      | Required | Description |
| -------------- | --------- | -------- | ----------- |
| `lcscId`       | `string`  | Yes      |             |
| `confirmWrite` | `boolean` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  lcsc_id: string;
  status: 'resolved' | 'partial' | 'unresolved';
  valid: boolean;
  errors: object[];
  warnings: object[];
  provenance: object;
  entry: object;
  cached: boolean;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_component_probe`

**Profile:** `dev` | **Risk Level:** `low`

> Inspect live schematic component objects, including available methods and state getter values, to validate EasyEDA runtime mappings.

### Input Parameters

| Parameter | Type     | Required | Description |
| --------- | -------- | -------- | ----------- |
| `limit`   | `number` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  total: number;
  samples: any[];
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_design_rules_lookup`

**Profile:** `core` | **Risk Level:** `low`

> Look up bounded trace/current, clearance, routing, decoupling, bulk capacitance and DFM guidance. Source-declared isolation, creepage and ESD/EMC review reports warnings or UNKNOWN, never safety certification.

### Input Parameters

| Parameter                  | Type                                                                                                                                                                                                                                     | Required | Description                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `topic`                    | `'trace-width'` \| `'trace-current-review'` \| `'max-current'` \| `'clearance'` \| `'protocol-routing'` \| `'decoupling'` \| `'bulk-capacitance'` \| `'dfm-checklist'` \| `'isolation-emc-review'`                                       | Yes      | Reference topic to look up.                                                                    |
| `currentA`                 | `number (optional)`                                                                                                                                                                                                                      | No       | Required when topic is trace-width. Load current in amperes.                                   |
| `traceWidthMils`           | `number (optional)`                                                                                                                                                                                                                      | No       | Required when topic is max-current. Trace width in mils.                                       |
| `traceWidthMm`             | `number (optional)`                                                                                                                                                                                                                      | No       | Optional caller-supplied routed trace width (mm); not a verified EasyEDA measurement.          |
| `neckDownWidthMm`          | `number (optional)`                                                                                                                                                                                                                      | No       | Optional caller-supplied narrowest route segment (mm); not a verified whole-route measurement. |
| `manufacturerMinWidthMm`   | `number (optional)`                                                                                                                                                                                                                      | No       | Optional manufacturer trace minimum (mm); not a verified fabrication capability.               |
| `environment`              | `'still-air'` \| `'forced-air'` \| `'vacuum'` \| `'unspecified' (optional)`                                                                                                                                                              | No       | Qualitative thermal environment context; no thermal correction is assumed.                     |
| `temperatureRiseC`         | `number (optional)`                                                                                                                                                                                                                      | No       | Required for trace-width and max-current. Allowed temperature rise in °C.                      |
| `layer`                    | `'external'` \| `'internal' (optional)`                                                                                                                                                                                                  | No       | Required for trace-width and max-current. Conductor layer location.                            |
| `copperWeightOz`           | `number (optional)`                                                                                                                                                                                                                      | No       | Required for trace-width and max-current. Copper weight in oz/ft².                             |
| `voltageV`                 | `number (optional)`                                                                                                                                                                                                                      | No       | Required when topic is clearance. Working voltage in volts.                                    |
| `location`                 | `'external'` \| `'internal' (optional)`                                                                                                                                                                                                  | No       | Required when topic is clearance. Clearance location.                                          |
| `protocol`                 | `'usb2'` \| `'usb3'` \| `'rs485'` \| `'i2c'` \| `'spi'` \| `'uart'` \| `'ethernet-10-100'` \| `'ethernet-1000' (optional)`                                                                                                               | No       | Optional protocol filter when topic is protocol-routing.                                       |
| `category`                 | `'digital-logic'` \| `'mcu'` \| `'analog'` \| `'rf'` \| `'crystal-oscillator'` \| `'power-regulator'` \| `'clearance'` \| `'drilling'` \| `'copper'` \| `'solder-mask'` \| `'silkscreen'` \| `'panelization'` \| `'assembly' (optional)` | No       | Optional category filter for decoupling or dfm-checklist.                                      |
| `loadA`                    | `number (optional)`                                                                                                                                                                                                                      | No       | Required when topic is bulk-capacitance. Load current in amperes.                              |
| `minBulkCapacitanceUfPerA` | `number (optional)`                                                                                                                                                                                                                      | No       | Optional minimum bulk capacitance per ampere in µF/A.                                          |
| `minBulkCapacitanceUf`     | `number (optional)`                                                                                                                                                                                                                      | No       | Optional absolute minimum bulk capacitance in µF.                                              |
| `id`                       | `string (optional)`                                                                                                                                                                                                                      | No       | Optional DFM checklist item id.                                                                |
| `review`                   | `object (optional)`                                                                                                                                                                                                                      | No       | Optional source-declared insulation/EMC observations. Required for isolation-emc-review.       |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  topic: string;
  traceWidth: object (optional);
  traceCurrentReview: object (optional);
  maxCurrent: object (optional);
  clearance: object (optional);
  protocolRouting: object (optional);
  protocolRoutingList: object[] (optional);
  decoupling: object (optional);
  decouplingList: object[] (optional);
  bulkCapacitance: object (optional);
  dfmChecklist: object[] (optional);
  dfmChecklistItem: object (optional);
  isolationEmcReview: object (optional);
  error: string (optional);
}
```

---

## `easyeda_document_activate`

**Profile:** `core` | **Risk Level:** `low`

> Open if needed and focus one schematic page or PCB of the active project by document UUID, then verify the focus by read-back. Changes only UI focus, never design data.

### Input Parameters

| Parameter    | Type     | Required | Description |
| ------------ | -------- | -------- | ----------- |
| `projectId`  | `string` | Yes      |             |
| `documentId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  status: string;
  errorCode: string(optional);
  projectId: string(optional);
  documentId: string(optional);
  type: 'pcb' | 'schematic'(optional);
  tabId: string(optional);
}
```

---

## `easyeda_drc_run`

**Profile:** `core` | **Risk Level:** `medium`

> Run EasyEDA Pro's native PCB DRC and refresh its visible DRC panel. Requires a PCB document to be focused; otherwise returns an indeterminate not_available result with an actionable focus error. Returns coarse severity counts; per-violation detail stays in EasyEDA Pro.

### Input Parameters

| Parameter   | Type                  | Required | Description |
| ----------- | --------------------- | -------- | ----------- |
| `projectId` | `string`              | Yes      |             |
| `rules`     | `string[] (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  violations: object[];
  total_violations: number;
  error_count: number;
  warning_count: number;
  passed: boolean | null;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_engineering_review`

**Profile:** `core` | **Risk Level:** `low`

> Read PCB inspection evidence and summarize existing constraint rules with stable findings, source provenance and explicit unknowns. Does not execute ERC, DRC, design writes or exports, and cannot approve fabrication.

### Input Parameters

| Parameter   | Type     | Required | Description |
| ----------- | -------- | -------- | ----------- |
| `projectId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  overall_status: 'PASS' | 'FAIL' | 'WARNING' | 'UNKNOWN' | 'NOT_APPLICABLE';
  pcb_context: 'observed' | 'unverified';
  runtime: object;
  groups: object;
  source_version: object;
  observations: object[];
  input_evidence: object[];
  findings: object[];
  summary: object;
  human_review_required: string[];
  engineering_sign_off: 'false';
}
```

---

## `easyeda_erc_run`

**Profile:** `core` | **Risk Level:** `medium`

> Run native schematic ERC and supplement aggregate counts with inferred_floating_pins. Requires a focused schematic. Explicit focused is supported; page/all_pages fail closed on EasyEDA Pro 3.2.149. Native counts remain authoritative; unavailable focus returns not_available.

### Input Parameters

| Parameter   | Type                                                | Required | Description |
| ----------- | --------------------------------------------------- | -------- | ----------- |
| `projectId` | `string`                                            | Yes      |             |
| `checks`    | `string[] (optional)`                               | No       |             |
| `pageUuid`  | `string (optional)`                                 | No       |             |
| `scope`     | `'focused'` \| `'page'` \| `'all_pages' (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  violations: object[];
  total_violations: number;
  error_count: number;
  warning_count: number;
  passed: boolean | null;
  inferred_floating_pins: object[] (optional);
  detail_source: 'inferred_partial' | 'native_aggregate_only' (optional);
  read_scope: object (optional);
  not_available: boolean (optional);
  error_code: string (optional);
  error_data: object (optional);
  error: string (optional);
}
```

---

## `easyeda_export_3d`

**Profile:** `pro` | **Risk Level:** `low`

> Export the focused PCB as STEP or OBJ (PCB_ManufactureData.get3DFile, beta) for mechanical integration. Only component models imported as STEP appear; others can be boxed by height.

### Input Parameters

| Parameter            | Type                                                                           | Required | Description                                                                                   |
| -------------------- | ------------------------------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------- |
| `projectId`          | `string`                                                                       | Yes      |                                                                                               |
| `filePath`           | `string (optional)`                                                            | No       | Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum). |
| `fileType`           | `'step'` \| `'obj'`                                                            | Yes      |                                                                                               |
| `elements`           | `'Component Model'` \| `'Via'` \| `'Silkscreen'` \| `'Wire In Signal Layer'[]` | Yes      |                                                                                               |
| `modelMode`          | `'Outfit'` \| `'Parts'`                                                        | Yes      |                                                                                               |
| `autoGenerateModels` | `boolean`                                                                      | Yes      |                                                                                               |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  delivery: 'file' | 'inline'(optional);
  file_name: string(optional);
  content_base64: string(optional);
  sha256: string(optional);
  project_id: string;
  file_type: 'step' | 'obj'(optional);
  file_path: string(optional);
  byte_length: number(optional);
  exported: boolean;
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_export_design_file`

**Profile:** `experimental` | **Risk Level:** `low`

> Experimental: export IPC-2581C, IPC-D-356A, PCB info, test points or PADS (PCB focused) or schematic SVG (schematic focused) via beta EasyEDA APIs. Payloads are format-checked; file delivery writes to the server ARTIFACT_DIR, inline (Cloud) returns up to 1 MiB.

### Input Parameters

| Parameter   | Type                                                                                                   | Required | Description                                                                                                                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projectId` | `string`                                                                                               | Yes      |                                                                                                                                                                                                                 |
| `kind`      | `'ipc2581'` \| `'ipc_d356'` \| `'pcb_info'` \| `'test_points'` \| `'pads_layout'` \| `'schematic_svg'` | Yes      |                                                                                                                                                                                                                 |
| `filePath`  | `string (optional)`                                                                                    | No       | File delivery only: destination inside the MCP server ARTIFACT_DIR.                                                                                                                                             |
| `delivery`  | `'file'` \| `'inline' (optional)`                                                                      | No       | file writes on the MCP server host (local default); inline returns base64 content in the response (hosted Cloud default and only option there). Inline content is not saved automatically on the client device. |
| `unit`      | `'mm'` \| `'inch'`                                                                                     | Yes      | IPC-2581 only: output unit.                                                                                                                                                                                     |
| `oemNumber` | `'Device'` \| `'Manufacturer Part'` \| `'Supplier Part'` \| `'Comment'`                                | Yes      | IPC-2581 only: component attribute used as the OEM part number.                                                                                                                                                 |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  kind: string;
  delivery: 'file' | 'inline'(optional);
  file_path: string(optional);
  file_name: string(optional);
  mime_type: string(optional);
  content_base64: string(optional);
  byte_length: number(optional);
  sha256: string(optional);
  exported: boolean;
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_export_fabrication_package`

**Profile:** `pro` | **Risk Level:** `medium`

> Export the focused PCB as one folder inside ARTIFACT_DIR: the Gerber archive plus, for assembly, a JLCPCB-layout BOM and the placement file, with a checksummed manifest. Requires expectedPcbUuid and writes nothing unless every part is valid. No order is placed.

### Input Parameters

| Parameter         | Type                  | Required | Description                                                                       |
| ----------------- | --------------------- | -------- | --------------------------------------------------------------------------------- |
| `projectId`       | `string`              | Yes      | EasyEDA project UUID of the focused PCB.                                          |
| `expectedPcbUuid` | `string`              | Yes      | Focused PCB document UUID; the export is refused on any other focused document.   |
| `target`          | `'jlcpcb'`            | Yes      | Manufacturer whose BOM and placement column layout the package follows.           |
| `packageName`     | `string (optional)`   | No       | Folder name directly inside ARTIFACT_DIR. Defaults to the project id.             |
| `includeAssembly` | `boolean`             | Yes      | Also export the BOM and placement file needed for an assembly order.              |
| `consistencyMode` | `'block'` \| `'warn'` | Yes      | block writes nothing when the manifest checks fail; warn writes and reports them. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  exported: boolean;
  status: 'exported' | 'exported_with_issues' | 'blocked_by_manifest' | 'export_failed' | 'target_unverified' | 'hosted_unsupported' | 'write_failed';
  failed_step: 'target' | 'gerbers' | 'pick_place' | 'bom' (optional);
  pcb_uuid: string (optional);
  board: object (optional);
  package_dir: string (optional);
  manifest_path: string (optional);
  files: object[] (optional);
  gerbers: object (optional);
  bom: object (optional);
  placement: object (optional);
  manifest_valid: boolean (optional);
  issues: object[] (optional);
  warnings: string[] (optional);
  manual_review_required: 'true';
  fabrication_approval: 'false';
  error: string (optional);
}
```

---

## `easyeda_export_gerbers`

**Profile:** `core` | **Risk Level:** `medium`

> Export PCB design to Gerber files for PCB fabrication.

### Input Parameters

| Parameter          | Type                                                  | Required | Description                                                                                   |
| ------------------ | ----------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `projectId`        | `string`                                              | Yes      |                                                                                               |
| `filePath`         | `string (optional)`                                   | No       | Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum). |
| `drillFormat`      | `'excellon'` \| `'millimeter'` \| `'inch' (optional)` | No       |                                                                                               |
| `excludeLayer`     | `string[] (optional)`                                 | No       |                                                                                               |
| `ledPanel`         | `boolean (optional)`                                  | No       |                                                                                               |
| `productionReview` | `object (optional)`                                   | No       |                                                                                               |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  delivery: 'file' | 'inline'(optional);
  file_name: string(optional);
  content_base64: string(optional);
  sha256: string(optional);
  project_id: string;
  artifact_path: string(optional);
  byte_length: number(optional);
  file_count: number(optional);
  exported: boolean;
  blocked_by_production_review: boolean(optional);
  production_review: object(optional);
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_export_netlist`

**Profile:** `pro` | **Risk Level:** `low`

> Export the schematic netlist in a specified EDA tool format (PADS, Allegro, or Altium).

### Input Parameters

| Parameter   | Type                                  | Required | Description                                                                                   |
| ----------- | ------------------------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `projectId` | `string`                              | Yes      |                                                                                               |
| `format`    | `'pads'` \| `'allegro'` \| `'altium'` | Yes      |                                                                                               |
| `filePath`  | `string (optional)`                   | No       | Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum). |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  delivery: 'file' | 'inline'(optional);
  file_name: string(optional);
  content_base64: string(optional);
  sha256: string(optional);
  project_id: string;
  format: string;
  file_path: string(optional);
  byte_length: number(optional);
  net_count: number(optional);
  exported: boolean;
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_export_odb`

**Profile:** `experimental` | **Risk Level:** `low`

> Experimental ODB++ archive export using EasyEDA Pro BETA API. Returns an archive for inspection, not verified fabrication data. Do not use in production.

### Input Parameters

| Parameter        | Type                | Required | Description                                                                                   |
| ---------------- | ------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `projectId`      | `string`            | Yes      |                                                                                               |
| `filePath`       | `string (optional)` | No       | Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum). |
| `platedHoles`    | `boolean`           | Yes      |                                                                                               |
| `nonPlatedHoles` | `boolean`           | Yes      |                                                                                               |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  delivery: 'file' | 'inline'(optional);
  file_name: string(optional);
  content_base64: string(optional);
  sha256: string(optional);
  project_id: string;
  format: 'tgz' | 'zip'(optional);
  file_path: string(optional);
  byte_length: number(optional);
  exported: boolean;
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_export_pdf`

**Profile:** `pro` | **Risk Level:** `low`

> Export the schematic and/or board layout to PDF.

### Input Parameters

| Parameter     | Type                                   | Required | Description                                                                                   |
| ------------- | -------------------------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `projectId`   | `string`                               | Yes      |                                                                                               |
| `scope`       | `'schematic'` \| `'board'` \| `'both'` | Yes      |                                                                                               |
| `orientation` | `'portrait'` \| `'landscape'`          | Yes      |                                                                                               |
| `filePath`    | `string (optional)`                    | No       | Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum). |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  delivery: 'file' | 'inline'(optional);
  file_name: string(optional);
  content_base64: string(optional);
  sha256: string(optional);
  project_id: string;
  scope: string;
  orientation: string;
  file_path: string(optional);
  byte_length: number(optional);
  pages: number(optional);
  exported: boolean;
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_export_pick_place`

**Profile:** `pro` | **Risk Level:** `low`

> Export pick-and-place (centroid) file for PCB assembly. Contains component reference, position, rotation, and layer.

### Input Parameters

| Parameter   | Type                | Required | Description                                                                                   |
| ----------- | ------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `projectId` | `string`            | Yes      |                                                                                               |
| `format`    | `'csv'` \| `'txt'`  | Yes      |                                                                                               |
| `filePath`  | `string (optional)` | No       | Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum). |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  delivery: 'file' | 'inline'(optional);
  file_name: string(optional);
  content_base64: string(optional);
  sha256: string(optional);
  project_id: string;
  format: string;
  file_path: string(optional);
  byte_length: number(optional);
  component_count: number(optional);
  exported: boolean;
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_extension_call`

**Profile:** `experimental` | **Risk Level:** `high`

> Experimental: call a service another EasyEDA extension registered with sys_MessageBus.rpcServicePublic under an mcp. topic. Disabled unless the topic is listed in BRIDGE_EXTENSION_RPC_TOPICS. Sends JSON data only; the service, not this server, decides what it does. May mutate designs; requires confirmWrite=true.

### Input Parameters

| Parameter      | Type             | Required | Description                                                            |
| -------------- | ---------------- | -------- | ---------------------------------------------------------------------- |
| `confirmWrite` | `'true'`         | Yes      | Explicit approval for this potentially destructive service invocation. |
| `topic`        | `string`         | Yes      | Public message-bus topic in the mcp. namespace, e.g. mcp.rcp.checkNet. |
| `message`      | `any (optional)` | No       | JSON payload passed as the single argument to the service handler.     |
| `timeoutMs`    | `number`         | Yes      | How long the service may take to reply.                                |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  topic: string;
  ok: boolean;
  result: any(optional);
  disabled: boolean(optional);
  error: string(optional);
  outcomeUnknown: boolean(optional);
}
```

---

## `easyeda_get_capabilities`

**Profile:** `core` | **Risk Level:** `low`

> Return server capabilities, including available profiles, enabled feature flags, and supported operations.

### Input Parameters

No parameters required.

### Output Format

Returns a JSON object matching the schema:

```ts
{
  server_name: string;
  server_version: string;
  protocol_version: string;
  profiles: object[];
  current_profile: string;
  feature_flags: Record<string, boolean>;
  feature_maturity: Record<string, object>;
  transports: string[];
}
```

---

## `easyeda_get_feature_flags`

**Profile:** `core` | **Risk Level:** `low`

> Return current feature flag values.

### Input Parameters

No parameters required.

### Output Format

Returns a JSON object matching the schema:

```ts
{
  flags: Record<string, boolean>;
  maturity: Record<string, object>;
}
```

---

## `easyeda_get_server_config`

**Profile:** `core` | **Risk Level:** `low`

> Return safe (redacted) server configuration. Secrets are never exposed.

### Input Parameters

| Parameter       | Type      | Required | Description |
| --------------- | --------- | -------- | ----------- |
| `include_flags` | `boolean` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  node_env: string;
  log_level: string;
  profile: string;
  transport: string;
  bridge_host: string;
  bridge_port: number;
  mcp_protocol_version: string;
  flags: Record<string, boolean>(optional);
  feature_maturity: Record<string, object>;
}
```

---

## `easyeda_get_tool_profiles`

**Profile:** `core` | **Risk Level:** `low`

> List available tool profiles and their descriptions.

### Input Parameters

No parameters required.

### Output Format

Returns a JSON object matching the schema:

```ts
{
  current: string;
  profiles: object[];
}
```

---

## `easyeda_health_check`

**Profile:** `core` | **Risk Level:** `low`

> Return server health status in one call: runtime version, active profile, bridge state and whether another local server owns it, EasyEDA version, keyless sourcing state, and starter catalog size. Intended as the single actionable status check after first connecting the bridge extension.

### Input Parameters

No parameters required.

### Output Format

Returns a JSON object matching the schema:

```ts
{
  status: 'ok' | 'degraded' | 'unavailable';
  version: string;
  node_version: string;
  profile: string;
  transport: string;
  bridge_connected: boolean;
  easyeda_version: string(optional);
  extension_version: string(optional);
  extension_version_mismatch: boolean;
  registry_mismatch: boolean;
  bridge_role: 'owner' | 'follower'(optional);
  owner_server_version: string(optional);
  owner_version_mismatch: boolean;
  keyless_sourcing_enabled: boolean;
  catalog_device_count: number;
  blocked_by_other_instance: boolean(optional);
  owner_pid: number(optional);
  owner_port: number(optional);
  status_error: string(optional);
  ups: number;
}
```

---

## `easyeda_jlcpcb_quote_workflow`

**Profile:** `pro` | **Risk Level:** `medium`

> Prepare a non-binding JLCPCB quote workflow snapshot with explicit human-review gates and audit evidence. This tool never places orders or performs paid operations.

### Input Parameters

| Parameter                | Type                                                | Required | Description |
| ------------------------ | --------------------------------------------------- | -------- | ----------- |
| `provider`               | `'jlcpcb'` \| `'custom'`                            | Yes      |             |
| `action`                 | `'estimate'` \| `'verify_quote'` \| `'place_order'` | Yes      |             |
| `projectId`              | `string (optional)`                                 | No       |             |
| `board`                  | `object`                                            | Yes      |             |
| `quote`                  | `object (optional)`                                 | No       |             |
| `confirmation`           | `object (optional)`                                 | No       |             |
| `vendorTermsReviewed`    | `boolean (optional)`                                | No       |             |
| `productionFilesReady`   | `boolean (optional)`                                | No       |             |
| `exportManifestVerified` | `boolean (optional)`                                | No       |             |
| `productionReviewPassed` | `boolean (optional)`                                | No       |             |
| `allowedPaidOperations`  | `boolean (optional)`                                | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  provider: string;
  action: string;
  project_id: string;
  status: string;
  allowed: boolean;
  quote: object;
  risk: object;
  issues: object[];
  audit: object;
  summary: string;
  unsupported_operations: string[];
}
```

---

## `easyeda_library_update_device_metadata`

**Profile:** `core` | **Risk Level:** `medium`

> Preview/apply string-valued Personal Device properties with explicit thumbnail reinsertion. Requires preview fingerprint, image hash and confirmWrite. Verifies saved metadata, identical image bytes and preserved fields. Limited to exact EasyEDA versions 3.2.206 and 4.1.126; never infers engineering approval.

### Input Parameters

| Parameter                 | Type                                                          | Required | Description |
| ------------------------- | ------------------------------------------------------------- | -------- | ----------- |
| `libraryUuid`             | `string`                                                      | Yes      |             |
| `deviceUuid`              | `string`                                                      | Yes      |             |
| `properties`              | `Record<string, string>`                                      | Yes      |             |
| `expectedFingerprint`     | `string (optional)`                                           | No       |             |
| `thumbnailPolicy`         | `'reinsert-existing' (optional)`                              | No       |             |
| `expectedThumbnailSha256` | `string (optional)`                                           | No       |             |
| `mode`                    | `'preview'` \| `'apply'`                                      | Yes      |             |
| `confirmWrite`            | `boolean (optional)`                                          | No       |             |
| `writeMode`               | `'plan'` \| `'preview'` \| `'apply'` \| `'verify' (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  libraryUuid: string;
  deviceUuid: string;
  status: 'preview' | 'unchanged' | 'verified' | 'rejected' | 'uncertain' | 'verification_failed';
  writeOutcome: 'not_attempted' | 'acknowledged' | 'rejected' | 'unknown';
  verified: boolean;
  requested: object;
  saved: object (optional);
  fingerprintBefore: string (optional);
  fingerprintAfter: string (optional);
  runtimeVersion: string (optional);
  thumbnail: object (optional);
  changedFields: string[];
  preservationChecks: object[];
  errors: object[];
}
```

---

## `easyeda_live_smoke_report`

**Profile:** `dev` | **Risk Level:** `low`

> Run a read-only live smoke report against the connected EasyEDA bridge and return status, API inventory, components, wires, and schematic nets in one response.

### Input Parameters

| Parameter    | Type      | Required | Description |
| ------------ | --------- | -------- | ----------- |
| `projectId`  | `string`  | Yes      |             |
| `limit`      | `number`  | Yes      |             |
| `includeRaw` | `boolean` | Yes      |             |
| `timeoutMs`  | `number`  | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  ok: boolean;
  project_id: string;
  generated_at: string;
  checks: object[];
  summary: object;
  raw: object (optional);
}
```

---

## `easyeda_live_write_regression`

**Profile:** `dev` | **Risk Level:** `medium`

> Exercise real schematic (and optionally PCB) write paths against the bridge — place, connect, wire, delete — reporting pass/fail per step, then clean up its own scratch primitives. Needs a test device from schematic_search_device and the matching tab focused.

### Input Parameters

| Parameter        | Type                                 | Required | Description                                                                   |
| ---------------- | ------------------------------------ | -------- | ----------------------------------------------------------------------------- |
| `projectId`      | `string`                             | Yes      |                                                                               |
| `testDeviceItem` | `object`                             | Yes      |                                                                               |
| `scope`          | `'schematic'` \| `'pcb'` \| `'both'` | Yes      |                                                                               |
| `confirmWrite`   | `'true'`                             | Yes      | Must be the literal boolean true (not the string "true") to allow this write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  ok: boolean;
  project_id: string;
  scope: string;
  steps: object[];
  cleanup_performed: boolean;
}
```

---

## `easyeda_observability_report`

**Profile:** `core` | **Risk Level:** `low`

> Return latency budgets, runtime metrics, cache/vendor timing snapshot, and storage retention policy for performance diagnostics.

### Input Parameters

| Parameter             | Type      | Required | Description |
| --------------------- | --------- | -------- | ----------- |
| `includeRecentEvents` | `boolean` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  generated_at: string;
  server_version: string;
  budgets: object[];
  metrics: object;
  retention: object;
  timeout_policy: object;
}
```

---

## `easyeda_pcb_3d_preview`

**Profile:** `pro` | **Risk Level:** `low`

> Render the focused PCB native OBJ export as a PNG without design edits. Beta export API, tested on EasyEDA Pro 4.1.140. Not a native screenshot. Models may be missing, placeholders, or omitted on large boards; not clearance, dimension or manufacturing evidence. Requires export permission.

### Input Parameters

| Parameter   | Type                           | Required | Description |
| ----------- | ------------------------------ | -------- | ----------- |
| `projectId` | `string`                       | Yes      |             |
| `pcbId`     | `string`                       | Yes      |             |
| `view`      | `'isometric'` \| `'underside'` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  pcb_id: string;
  view: 'isometric' | 'underside';
  preview_generated: boolean;
  source: 'exported-obj-geometry';
  native_capture: 'false';
  model_coverage: 'unverified';
  component_models_included: boolean (optional);
  warnings: string[];
  source_sha256: string (optional);
  vertex_count: number (optional);
  triangle_count: number (optional);
  image_dimensions: object (optional);
  image_base64: string (optional);
  mime_type: 'image/png' (optional);
  not_available: boolean (optional);
  error_code: string (optional);
  error: string (optional);
}
```

---

## `easyeda_pcb_add_region`

**Profile:** `full` | **Risk Level:** `high`

> Create a native EasyEDA PCB Region/keepout from a typed polygon and documented rule values. This is not a copper pour/zone. Success requires getAll-backed read-back; unconfirmed optional name/lineWidth values cause rollback.

### Input Parameters

| Parameter                   | Type                                                                                                  | Required | Description                                                                                                                                                                                     |
| --------------------------- | ----------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layer`                     | `'1'` \| `'2'` \| `'12'` \| `number`                                                                  | Yes      | EasyEDA TPCB_LayersOfRegion layer: TOP=1, BOTTOM=2, MULTI=12, or INNER_1..INNER_30=15..44.                                                                                                      |
| `polygon`                   | `number` \| `string[]` \| `number` \| `string[][]`                                                    | Yes      | One EasyEDA polygon source array, or an array of source arrays for a complex polygon with multiple contours.                                                                                    |
| `ruleType`                  | `'NO_COMPONENTS'` \| `'NO_WIRES'` \| `'NO_FILLS'` \| `'NO_POURS'` \| `'NO_INNER_ELECTRICAL_LAYERS'[]` | Yes      | EPCB_PrimitiveRegionRuleType values to enforce in this region.                                                                                                                                  |
| `name`                      | `string (optional)`                                                                                   | No       | Optional native Region name. EasyEDA Pro 3.2.149 may omit this field on persisted read-back; when requested but not confirmed, the tool fails closed and rolls the Region back.                 |
| `lineWidth`                 | `number (optional)`                                                                                   | No       | Optional native EasyEDA PCB line width. EasyEDA Pro 3.2.149 may normalize this field on persisted read-back; when requested but not confirmed, the tool fails closed and rolls the Region back. |
| `locked`                    | `boolean`                                                                                             | Yes      |                                                                                                                                                                                                 |
| `confirmWrite`              | `'true'`                                                                                              | Yes      | Must be the literal boolean true (not the string "true") to allow this write.                                                                                                                   |
| `expectedPcbUuid`           | `string (optional)`                                                                                   | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.                                                                                                              |
| `expectedSchematicPageUuid` | `string (optional)`                                                                                   | No       | Expected focused schematic page UUID; reject a different focused page before a write.                                                                                                           |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  primitiveId: string (optional);
  ruleType: 'NO_COMPONENTS' | 'NO_WIRES' | 'NO_FILLS' | 'NO_POURS' | 'NO_INNER_ELECTRICAL_LAYERS'[] (optional);
  ruleTypeValues: number[] (optional);
  readBack: object (optional);
  rolledBack: boolean (optional);
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_add_silkscreen_line`

**Profile:** `full` | **Risk Level:** `medium`

> Draw a non-electrical line on the PCB (e.g. Top/Bottom Silkscreen) for section dividers or board art — reuses the same PCB_PrimitiveLine primitive as add_track but with an empty net name, so it never appears in the netlist or ratsnest.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `layer`                     | `number`            | Yes      | Layer id, e.g. 3 = Top Silkscreen, 4 = Bottom Silkscreen                              |
| `startX`                    | `number`            | Yes      |                                                                                       |
| `startY`                    | `number`            | Yes      |                                                                                       |
| `endX`                      | `number`            | Yes      |                                                                                       |
| `endY`                      | `number`            | Yes      |                                                                                       |
| `lineWidth`                 | `number (optional)` | No       |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  primitiveId: string(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_pcb_add_text`

**Profile:** `full` | **Risk Level:** `medium`

> Place a text primitive on a PCB layer (typically Top/Bottom Silkscreen) — reference labels, section titles, assembly notes. Signature recovered from PCB_PrimitiveString: fontFamily must be a name the runtime's font list actually contains — "default" (font 45, width 6, align 3) verified live in Web 3.2.209.

### Input Parameters

| Parameter                   | Type                 | Required | Description                                                                           |
| --------------------------- | -------------------- | -------- | ------------------------------------------------------------------------------------- |
| `layer`                     | `number`             | Yes      | Layer id, e.g. 3 = Top Silkscreen, 4 = Bottom Silkscreen                              |
| `x`                         | `number`             | Yes      |                                                                                       |
| `y`                         | `number`             | Yes      |                                                                                       |
| `text`                      | `string`             | Yes      |                                                                                       |
| `fontFamily`                | `string (optional)`  | No       |                                                                                       |
| `fontSize`                  | `number (optional)`  | No       |                                                                                       |
| `lineWidth`                 | `number (optional)`  | No       |                                                                                       |
| `alignMode`                 | `number (optional)`  | No       |                                                                                       |
| `rotation`                  | `number (optional)`  | No       |                                                                                       |
| `reverse`                   | `boolean (optional)` | No       |                                                                                       |
| `expansion`                 | `number (optional)`  | No       |                                                                                       |
| `mirror`                    | `boolean (optional)` | No       |                                                                                       |
| `locked`                    | `boolean (optional)` | No       |                                                                                       |
| `confirmWrite`              | `'true'`             | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)`  | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`  | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  primitiveId: string(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_pcb_add_track`

**Profile:** `core` | **Risk Level:** `medium`

> Draw a copper track/trace on the PCB board. A multi-point path is written as one line segment per consecutive point pair (all sharing netName, so they form one electrical track — same coordinate/name merge model as schematic wires).

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `points`                    | `object[]`          | Yes      |                                                                                       |
| `layer`                     | `number`            | Yes      |                                                                                       |
| `width`                     | `number`            | Yes      |                                                                                       |
| `netName`                   | `string (optional)` | No       |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  primitiveId: string (optional);
  primitiveIds: string[] (optional);
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_add_via`

**Profile:** `core` | **Risk Level:** `high`

> Place a via to connect different copper layers on the PCB board. outerDiameter/holeSize are passed through to the native API unconverted (same native unit as x/y) — their real-world scale was not independently verified against a known physical dimension, so confirm the resulting via size visually before trusting it.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `x`                         | `number`            | Yes      |                                                                                       |
| `y`                         | `number`            | Yes      |                                                                                       |
| `outerDiameter`             | `number`            | Yes      |                                                                                       |
| `holeSize`                  | `number`            | Yes      |                                                                                       |
| `netName`                   | `string (optional)` | No       |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  primitiveId: string(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_pcb_add_zone`

**Profile:** `full` | **Risk Level:** `high`

> Preview a strictly typed rectangular native copper-zone create plan without any bridge writes. Apply remains unavailable pending complete capability, approval, read-back and recovery gates. Existing zone write requests continue to fail closed.

### Input Parameters

| Parameter                   | Type                     | Required | Description                                                                                                                         |
| --------------------------- | ------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `mode`                      | `'preview'` \| `'apply'` | Yes      |                                                                                                                                     |
| `rectangle`                 | `object (optional)`      | No       | Native PCB rectangle. Required in preview mode.                                                                                     |
| `points`                    | `object[] (optional)`    | No       |                                                                                                                                     |
| `layer`                     | `number`                 | Yes      |                                                                                                                                     |
| `netName`                   | `string (optional)`      | No       |                                                                                                                                     |
| `clearance`                 | `number (optional)`      | No       |                                                                                                                                     |
| `fillMethod`                | `'solid' (optional)`     | No       |                                                                                                                                     |
| `preserveSilos`             | `boolean (optional)`     | No       |                                                                                                                                     |
| `pourName`                  | `string (optional)`      | No       |                                                                                                                                     |
| `pourPriority`              | `number (optional)`      | No       |                                                                                                                                     |
| `lineWidth`                 | `number (optional)`      | No       |                                                                                                                                     |
| `locked`                    | `boolean (optional)`     | No       |                                                                                                                                     |
| `confirmWrite`              | `'true' (optional)`      | No       |                                                                                                                                     |
| `expectedPcbUuid`           | `string (optional)`      | No       | Optional exact focused PCB UUID for guarded read-only live preview.                                                                 |
| `expectedProjectUuid`       | `string (optional)`      | No       | Optional owning project UUID; requires inspectLive=true and expectedPcbUuid.                                                        |
| `inspectLive`               | `boolean (optional)`     | No       | Preview only: also read live PCB focus, net, layer and board-containment evidence via the read-only bridge; never authorizes apply. |
| `expectedSchematicPageUuid` | `string (optional)`      | No       | Expected focused schematic page UUID; reject a different focused page before a write.                                               |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  not_available: boolean(optional);
  mode: 'preview' | 'apply'(optional);
  applied: boolean(optional);
  preview: object(optional);
  targetDocument: object(optional);
  liveReadiness: object(optional);
  error: string(optional);
  remediation: string(optional);
}
```

---

## `easyeda_pcb_autoroute`

**Profile:** `pro` | **Risk Level:** `high`

> Drive EasyEDA Pro's native autorouter (PCB_Document.autoRouting, @beta) after a pre-flight check on the verified focused project and PCB (boardData merged over bridge evidence; errors block, unknown checks block unless gateMode is 'warn'), then attach DRC and a constraint report (confirmWrite required).

### Input Parameters

| Parameter                   | Type                                                            | Required | Description                                                                           |
| --------------------------- | --------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string`                                                        | Yes      |                                                                                       |
| `routingNets`               | `'selected'` \| `'selectedComponents'` \| `string[] (optional)` | No       |                                                                                       |
| `cornerStyle`               | `'45'` \| `'90' (optional)`                                     | No       |                                                                                       |
| `existingPrimitiveMode`     | `'keep'` \| `'remove' (optional)`                               | No       |                                                                                       |
| `optimization`              | `'completion'` \| `'faster' (optional)`                         | No       |                                                                                       |
| `layers`                    | `number[] (optional)`                                           | No       |                                                                                       |
| `ignoreNets`                | `string[] (optional)`                                           | No       |                                                                                       |
| `boardData`                 | `object (optional)`                                             | No       |                                                                                       |
| `gateMode`                  | `'warn'` \| `'block' (optional)`                                | No       |                                                                                       |
| `confirmWrite`              | `boolean (optional)`                                            | No       |                                                                                       |
| `expectedPcbUuid`           | `string (optional)`                                             | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`                                             | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  overall_verdict: 'success' | 'partial' | 'blocked' | 'failed';
  blocked_by_preflight: boolean;
  persistence_verified: 'false';
  persistence_status: 'not_attempted' | 'unverified';
  persistence_guidance: string;
  preflight: object(optional);
  autoroute_result: object(optional);
  post_route_drc: object(optional);
  post_route_constraint_report: object(optional);
  summary: string;
  not_available: boolean(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

**Output field semantics:**

- `persistence_verified`: No saved or reopened PCB revision is verified by this tool.
- `persistence_status`: Whether routing was prevented before invocation or a native invocation was attempted without durable verification.
- `persistence_guidance`: Safe next steps; never treats a native save acknowledgement as durable verification.

---

## `easyeda_pcb_components`

**Profile:** `core` | **Risk Level:** `low`

> List native PCB components, designators, footprints and positions. Requires exact active project UUID and a focused PCB document; mismatched or missing focus returns not_available, not a successful empty list.

### Input Parameters

| Parameter   | Type     | Required | Description                         |
| ----------- | -------- | -------- | ----------------------------------- |
| `projectId` | `string` | Yes      | Exact focused EasyEDA project UUID. |
| `limit`     | `number` | Yes      |                                     |
| `offset`    | `number` | Yes      |                                     |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  components: object[];
  total: number;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_pcb_constraint_check`

**Profile:** `core` | **Risk Level:** `low`

> Run PCB constraint validation against the board design. Checks board outline, layer stackup, net classes, clearance rules, keepout areas, placement zones, mounting holes, fiducials, and manufacturing constraints.

### Input Parameters

| Parameter   | Type                | Required | Description |
| ----------- | ------------------- | -------- | ----------- |
| `projectId` | `string`            | Yes      |             |
| `boardData` | `object (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  valid: boolean;
  errors: object[];
  warnings: object[];
  summary: object;
  unknown_checks: object[];
  not_available: boolean (optional);
}
```

---

## `easyeda_pcb_constraint_report`

**Profile:** `core` | **Risk Level:** `low`

> Generate a human-readable report explaining which PCB constraints were applied and which require manual review.

### Input Parameters

| Parameter   | Type                | Required | Description |
| ----------- | ------------------- | -------- | ----------- |
| `projectId` | `string`            | Yes      |             |
| `boardData` | `object (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  verdict: string;
  checked: object[];
  manualReviewRequired: object[];
  not_available: boolean (optional);
}
```

---

## `easyeda_pcb_delete_component`

**Profile:** `full` | **Risk Level:** `high`

> Delete components, tracks, vias, or other PCB primitives by ID. Checks each id against every deletable PCB class instead of assuming component, since PCB_PrimitiveComponent.delete() reports success for ids it does not own without deleting them.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `primitiveIds`              | `string[]`          | Yes      |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  deletedCount: number (optional);
  deleted: string[] (optional);
  notFound: string[] (optional);
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_export_route_context`

**Profile:** `pro` | **Risk Level:** `low`

> Export the board as a Specctra DSN file (PCB_ManufactureData.getDsnFile) — an open, vendor-neutral format supported by external autorouters such as FreeRouting. Re-import the routed result through EasyEDA Pro's own SES/DSN import, not through this server.

### Input Parameters

| Parameter   | Type                | Required | Description                                                             |
| ----------- | ------------------- | -------- | ----------------------------------------------------------------------- |
| `projectId` | `string`            | Yes      |                                                                         |
| `filePath`  | `string (optional)` | No       | Local only: new path in ARTIFACT_DIR. Omit in Cloud for inline content. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  delivery: 'file' | 'inline'(optional);
  file_name: string(optional);
  content_base64: string(optional);
  sha256: string(optional);
  project_id: string;
  artifact_path: string(optional);
  byte_length: number(optional);
  exported: boolean;
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_pcb_fills`

**Profile:** `core` | **Risk Level:** `low`

> List native PCB Fill primitives separately from copper pours/zones, including net/layer, fill mode, line width, lock state, and a bounded normalized polygon representation. Netless fills are returned explicitly with netless=true. Read-only; no Fill mutation is exposed.

### Input Parameters

| Parameter   | Type     | Required | Description                         |
| ----------- | -------- | -------- | ----------------------------------- |
| `projectId` | `string` | Yes      | Exact focused EasyEDA project UUID. |
| `limit`     | `number` | Yes      |                                     |
| `offset`    | `number` | Yes      |                                     |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  fills: object[];
  total: number;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_pcb_floorplan`

**Profile:** `full` | **Risk Level:** `high`

> Translate CircuitIR physical constraints (keepouts, top/bottom side, connector-edge, thermal spacing) into a component group placement plan, then optionally apply it. CircuitIR devices carry no physical dimensions, so widths/heights must be supplied per device (confirmWrite required).

### Input Parameters

| Parameter                          | Type                                                      | Required | Description                                                                           |
| ---------------------------------- | --------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| `circuitIR`                        | `any`                                                     | Yes      |                                                                                       |
| `devices`                          | `object[]`                                                | Yes      |                                                                                       |
| `projectId`                        | `string (optional)`                                       | No       |                                                                                       |
| `mode`                             | `'preview'` \| `'apply'`                                  | Yes      |                                                                                       |
| `board`                            | `object`                                                  | Yes      |                                                                                       |
| `anchor`                           | `object`                                                  | Yes      |                                                                                       |
| `columns`                          | `number (optional)`                                       | No       |                                                                                       |
| `spacingMm`                        | `number (optional)`                                       | No       |                                                                                       |
| `minSpacingMm`                     | `number (optional)`                                       | No       |                                                                                       |
| `topLayer`                         | `number (optional)`                                       | No       |                                                                                       |
| `bottomLayer`                      | `number (optional)`                                       | No       |                                                                                       |
| `connectorEdge`                    | `'top'` \| `'bottom'` \| `'left'` \| `'right' (optional)` | No       |                                                                                       |
| `connectorEdgeMarginMm`            | `number (optional)`                                       | No       |                                                                                       |
| `thermalSpacingBoostMm`            | `number (optional)`                                       | No       |                                                                                       |
| `thermalDissipationThresholdWatts` | `number (optional)`                                       | No       |                                                                                       |
| `confirmWrite`                     | `boolean (optional)`                                      | No       |                                                                                       |
| `expectedPcbUuid`                  | `string (optional)`                                       | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid`        | `string (optional)`                                       | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: string;
  applied: boolean;
  blocked: boolean;
  placements: object[];
  operations: object[];
  apply_results: object[] (optional);
  issues: object[];
  floorplan_notes: string[];
  summary: string;
  not_available: boolean (optional);
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_import_dxf_outline`

**Profile:** `pro` | **Risk Level:** `high`

> Draw the closed contours of an ASCII DXF inside ARTIFACT_DIR as the board outline and its cutouts on the focused PCB when it has none, then verify the measured size. Requires confirmWrite and expectedPcbUuid; refuses open or unsupported geometry and rolls back on mismatch.

### Input Parameters

| Parameter                   | Type                                      | Required | Description                                                                           |
| --------------------------- | ----------------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string`                                  | Yes      | EasyEDA project UUID of the focused PCB (not its display name).                       |
| `expectedPcbUuid`           | `string`                                  | Yes      | Focused PCB document UUID; the write is refused on any other focused document.        |
| `dxfPath`                   | `string`                                  | Yes      | ASCII DXF file inside ARTIFACT_DIR, as a path relative to it.                         |
| `layers`                    | `string[] (optional)`                     | No       | DXF layer names to read as board outline. Defaults to every layer.                    |
| `unit`                      | `'auto'` \| `'mm'` \| `'inch'` \| `'mil'` | Yes      | Drawing unit. auto uses the DXF header and falls back to mm.                          |
| `joinToleranceMm`           | `number`                                  | Yes      | Largest gap between two segment ends that still counts as joined, in mm.              |
| `expectedFileSha256`        | `string (optional)`                       | No       | file_sha256 from the preview; the import is refused if the file changed since.        |
| `placement`                 | `'dxf_origin'` \| `'lower_left'`          | Yes      | Which point lands on xMm and yMm: the DXF origin or the outline lower-left corner.    |
| `xMm`                       | `number`                                  | Yes      | Canvas X of that point, in mm.                                                        |
| `yMm`                       | `number`                                  | Yes      | Canvas Y of that point, in mm, Y up as the canvas shows.                              |
| `lineWidthMm`               | `number`                                  | Yes      |                                                                                       |
| `confirmWrite`              | `'true'`                                  | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedSchematicPageUuid` | `string (optional)`                       | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  status: string;
  projectId: string;
  pcbId: string;
  file_sha256: string (optional);
  primitiveIds: string[] (optional);
  contourCount: number (optional);
  expectedWidthMm: number (optional);
  expectedHeightMm: number (optional);
  measuredWidthMm: number (optional);
  measuredHeightMm: number (optional);
  rolledBack: boolean (optional);
  leftoverPrimitiveIds: string[] (optional);
  issues: object[] (optional);
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_import_from_schematic`

**Profile:** `core` | **Risk Level:** `medium`

> Import schematic changes into the focused PCB of the active project without the confirmation dialog (PCB_Document.importChanges with force). Prefer this over easyeda_schematic_sync_to_pcb: the user does not have to click Apply. Run DRC afterwards: new nets arrive unrouted.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string`            | Yes      |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      |                                                                                       |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  status: string;
  errorCode: string(optional);
  projectId: string(optional);
  pcbId: string(optional);
  schematicId: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_pcb_modify_component`

**Profile:** `core` | **Risk Level:** `medium`

> Preview or apply a PCB component transform for top/bottom side, native X/Y coordinates in mils, and rotation in degrees. Apply requires confirmation, captures a transaction snapshot, verifies fresh native read-back, and restores on mismatch. EasyEDA Pro has no independent component mirror field.

### Input Parameters

| Parameter                   | Type                             | Required | Description                                                                           |
| --------------------------- | -------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| `primitiveId`               | `string`                         | Yes      |                                                                                       |
| `mode`                      | `'preview'` \| `'apply'`         | Yes      |                                                                                       |
| `side`                      | `'top'` \| `'bottom' (optional)` | No       |                                                                                       |
| `xMil`                      | `number (optional)`              | No       | Absolute native PCB X coordinate in mils.                                             |
| `yMil`                      | `number (optional)`              | No       | Absolute native PCB Y coordinate in mils.                                             |
| `rotationDeg`               | `number (optional)`              | No       | Component rotation in degrees; normalized modulo 360.                                 |
| `confirmWrite`              | `'true' (optional)`              | No       |                                                                                       |
| `expectedPcbUuid`           | `string (optional)`              | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`              | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  primitive_id: string;
  mode: 'preview' | 'apply';
  applied: boolean;
  no_op: boolean;
  mirror_supported: 'false';
  before: object (optional);
  planned: object (optional);
  after: object (optional);
  restored: object (optional);
  changes: object[] (optional);
  transaction_id: string (optional);
  transaction_state: 'active' | 'validated' | 'committed' | 'rolled-back' | 'failed' (optional);
  rolled_back: boolean (optional);
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_place_batch`

**Profile:** `full` | **Risk Level:** `high`

> Compact placement results for up to 64 existing PCB components. Each apply executes the existing transactional component transform and checks native read-back. Stops at the first failure; previous successful placements are NOT rolled back as a group. Use smaller batches as needed.

### Input Parameters

| Parameter                   | Type                     | Required | Description                                                                           |
| --------------------------- | ------------------------ | -------- | ------------------------------------------------------------------------------------- |
| `mode`                      | `'preview'` \| `'apply'` | Yes      |                                                                                       |
| `placements`                | `object[]`               | Yes      |                                                                                       |
| `confirmWrite`              | `'true' (optional)`      | No       |                                                                                       |
| `expectedPcbUuid`           | `string (optional)`      | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`      | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  mode: 'preview' | 'apply';
  total: number;
  processed: number;
  moved: number;
  unchanged: number;
  remaining: number;
  partial_apply: boolean;
  atomic: 'false';
  results: object[];
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_place_component`

**Profile:** `full` | **Risk Level:** `high`

> Direct PCB component creation is unavailable because the verified EasyEDA runtime does not complete PCB_PrimitiveComponent.create(). This tool fails closed. Place the part in the schematic, sync to PCB, confirm the native dialog, then reposition it with easyeda_pcb_modify_component.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `footprint`                 | `string`            | Yes      |                                                                                       |
| `x`                         | `number`            | Yes      |                                                                                       |
| `y`                         | `number`            | Yes      |                                                                                       |
| `rotation`                  | `number`            | Yes      |                                                                                       |
| `layer`                     | `number`            | Yes      |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  not_available: boolean(optional);
  error: string(optional);
  remediation: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_pcb_place_component_group`

**Profile:** `full` | **Risk Level:** `high`

> Create a high-level, constraint-checked placement plan for a group of components and optionally apply it after explicit confirmation.

### Input Parameters

| Parameter                   | Type                     | Required | Description                                                                           |
| --------------------------- | ------------------------ | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string (optional)`      | No       |                                                                                       |
| `mode`                      | `'preview'` \| `'apply'` | Yes      |                                                                                       |
| `board`                     | `object`                 | Yes      |                                                                                       |
| `anchor`                    | `object`                 | Yes      |                                                                                       |
| `columns`                   | `number (optional)`      | No       |                                                                                       |
| `spacingMm`                 | `number (optional)`      | No       |                                                                                       |
| `layer`                     | `'1'` \| `'2'`           | Yes      |                                                                                       |
| `minSpacingMm`              | `number (optional)`      | No       |                                                                                       |
| `components`                | `object[]`               | Yes      |                                                                                       |
| `keepouts`                  | `object[] (optional)`    | No       |                                                                                       |
| `confirmWrite`              | `boolean (optional)`     | No       |                                                                                       |
| `expectedPcbUuid`           | `string (optional)`      | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`      | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: string;
  applied: boolean;
  blocked: boolean;
  placements: object[];
  operations: object[];
  apply_results: object[] (optional);
  issues: object[];
  summary: string;
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_placement_context`

**Profile:** `pro` | **Risk Level:** `low`

> Read what a component placer needs from the focused PCB in one call: components with body box and pads (position, net), nets, board outline position and optional native ratlines. Native mil, Y up, counter-clockwise rotation, as the move tools write. Read-only; requires expectedPcbUuid; no partial context.

### Input Parameters

| Parameter         | Type      | Required | Description                                                                     |
| ----------------- | --------- | -------- | ------------------------------------------------------------------------------- |
| `projectId`       | `string`  | Yes      | EasyEDA project UUID of the focused PCB.                                        |
| `expectedPcbUuid` | `string`  | Yes      | Focused PCB document UUID; every read is refused on any other focused document. |
| `includeRatlines` | `boolean` | Yes      | Also read the native ratlines (unrouted connections) with their lengths.        |
| `maxComponents`   | `number`  | Yes      | Refuse boards with more components instead of returning a partial context.      |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  pcb_uuid: string;
  success: boolean;
  status: 'ok' | 'target_unverified' | 'too_many_components' | 'read_failed' | 'changed_during_read';
  failed_step: 'target' | 'components' | 'bounds' | 'pads' | 'outline' (optional);
  error: string (optional);
  unit: 'mil' (optional);
  axes: object (optional);
  outline: object (optional);
  components: object[] (optional);
  nets: object[] (optional);
  ratlines: object (optional);
  summary: object (optional);
}
```

---

## `easyeda_pcb_plan_placement`

**Profile:** `pro` | **Risk Level:** `low`

> Plan positions and quarter-turn rotations for the focused PCB components: a seeded, repeatable search over its placement context honouring edge, near, apart and center constraints plus optional derived layout rules. Needs a verified rectangular outline. Read-only; apply the batches with easyeda_pcb_place_batch.

### Input Parameters

| Parameter         | Type                                           | Required | Description                                                                       |
| ----------------- | ---------------------------------------------- | -------- | --------------------------------------------------------------------------------- |
| `projectId`       | `string`                                       | Yes      | EasyEDA project UUID of the focused PCB.                                          |
| `expectedPcbUuid` | `string`                                       | Yes      | Focused PCB document UUID; every read is refused on any other focused document.   |
| `constraints`     | `object` \| `object` \| `object` \| `object[]` | Yes      | What the layout must respect, by designator: edge, near, apart or center.         |
| `keep`            | `string[]`                                     | Yes      | Designators to leave exactly where they are.                                      |
| `deriveRules`     | `boolean`                                      | Yes      | Add layout habits read from designator prefixes and net names; each is reported.  |
| `start`           | `'auto'` \| `'scratch'` \| `'current'`         | Yes      | scratch ignores current positions; current adjusts them; auto picks by the board. |
| `effort`          | `'quick'` \| `'standard'` \| `'thorough'`      | Yes      | How many seeds run and for how long: 2, 4 or 8 seeds.                             |
| `seed`            | `number`                                       | Yes      | First seed of the search; the same seed repeats the same plan.                    |
| `rotate`          | `boolean`                                      | Yes      | Allow quarter-turn rotations.                                                     |
| `gridMm`          | `number`                                       | Yes      | Grid the origins snap to.                                                         |
| `clearanceMm`     | `number`                                       | Yes      | Gap kept between bodies.                                                          |
| `edgeMarginMm`    | `number`                                       | Yes      | Gap kept to the board edge.                                                       |
| `maxComponents`   | `number`                                       | Yes      | Refuse boards with more components instead of planning a part of them.            |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  pcb_uuid: string;
  success: boolean;
  status: 'ok' | 'target_unverified' | 'too_many_components' | 'read_failed' | 'changed_during_read' | 'unsupported_outline' | 'no_movable_components' | 'invalid_constraint' | 'no_feasible_plan' | 'budget_exceeded';
  failed_step: 'target' | 'components' | 'bounds' | 'pads' | 'outline' | 'constraints' | 'search' | 'recheck' (optional);
  error: string (optional);
  unit: 'mil' (optional);
  axes: object (optional);
  board: object (optional);
  settings: object (optional);
  placements: object[] (optional);
  kept: object[] (optional);
  constraints: object[] (optional);
  conflicts: object (optional);
  metrics: object (optional);
  batches: object[][] (optional);
}
```

---

## `easyeda_pcb_pours`

**Profile:** `core` | **Risk Level:** `low`

> Read native copper Pour boundaries and associated Poured fills: IDs, net, layer, count and bounded unique fill record IDs when available. Distinguishes missing, unsupported and mismatched beta API results from verified associations. Requires exact focused project and PCB. Read-only; no rebuild, create, or edit.

### Input Parameters

| Parameter   | Type     | Required | Description                         |
| ----------- | -------- | -------- | ----------------------------------- |
| `projectId` | `string` | Yes      | Exact focused EasyEDA project UUID. |
| `limit`     | `number` | Yes      |                                     |
| `offset`    | `number` | Yes      |                                     |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  pours: object[];
  total: number;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_pcb_preview_dxf_outline`

**Profile:** `pro` | **Risk Level:** `low`

> Read an ASCII DXF inside ARTIFACT_DIR and report what it would become as a board outline: unit, layers, size, the outline and its cutouts, and anything that blocks the import. Reads the file only; EasyEDA is not contacted and no design is changed.

### Input Parameters

| Parameter         | Type                                      | Required | Description                                                              |
| ----------------- | ----------------------------------------- | -------- | ------------------------------------------------------------------------ |
| `dxfPath`         | `string`                                  | Yes      | ASCII DXF file inside ARTIFACT_DIR, as a path relative to it.            |
| `layers`          | `string[] (optional)`                     | No       | DXF layer names to read as board outline. Defaults to every layer.       |
| `unit`            | `'auto'` \| `'mm'` \| `'inch'` \| `'mil'` | Yes      | Drawing unit. auto uses the DXF header and falls back to mm.             |
| `joinToleranceMm` | `number`                                  | Yes      | Largest gap between two segment ends that still counts as joined, in mm. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  status: 'ready' | 'blocked' | 'file_unavailable' | 'hosted_unsupported';
  file_name: string (optional);
  file_sha256: string (optional);
  unit: string (optional);
  unit_source: 'requested' | 'header' | 'assumed' (optional);
  layers: object[] (optional);
  width_mm: number (optional);
  height_mm: number (optional);
  contours: object[] (optional);
  skipped_entities: object[] (optional);
  issues: object[];
  design_changed: 'false';
}
```

---

## `easyeda_pcb_production_review`

**Profile:** `core` | **Risk Level:** `medium`

> Review PCB DFM/DFA/DFT findings with optional caller-declared manufacturer process limits. Missing native measurements remain UNKNOWN; no fabrication approval or ordering action.

### Input Parameters

| Parameter             | Type                             | Required | Description |
| --------------------- | -------------------------------- | -------- | ----------- |
| `projectId`           | `string`                         | Yes      |             |
| `boardData`           | `object (optional)`              | No       |             |
| `gateMode`            | `'warn'` \| `'block'` \| `'off'` | Yes      |             |
| `manufacturerProfile` | `object (optional)`              | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  native_focus_status: 'verified' | 'unavailable' | 'wrong_project' | 'changed' | 'caller_supplied_unverified' (optional);
  passed: boolean;
  blocked: boolean;
  gate_mode: string;
  severity_counts: object;
  errors: object[];
  warnings: object[];
  summary: object;
  unknown_checks: object[];
  not_available: boolean (optional);
  manufacturing_profile_review: object (optional);
  manufacturing_approval: 'false' (optional);
  error: string (optional);
}
```

---

## `easyeda_pcb_rebuild_copper`

**Profile:** `full` | **Risk Level:** `high`

> Rebuild existing copper with beta native API and Poured read-back. Requires confirmWrite; not transactional. Undefined after PCB edits? See per-pour recovery hint; save and reopen the PCB tab, verify IDs/geometry, never bypass reconciliation lock. PlaneZone unsupported.

### Input Parameters

| Parameter                   | Type                                  | Required | Description                                                                           |
| --------------------------- | ------------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| `pourIds`                   | `string[] (optional)`                 | No       | Optional existing PCB_PrimitivePour primitive ids to rebuild.                         |
| `net`                       | `string (optional)`                   | No       | Optional exact net-name filter. Combined with pourIds/layer when provided.            |
| `layer`                     | `'1'` \| `'2'` \| `number (optional)` | No       | Optional copper-layer filter: TOP=1, BOTTOM=2, INNER_1..INNER_30=15..44.              |
| `confirmWrite`              | `'true'`                              | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)`                   | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`                   | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  matchedCount: number;
  attemptedCount: number;
  rebuiltCount: number;
  noCopperCount: number;
  transactionCovered: 'false';
  planeZonesSupported: 'false';
  results: object[];
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_regions`

**Profile:** `core` | **Risk Level:** `low`

> List native PCB Region primitives separately from copper pours/zones, including layer, region rule types/name, line width, lock state, and a bounded normalized polygon representation. Read-only; no Region mutation is exposed.

### Input Parameters

| Parameter   | Type     | Required | Description                         |
| ----------- | -------- | -------- | ----------------------------------- |
| `projectId` | `string` | Yes      | Exact focused EasyEDA project UUID. |
| `limit`     | `number` | Yes      |                                     |
| `offset`    | `number` | Yes      |                                     |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  regions: object[];
  total: number;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_pcb_route_geometry_review`

**Profile:** `core` | **Risk Level:** `low`

> Read native PCB tracks/vias in 200-row pages, bounded at 1200 tracks and 600 vias, plus opt-in source-declared component-origin/pad-pair and exact native endpoint-chain observations. Incomplete/non-atomic evidence remains UNKNOWN; no DRC or fabrication approval.

### Input Parameters

| Parameter                  | Type                          | Required | Description                                                                                                                                                                                |
| -------------------------- | ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `projectId`                | `string`                      | Yes      |                                                                                                                                                                                            |
| `intent`                   | `'general'` \| `'high-speed'` | Yes      |                                                                                                                                                                                            |
| `minWidthMm`               | `number (optional)`           | No       | Optional caller-supplied minimum route width in millimeters; not native DRC or fabricator evidence.                                                                                        |
| `minClearanceMm`           | `number (optional)`           | No       | Optional caller-supplied minimum same-layer, different-net line-edge clearance in millimeters; not an active native DRC or fabricator limit.                                               |
| `differentialPair`         | `object (optional)`           | No       |                                                                                                                                                                                            |
| `sensitiveLineSpacing`     | `object[] (optional)`         | No       | Optional source-declared sensitive/other net line-edge spacing; no electrical isolation or EMI proof.                                                                                      |
| `placementRelations`       | `object[] (optional)`         | No       |                                                                                                                                                                                            |
| `placementPriorityContext` | `object (optional)`           | No       | Opt in to review action ordering; optional caller-supplied power-tree issue excerpts, not verified electrical severity.                                                                    |
| `includeNativePadContacts` | `boolean (optional)`          | Yes      | Opt in to narrowly scoped beta native pad.getConnectedPrimitives(false) read-only association evidence for declared pad pairs. Associations never certify electrical continuity.           |
| `nativePadContactMode`     | `'centre-only' (optional)`    | No       | Opt in to native centre-only pad associations; not all contacts or physical continuity.                                                                                                    |
| `nativePourAnnulus`        | `object (optional)`           | No       | Opt-in source-linked single filled copper contour and selected circular plated pad annulus candidates; explicit caller-sourced coordinate and drill units. No electrical continuity proof. |
| `nativeViaPourAnnulus`     | `object (optional)`           | No       | Opt-in single exact via and individual source-linked filled contour with caller-sourced calibration/dimensions; geometric overlap candidate only, no electrical contact.                   |
| `nativeViaAdjacency`       | `object[] (optional)`         | No       | Opt-in beta native reciprocal via/line observations for at most four exact via IDs and nets; no electrical continuity or span proof.                                                       |
| `traceCurrent`             | `object (optional)`           | No       | Optional source-bound native net-width check against a caller-declared empirical current reference; never a thermal design pass.                                                           |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  overall_status: 'WARNING' | 'UNKNOWN';
  coordinate_unit: 'mil';
  width_unit: 'mm';
  method: 'NATIVE_TRACK_SEGMENT_GEOMETRY';
  reference: string;
  review_intent: 'general' | 'high-speed';
  input_evidence: object;
  coverage: object;
  findings: object[];
  limitations: string[];
  runtime: object;
  errors: string[];
  differential_pair: object (optional);
  sensitive_line_spacing_review: object[] (optional);
  placement_review: object (optional);
  trace_current_review: object (optional);
  via_adjacency_review: object[] (optional);
  native_pour_annulus_review: object (optional);
  native_via_pour_annulus_review: object (optional);
  engineering_sign_off: 'false';
}
```

---

## `easyeda_pcb_route_path_plan`

**Profile:** `full` | **Risk Level:** `high`

> Create a high-level, constraint-checked route path plan for one net and optionally apply it after explicit confirmation.

### Input Parameters

| Parameter                   | Type                     | Required | Description                                                                           |
| --------------------------- | ------------------------ | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string (optional)`      | No       |                                                                                       |
| `mode`                      | `'preview'` \| `'apply'` | Yes      |                                                                                       |
| `board`                     | `object (optional)`      | No       |                                                                                       |
| `netName`                   | `string`                 | Yes      |                                                                                       |
| `layer`                     | `number`                 | Yes      |                                                                                       |
| `widthMm`                   | `number`                 | Yes      |                                                                                       |
| `waypoints`                 | `object[]`               | Yes      |                                                                                       |
| `keepouts`                  | `object[] (optional)`    | No       |                                                                                       |
| `maxLengthMm`               | `number (optional)`      | No       |                                                                                       |
| `minWidthMm`                | `number (optional)`      | No       |                                                                                       |
| `confirmWrite`              | `boolean (optional)`     | No       |                                                                                       |
| `expectedPcbUuid`           | `string (optional)`      | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`      | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: string;
  applied: boolean;
  blocked: boolean;
  net_name: string;
  layer: number;
  width_mm: number;
  path_length_mm: number;
  operations: object[];
  apply_results: object[] (optional);
  issues: object[];
  summary: string;
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_set_board_outline`

**Profile:** `core` | **Risk Level:** `high`

> Draw a rectangular board outline (one board-outline polyline) on the focused PCB when it has none, then verify the measured size on the same PCB and project. Requires confirmWrite and expectedPcbUuid; refuses unknown geometry and verifies rollback before claiming removal.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string`            | Yes      | EasyEDA project UUID of the focused PCB (not its display name).                       |
| `expectedPcbUuid`           | `string`            | Yes      | Focused PCB document UUID; the write is refused on any other focused document.        |
| `widthMm`                   | `number`            | Yes      |                                                                                       |
| `heightMm`                  | `number`            | Yes      |                                                                                       |
| `xMm`                       | `number`            | Yes      | X of the first corner, in mm, in EasyEDA native PCB axes.                             |
| `yMm`                       | `number`            | Yes      | Y of the first corner, in mm, in EasyEDA native PCB axes.                             |
| `lineWidthMm`               | `number`            | Yes      |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  status: string;
  projectId: string;
  pcbId: string;
  primitiveIds: string[] (optional);
  measuredWidthMm: number (optional);
  measuredHeightMm: number (optional);
  rolledBack: boolean (optional);
  leftoverPrimitiveIds: string[] (optional);
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_pcb_tracks`

**Profile:** `core` | **Risk Level:** `low`

> List native copper track segments and net/layer geometry. Requires exact active project UUID and focused PCB; mismatched or missing focus returns not_available, not a successful empty list.

### Input Parameters

| Parameter   | Type     | Required | Description                         |
| ----------- | -------- | -------- | ----------------------------------- |
| `projectId` | `string` | Yes      | Exact focused EasyEDA project UUID. |
| `limit`     | `number` | Yes      |                                     |
| `offset`    | `number` | Yes      |                                     |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  tracks: object[];
  total: number;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_pcb_vias`

**Profile:** `core` | **Risk Level:** `low`

> List native PCB vias, nets and dimensions. Requires exact active project UUID and focused PCB; mismatched or missing focus returns not_available, not a successful empty list. Units follow native PCB coordinate scale.

### Input Parameters

| Parameter   | Type     | Required | Description                         |
| ----------- | -------- | -------- | ----------------------------------- |
| `projectId` | `string` | Yes      | Exact focused EasyEDA project UUID. |
| `limit`     | `number` | Yes      |                                     |
| `offset`    | `number` | Yes      |                                     |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  vias: object[];
  total: number;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_pcb_zone_preflight`

**Profile:** `full` | **Risk Level:** `low`

> Verify the live EasyEDA Pro version, focused PCB, exact net membership, supported copper layer and native zone capabilities. This is a read-only diagnostic of supported rectangular or simple closed-polyline outlines, never proof of copper continuity or permission for zone writes.

### Input Parameters

| Parameter   | Type                | Required | Description                                                                                                                                                                                                                                                                                                                                                                         |
| ----------- | ------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `netName`   | `string`            | Yes      |                                                                                                                                                                                                                                                                                                                                                                                     |
| `layer`     | `'1'` \| `'2'`      | Yes      |                                                                                                                                                                                                                                                                                                                                                                                     |
| `rectangle` | `object (optional)` | No       | Optional native R rectangle: x is the left X anchor, y is the top Y anchor, width is positive and extends to x + width, height is positive and extends DOWN to y - height (native negative-Y). Native coordinates, not millimetres; the rectangle must stay within the +/-1,000,000 native coordinate limits. An intersection is a read-only diagnostic, never permission to write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  runtimeVersion: string | null;
  runtimeVerified: boolean;
  activePcb: boolean;
  nativeCapabilities: boolean;
  netVerified: boolean;
  layerVerified: boolean;
  boardGeometry: object | null (optional);
  readyToApply: 'false';
  blockers: string[];
  not_available: boolean (optional);
  error: string (optional);
}
```

**Output field semantics:**

- `boardGeometry`: Null when no rectangle is supplied or there is no active PCB; otherwise status is intersection-confirmed/outside-board for a single native rectangle; observed for one explicitly closed, simple native L polyline with a verified inside/partial/outside intersection field. unsupported-outline means ambiguous geometry; unavailable means native identity/inspection was not verified. intersectionVerified denotes contact, whereas containmentVerified requires a strictly interior candidate without boundary contact or overhang. Neither is proof of copper fill, keepout clearance, plane continuity, DRC, or apply approval. outline is the native rectangle only; null for polygons to avoid suggesting that their bounding box is a board outline. readyToApply always stays false.

---

## `easyeda_post_write_qa`

**Profile:** `core` | **Risk Level:** `medium`

> Run and classify post-write schematic QA after generated edits. Combines native DRC/ERC results with policy-aware classification so duplicate net names, free networks, and unconnected pins are reported as pass/fail/inconclusive instead of raw warning counts.

### Input Parameters

| Parameter           | Type                                  | Required | Description                                                                                       |
| ------------------- | ------------------------------------- | -------- | ------------------------------------------------------------------------------------------------- |
| `projectId`         | `string`                              | Yes      |                                                                                                   |
| `policy`            | `'circuit'` \| `'diagnostic-fixture'` | Yes      |                                                                                                   |
| `useNativeChecks`   | `boolean`                             | Yes      |                                                                                                   |
| `manualDrcMessages` | `string[] (optional)`                 | No       | Optional user-copied EasyEDA DRC log lines for classification when native details are unavailable |
| `manualErcMessages` | `string[] (optional)`                 | No       | Optional user-copied EasyEDA ERC log lines for classification when native details are unavailable |
| `drc`               | `object (optional)`                   | No       | Optional explicit DRC result override for tests or log ingestion                                  |
| `erc`               | `object (optional)`                   | No       | Optional explicit ERC result override for tests or log ingestion                                  |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  status: 'pass' | 'fail' | 'inconclusive';
  passed: boolean;
  policy: 'circuit' | 'diagnostic-fixture';
  issue_count: number;
  fatal_count: number;
  warning_count: number;
  inconclusive_count: number;
  categories: Record<string, number>;
  issues: object[];
  summary: string;
  detail_source: 'native' | 'manual' | 'override' | 'mixed' (optional);
}
```

---

## `easyeda_power_tree_analyze`

**Profile:** `core` | **Risk Level:** `medium`

> Analyze supply sources, regulators, loads, protection, bulk capacitance, current budget, dropout, and regulator thermal risk. Returns machine-readable issues and a human-readable summary.

### Input Parameters

| Parameter     | Type                  | Required | Description |
| ------------- | --------------------- | -------- | ----------- |
| `projectId`   | `string (optional)`   | No       |             |
| `rails`       | `object[]`            | Yes      |             |
| `sources`     | `object[] (optional)` | No       |             |
| `regulators`  | `object[] (optional)` | No       |             |
| `loads`       | `object[] (optional)` | No       |             |
| `protections` | `object[] (optional)` | No       |             |
| `capacitors`  | `object[] (optional)` | No       |             |
| `limits`      | `object (optional)`   | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  passed: boolean;
  rails: object[];
  regulators: object[];
  issues: object[];
  summary: object;
}
```

---

## `easyeda_production_qa_artifacts`

**Profile:** `pro` | **Risk Level:** `low`

> Generate testpoint, assembly and bring-up QA handoff artifacts; explicit human review is required and generated files never certify fabrication approval.

### Input Parameters

| Parameter                | Type                  | Required | Description |
| ------------------------ | --------------------- | -------- | ----------- |
| `projectId`              | `string (optional)`   | No       |             |
| `projectName`            | `string (optional)`   | No       |             |
| `revision`               | `string (optional)`   | No       |             |
| `criticalNets`           | `object[] (optional)` | No       |             |
| `components`             | `object[] (optional)` | No       |             |
| `requiresProgramming`    | `boolean (optional)`  | No       |             |
| `programmingInterfaces`  | `string[] (optional)` | No       |             |
| `hasProgrammingAccess`   | `boolean (optional)`  | No       |             |
| `hasBattery`             | `boolean (optional)`  | No       |             |
| `requiresFunctionalTest` | `boolean (optional)`  | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  project_name: string (optional);
  revision: string (optional);
  passed: boolean;
  manual_review_required: 'true';
  fabrication_approval: 'false';
  issues: object[];
  checklist: object[];
  artifacts: object[];
  summary: object;
}
```

---

## `easyeda_project_begin_transaction`

**Profile:** `core` | **Risk Level:** `medium`

> Reserve one document write lock for snapshot-backed schematic writes. Only tools with transactionId participate; standalone schematic writes are not auto-captured. Requires project-write authorization but does not change EasyEDA.

### Input Parameters

| Parameter       | Type                | Required | Description |
| --------------- | ------------------- | -------- | ----------- |
| `projectId`     | `string`            | Yes      |             |
| `label`         | `string (optional)` | No       |             |
| `maxOperations` | `number`            | Yes      |             |
| `ttlSeconds`    | `number`            | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  transaction: object (optional);
  restored_operation_ids: string[] (optional);
  failed_operation_ids: string[] (optional);
  error_code: string (optional);
  error: string (optional);
  details: Record<string, any> (optional);
}
```

---

## `easyeda_project_close`

**Profile:** `core` | **Risk Level:** `high`

> Default refuses when dirty status is unknown. Explicit confirmed save-and-close requires a trusted native save; schematic pages with unverified durable persistence fail closed instead of risking data loss. Explicit discard is destructive.

### Input Parameters

| Parameter      | Type                                           | Required | Description |
| -------------- | ---------------------------------------------- | -------- | ----------- |
| `projectId`    | `string`                                       | Yes      |             |
| `mode`         | `'refuse_if_dirty'` \| `'save'` \| `'discard'` | Yes      |             |
| `confirmWrite` | `'true'`                                       | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  status: string;
  errorCode: string (optional);
  projectId: string (optional);
  openTabIds: string[] (optional);
  closedTabs: string[] (optional);
}
```

---

## `easyeda_project_commit_transaction`

**Profile:** `core` | **Risk Level:** `medium`

> Finalize a transaction after its writes and validation gates succeed. Commit removes rollback eligibility and releases the document transaction lock.

### Input Parameters

| Parameter       | Type     | Required | Description |
| --------------- | -------- | -------- | ----------- |
| `transactionId` | `string` | Yes      |             |
| `confirmWrite`  | `'true'` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  transaction: object (optional);
  restored_operation_ids: string[] (optional);
  failed_operation_ids: string[] (optional);
  error_code: string (optional);
  error: string (optional);
  details: Record<string, any> (optional);
}
```

---

## `easyeda_project_create`

**Profile:** `core` | **Risk Level:** `medium`

> Create a project and, by default, open it once EasyEDA has built its default board (schematic + PCB). Opening is refused while other documents may hold unsaved edits.

### Input Parameters

| Parameter      | Type                | Required | Description |
| -------------- | ------------------- | -------- | ----------- |
| `friendlyName` | `string`            | Yes      |             |
| `projectName`  | `string (optional)` | No       |             |
| `description`  | `string (optional)` | No       |             |
| `open`         | `boolean`           | Yes      |             |
| `confirmWrite` | `'true'`            | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  status: string;
  errorCode: string (optional);
  projectId: string (optional);
  documents: object[] (optional);
}
```

---

## `easyeda_project_get_transaction_status`

**Profile:** `core` | **Risk Level:** `low`

> Read transaction state, validation results, operation hashes, and rollback status without exposing captured primitive snapshots.

### Input Parameters

| Parameter       | Type     | Required | Description |
| --------------- | -------- | -------- | ----------- |
| `transactionId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  transaction: object (optional);
  restored_operation_ids: string[] (optional);
  failed_operation_ids: string[] (optional);
  error_code: string (optional);
  error: string (optional);
  details: Record<string, any> (optional);
}
```

---

## `easyeda_project_list`

**Profile:** `core` | **Risk Level:** `low`

> Read team-scoped EasyEDA projects, the active project and its schematic and PCB document UUIDs for easyeda_document_activate. Only the active project can be verified open. No native project or document changes.

### Input Parameters

No parameters required.

### Output Format

Returns a JSON object matching the schema:

```ts
{
  status: string;
  errorCode: string (optional);
  complete: boolean;
  projects: object[];
  activeProjectId: string | null (optional);
  activeProjectDocuments: object[] (optional);
}
```

---

## `easyeda_project_open`

**Profile:** `core` | **Risk Level:** `medium`

> Open an EasyEDA project by UUID only when no other document is open. Requires explicit write confirmation and read-back of active project. Never silently switches away from an open document.

### Input Parameters

| Parameter      | Type     | Required | Description |
| -------------- | -------- | -------- | ----------- |
| `projectId`    | `string` | Yes      |             |
| `confirmWrite` | `'true'` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  status: string;
  errorCode: string (optional);
  projectId: string (optional);
  documents: object[] (optional);
}
```

---

## `easyeda_project_rollback_transaction`

**Profile:** `core` | **Risk Level:** `medium`

> Controlled write: restore applied schematic primitive snapshots in reverse order, verify each restored hash, and report partial rollback explicitly instead of hiding inconsistencies.

### Input Parameters

| Parameter       | Type     | Required | Description |
| --------------- | -------- | -------- | ----------- |
| `transactionId` | `string` | Yes      |             |
| `confirmWrite`  | `'true'` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  transaction: object (optional);
  restored_operation_ids: string[] (optional);
  failed_operation_ids: string[] (optional);
  error_code: string (optional);
  error: string (optional);
  details: Record<string, any> (optional);
}
```

---

## `easyeda_project_save`

**Profile:** `core` | **Risk Level:** `medium`

> Save only the exact focused EasyEDA project/document. Native acknowledgment is NOT durable persistence: success=false until verified after cold reopen. On Pro 3.2.209, use GUI Ctrl+S then reopen the document to verify. Never blindly retry unverified writes.

### Input Parameters

| Parameter      | Type     | Required | Description                                                                   |
| -------------- | -------- | -------- | ----------------------------------------------------------------------------- |
| `projectId`    | `string` | Yes      | The project/schematic ID to save                                              |
| `confirmWrite` | `'true'` | Yes      | Must be the literal boolean true (not the string "true") to allow this write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  persistence_verified: boolean;
  native_acknowledged: boolean;
  status: string;
  error: string(optional);
}
```

---

## `easyeda_project_validate_transaction`

**Profile:** `core` | **Risk Level:** `low`

> Run transaction consistency gates before commit: bridge availability, pending/failed operation checks, optional expected operation count, and optional requirement for at least one applied write.

### Input Parameters

| Parameter                  | Type                | Required | Description |
| -------------------------- | ------------------- | -------- | ----------- |
| `transactionId`            | `string`            | Yes      |             |
| `expectedOperationCount`   | `number (optional)` | No       |             |
| `requireAppliedOperations` | `boolean`           | Yes      |             |
| `requireBridgeConnected`   | `boolean`           | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  transaction: object (optional);
  restored_operation_ids: string[] (optional);
  failed_operation_ids: string[] (optional);
  error_code: string (optional);
  error: string (optional);
  details: Record<string, any> (optional);
}
```

---

## `easyeda_rule_check_summary`

**Profile:** `core` | **Risk Level:** `low`

> Get a summary of all design and electrical rule check results for the project.

### Input Parameters

| Parameter   | Type     | Required | Description |
| ----------- | -------- | -------- | ----------- |
| `projectId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  drc: object;
  erc: object;
  overall_passed: boolean | null;
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_run_self_test`

**Profile:** `core` | **Risk Level:** `low`

> Run internal self-test to verify server integrity, config, and bridge connectivity.

### Input Parameters

No parameters required.

### Output Format

Returns a JSON object matching the schema:

```ts
{
  passed: boolean;
  checks: object[];
}
```

---

## `easyeda_schematic_add_circle`

**Profile:** `core` | **Risk Level:** `medium`

> Draw a circle on the schematic sheet — decorative marker or custom symbol element. Cosmetic only, no electrical meaning. fillColor "none" leaves it unfilled.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `centerX`                   | `number`            | Yes      |                                                                                       |
| `centerY`                   | `number`            | Yes      |                                                                                       |
| `radius`                    | `number`            | Yes      |                                                                                       |
| `color`                     | `string (optional)` | No       |                                                                                       |
| `fillColor`                 | `string (optional)` | No       | Fill color, hex string, or "none" for unfilled                                        |
| `lineWidth`                 | `number (optional)` | No       |                                                                                       |
| `lineType`                  | `number (optional)` | No       |                                                                                       |
| `fillStyle`                 | `string (optional)` | No       |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  circle: any(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_add_polygon`

**Profile:** `core` | **Risk Level:** `medium`

> Draw a closed polygon on the schematic sheet from 3+ vertices — custom decorative shapes, callout arrows, or block diagram elements. Cosmetic only, no electrical meaning.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `points`                    | `object[]`          | Yes      |                                                                                       |
| `color`                     | `string (optional)` | No       |                                                                                       |
| `fillColor`                 | `string (optional)` | No       | Fill color, hex string, or "none" for unfilled                                        |
| `lineWidth`                 | `number (optional)` | No       |                                                                                       |
| `lineType`                  | `number (optional)` | No       |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  polygon: any(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_add_rectangle`

**Profile:** `core` | **Risk Level:** `medium`

> Draw a rectangle on the schematic sheet — section dividers/grouping boxes for organizing a busy schematic into labeled functional blocks (pair with add_text for the title). Cosmetic only. x/y is the top-left corner; fillColor "none" leaves it unfilled.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `x`                         | `number`            | Yes      | Top-left X coordinate                                                                 |
| `y`                         | `number`            | Yes      | Top-left Y coordinate                                                                 |
| `width`                     | `number`            | Yes      |                                                                                       |
| `height`                    | `number`            | Yes      |                                                                                       |
| `cornerRadius`              | `number (optional)` | No       |                                                                                       |
| `rotation`                  | `number (optional)` | No       |                                                                                       |
| `color`                     | `string (optional)` | No       | Border/line color, hex string (e.g. "#FF0000")                                        |
| `fillColor`                 | `string (optional)` | No       | Fill color, hex string, or "none" for unfilled                                        |
| `lineWidth`                 | `number (optional)` | No       |                                                                                       |
| `lineType`                  | `number (optional)` | No       |                                                                                       |
| `fillStyle`                 | `string (optional)` | No       |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  rectangle: any(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_add_text`

**Profile:** `core` | **Risk Level:** `medium`

> Place free-standing text on the schematic sheet (section headers, notes, block labels) — cosmetic/organizational, not a net label. color must be a hex string and fontName a real font (e.g. "Arial") — untyped placeholders create nothing despite returning ok.

### Input Parameters

| Parameter                   | Type                 | Required | Description                                                                           |
| --------------------------- | -------------------- | -------- | ------------------------------------------------------------------------------------- |
| `x`                         | `number`             | Yes      |                                                                                       |
| `y`                         | `number`             | Yes      |                                                                                       |
| `content`                   | `string`             | Yes      |                                                                                       |
| `rotation`                  | `number (optional)`  | No       |                                                                                       |
| `color`                     | `string (optional)`  | No       |                                                                                       |
| `fontName`                  | `string (optional)`  | No       |                                                                                       |
| `fontSize`                  | `number (optional)`  | No       |                                                                                       |
| `bold`                      | `boolean (optional)` | No       |                                                                                       |
| `italic`                    | `boolean (optional)` | No       |                                                                                       |
| `underline`                 | `boolean (optional)` | No       |                                                                                       |
| `alignMode`                 | `number (optional)`  | No       |                                                                                       |
| `confirmWrite`              | `'true'`             | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)`  | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`  | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  text: any(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_add_wire`

**Profile:** `core` | **Risk Level:** `medium`

> Add a wire connecting schematic coordinates/pins — real native connectivity. Same `netName` connects pins globally: separate stubs sharing one name merge into one net (no label needed). NET_COLLISION guards touched points against a foreign net's wire, pin, or flag/port — not mid-segment crossings.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `points`                    | `object[]`          | Yes      |                                                                                       |
| `netName`                   | `string (optional)` | No       |                                                                                       |
| `color`                     | `string (optional)` | No       |                                                                                       |
| `lineWidth`                 | `number (optional)` | No       |                                                                                       |
| `lineType`                  | `string (optional)` | No       |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  wire: any(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_audit_imported_design`

**Profile:** `core` | **Risk Level:** `low`

> Read the live schematic without modifying it, build a canonical model, and report imported net aliases, duplicate or missing references, unresolved metadata expressions, missing values/footprints, and ambiguous BOM classification. Includes a preview only; it never renames nets or changes components.

### Input Parameters

| Parameter        | Type      | Required | Description                                                      |
| ---------------- | --------- | -------- | ---------------------------------------------------------------- |
| `projectId`      | `string`  | Yes      | The project/schematic ID to audit                                |
| `includeInfo`    | `boolean` | Yes      | Include informational imported-alias and power-flag findings     |
| `componentLimit` | `number`  | Yes      | Maximum number of component records to read from the live bridge |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  audit_schema_version: 'imported-design-audit/v1';
  status: 'clean' | 'review' | 'blocked';
  read_only: 'true';
  safe_to_normalize: boolean;
  source: object;
  model_summary: object;
  summary: object;
  findings: object[];
  normalization_preview: object;
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_schematic_batch_write`

**Profile:** `core` | **Risk Level:** `high`

> Apply up to 200 schematic drawing creates/deletes, modifies or pin no-connect operations in a transaction. Creates require verified native scope, inventory and returned ID. Rollback only removes verified owned creates; inspect unresolved writes. Component and marker creates/deletes are not supported.

### Input Parameters

| Parameter                   | Type                                                                                                                               | Required | Description |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------- |
| `projectId`                 | `string`                                                                                                                           | Yes      |             |
| `transactionId`             | `string (optional)`                                                                                                                | No       |             |
| `expectedSchematicPageUuid` | `string (optional)`                                                                                                                | No       |             |
| `expectedPcbUuid`           | `string (optional)`                                                                                                                | No       |             |
| `operations`                | `object` \| `object` \| `object` \| `object` \| `object` \| `object` \| `object` \| `object` \| `object` \| `object` \| `object[]` | Yes      |             |
| `atomic`                    | `'true'`                                                                                                                           | Yes      |             |
| `dryRun`                    | `boolean`                                                                                                                          | Yes      |             |
| `confirmWrite`              | `'true'`                                                                                                                           | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  atomic: 'true';
  dry_run: boolean;
  internally_managed_transaction: boolean;
  transaction_id: string (optional);
  transaction_state: 'active' | 'validating' | 'validated' | 'committed' | 'rolling-back' | 'rolled-back' | 'failed' | 'expired' (optional);
  committed: boolean;
  rolled_back: boolean;
  results: object[];
  error_code: string (optional);
  error: string (optional);
  rollback_error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_schematic_capture_full_page`

**Profile:** `pro` | **Risk Level:** `low`

> Frame and capture the complete schematic sheet with a sheet-to-image transform. Oversized PNGs are downsampled without cropping; transforms use final image dimensions. Guessed geometry is opt-in.

### Input Parameters

| Parameter         | Type                | Required | Description |
| ----------------- | ------------------- | -------- | ----------- |
| `projectId`       | `string`            | Yes      |             |
| `tabId`           | `string (optional)` | No       |             |
| `padding`         | `number`            | Yes      |             |
| `allowInferredA4` | `boolean`           | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  captured: boolean;
  mime_type: string (optional);
  file_name: string (optional);
  byte_length: number (optional);
  image_base64: string (optional);
  original_image_dimensions: object (optional);
  image_dimensions: object (optional);
  downsampled: boolean (optional);
  payload_budget_bytes: number (optional);
  capture_warning: string (optional);
  not_available: boolean (optional);
  error: string (optional);
  project_id: string;
  sheet: object (optional);
  viewport: object (optional);
  sheet_to_image_transform: object (optional);
  selection_overlays_removed: boolean (optional);
  deterministic_viewport: boolean;
  warnings: string[];
}
```

---

## `easyeda_schematic_check_collisions`

**Profile:** `core` | **Risk Level:** `low`

> Scan every component's real pin coordinates and report any (x,y) shared by two or more components — a silent-short risk the native NET_COLLISION guard misses for never-wired pins. Run after manual placement outside easyeda_workflow_* tools (which reconcile this automatically).

### Input Parameters

| Parameter   | Type     | Required | Description              |
| ----------- | -------- | -------- | ------------------------ |
| `projectId` | `string` | Yes      | The project/schematic ID |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  collisions: object[];
  collision_count: number;
  scan_complete: boolean;
  scan_diagnostics: object (optional);
  success: boolean;
  error: string (optional);
}
```

---

## `easyeda_schematic_check_placement`

**Profile:** `pro` | **Risk Level:** `low`

> Check candidate bounds, clearances and conflicts or search a safe region when x/y are omitted. Requires a verified native A4 frame and bounds for all non-excluded components. Read-only, no writes.

### Input Parameters

| Parameter             | Type                  | Required | Description |
| --------------------- | --------------------- | -------- | ----------- |
| `projectId`           | `string`              | Yes      |             |
| `candidate`           | `object`              | Yes      |             |
| `reservedRegions`     | `object[] (optional)` | No       |             |
| `minimumClearance`    | `number (optional)`   | No       |             |
| `excludePrimitiveIds` | `string[] (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  mode: 'check-placement' | 'select-safe-region';
  accepted: boolean (optional);
  proposed: object (optional);
  combinedBounds: object (optional);
  clearances: object[] (optional);
  conflicts: object[] (optional);
  suggestedAlternatives: object[] (optional);
  failure: object (optional);
  feasible: boolean (optional);
  preference: string (optional);
  candidate: object (optional);
  check: object (optional);
  rationale: string[] (optional);
}
```

---

## `easyeda_schematic_component_pins`

**Profile:** `core` | **Risk Level:** `low`

> Get exact pin primitive IDs, numbers, names, coordinates, native no-connect state, and pinType for a schematic component by its primitive ID. pinType is EasyEDA's own symbol-library field and is unreliably authored (often "Undefined" even on real ICs) — treat it as a weak hint, not ground truth.

### Input Parameters

| Parameter     | Type     | Required | Description |
| ------------- | -------- | -------- | ----------- |
| `primitiveId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  primitiveId: string;
  pins: object[];
  success: boolean;
  error: string (optional);
  error_code: 'CONTEXT_UNAVAILABLE' | 'PIN_READ_UNAVAILABLE' (optional);
  not_available: boolean (optional);
}
```

---

## `easyeda_schematic_components`

**Profile:** `core` | **Risk Level:** `low`

> List schematic components with IDs, references, values, footprints, placement, and project-instance device IDs. Omitted scope preserves legacy all-pages; focused/all_pages are supported, pageUuid is not. Project-instance device IDs are not valid place_component deviceItem values; use schematic_search_device.

### Input Parameters

| Parameter   | Type                                                | Required | Description              |
| ----------- | --------------------------------------------------- | -------- | ------------------------ |
| `projectId` | `string`                                            | Yes      | The project/schematic ID |
| `limit`     | `number`                                            | Yes      |                          |
| `offset`    | `number`                                            | Yes      |                          |
| `pageUuid`  | `string (optional)`                                 | No       |                          |
| `scope`     | `'focused'` \| `'page'` \| `'all_pages' (optional)` | No       |                          |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  components: object[];
  total: number;
  read_consistency: object (optional);
  read_scope: object (optional);
  not_available: boolean (optional);
  error_code: string (optional);
  error_data: object (optional);
  error: string (optional);
}
```

---

## `easyeda_schematic_connect_pin_to_net`

**Profile:** `core` | **Risk Level:** `medium`

> Create real EasyEDA connectivity for a pin: draws a short wire stub from its exact coordinate, tagged with netName. Same-netName wires merge globally, so this joins the pin to everything else on that net — visible to ERC, ratsnest, and autorouting.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string`            | Yes      | The project/schematic ID                                                              |
| `primitiveId`               | `string`            | Yes      | The primitive ID of the component                                                     |
| `pinNumber`                 | `string`            | Yes      | The pin number or pin name on the component (e.g. "1", "VCC", "GND")                  |
| `netName`                   | `string`            | Yes      | The net name to connect the pin to (e.g. VCC, GND, DATA0)                             |
| `stubLength`                | `number (optional)` | No       | Length of the wire stub drawn outward from the pin. Defaults to 10.                   |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  real: boolean(optional);
  created_primitive_id: string(optional);
  endpoint: object(optional);
  connection: object(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_connect_pins_by_net`

**Profile:** `core` | **Risk Level:** `medium`

> Bulk variant of connect_pin_to_net: draws a real wire stub from each pin, tagged with netName, so all listed pins (and anything else already on that net) merge into one net. Visible to ERC, ratsnest, and autorouting. A pin that fails (e.g. collision) is reported in failures rather than aborting the batch.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string`            | Yes      | The project/schematic ID                                                              |
| `netName`                   | `string`            | Yes      | The net name to assign pins to                                                        |
| `pins`                      | `object[]`          | Yes      | List of component pins to connect to the net                                          |
| `stubLength`                | `number (optional)` | No       | Length of the wire stub drawn outward from each pin. Defaults to 10.                  |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  real: boolean (optional);
  created_primitive_ids: string[] (optional);
  failures: object[] (optional);
  connections: object[] (optional);
  count: number;
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_schematic_connectivity_fingerprint`

**Profile:** `pro` | **Risk Level:** `low`

> Read a deterministic fingerprint of live schematic pin/net membership, wire endpoints, labels/ports and NoConnect state. Multiple geometric pin matches remain unresolved with candidatePinIds. Compare hashes in layout QA; equal hashes alone do not prove complete connectivity.

### Input Parameters

| Parameter   | Type     | Required | Description |
| ----------- | -------- | -------- | ----------- |
| `projectId` | `string` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  projectId: string;
  schemaVersion: '1';
  hash: string;
  modelHash: string;
  componentCount: number;
  netCount: number;
  normalized: object;
  diagnosticCount: number;
}
```

---

## `easyeda_schematic_create_net_flag`

**Profile:** `core` | **Risk Level:** `medium`

> Create a named net flag/label. With `identification` (Power/Ground/AnalogGround/ProtectGround) it places a power-flag symbol binding to a coincident pin (use for VCC/GND). Without it, a generic net label — cosmetic only; connect pins with add_wire stubs sharing one netName.

### Input Parameters

| Parameter                   | Type                                                                        | Required | Description                                                                                                                                           |
| --------------------------- | --------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projectId`                 | `string`                                                                    | Yes      | The project/schematic ID                                                                                                                              |
| `netName`                   | `string`                                                                    | Yes      | The net name to assign (e.g. VCC, GND, TEST_NET)                                                                                                      |
| `x`                         | `number`                                                                    | Yes      | X coordinate on the schematic canvas                                                                                                                  |
| `y`                         | `number`                                                                    | Yes      | Y coordinate on the schematic canvas                                                                                                                  |
| `rotation`                  | `number (optional)`                                                         | No       | Rotation in degrees (0, 90, 180, 270)                                                                                                                 |
| `identification`            | `'Power'` \| `'Ground'` \| `'AnalogGround'` \| `'ProtectGround' (optional)` | No       | Power-flag identification. When set, places an EasyEDA power/ground flag symbol of this type. When omitted, places a generic named net label instead. |
| `confirmWrite`              | `'true'`                                                                    | Yes      | Must be the literal boolean true (not the string "true") to allow this write.                                                                         |
| `expectedPcbUuid`           | `string (optional)`                                                         | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.                                                                    |
| `expectedSchematicPageUuid` | `string (optional)`                                                         | No       | Expected focused schematic page UUID; reject a different focused page before a write.                                                                 |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  netFlag: object(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_create_net_port`

**Profile:** `core` | **Risk Level:** `medium`

> Place a hierarchical net port (off-sheet connector) on the schematic. Net ports create named connections that span multiple schematic sheets, appearing as real SCH_Net entries in the netlist.

### Input Parameters

| Parameter                   | Type                                                                                   | Required | Description                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string`                                                                               | Yes      | The project/schematic ID                                                              |
| `netName`                   | `string`                                                                               | Yes      | The net name for the port (e.g. VCC, GND, DATA_BUS)                                   |
| `x`                         | `number`                                                                               | Yes      | X coordinate on the schematic canvas                                                  |
| `y`                         | `number`                                                                               | Yes      | Y coordinate on the schematic canvas                                                  |
| `portType`                  | `'input'` \| `'output'` \| `'bidirectional'` \| `'triState'` \| `'passive' (optional)` | No       | Electrical type of the port                                                           |
| `rotation`                  | `number (optional)`                                                                    | No       | Rotation in degrees (0, 90, 180, 270)                                                 |
| `confirmWrite`              | `'true'`                                                                               | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)`                                                                    | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`                                                                    | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  netPort: object(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_delete_primitive`

**Profile:** `core` | **Risk Level:** `medium`

> Delete primitives by UUID. Single text deletion is supported only on EasyEDA Pro 4.1.105; unknown versions and mixed batches fail closed. Native success does not prove persistence: cold reopen to verify. Use projectId + transactionId for rollback-backed deletion. Without transactionId, deletion is standalone.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `primitiveIds`              | `string[]`          | Yes      |                                                                                       |
| `projectId`                 | `string (optional)` | No       | Required when transactionId is supplied; must match the transaction document.         |
| `transactionId`             | `string (optional)` | No       | Optional snapshot-backed project transaction ID.                                      |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  persistence_verified: boolean(optional);
  transaction: object(optional);
  error_code: string(optional);
  error: string(optional);
  details: Record<string, any>(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_device_subparts`

**Profile:** `core` | **Risk Level:** `low`

> Read the exact sub-part names and declared footprint from a device library record. Use the UUIDs returned by search_device. This is read-only metadata: it does not place units, prove shared designators, pin connectivity, or a single BOM component.

### Input Parameters

| Parameter     | Type     | Required | Description                          |
| ------------- | -------- | -------- | ------------------------------------ |
| `deviceUuid`  | `string` | Yes      | Exact device UUID from search_device |
| `libraryUuid` | `string` | Yes      | Exact source library UUID            |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  device_uuid: string;
  library_uuid: string;
  name: string (optional);
  sub_part_names: string[] (optional);
  multi_unit: boolean (optional);
  declared_footprint_uuid: string (optional);
  evidence_scope: 'library-metadata' (optional);
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_schematic_layout_autofix`

**Profile:** `pro` | **Risk Level:** `low`

> Preview cosmetic moves for title-block, boundary and component overlaps on verified native A4. Unknown frames are refused; missing component bounds are reported and block moves. Read-only. Apply requires confirmation and connectivity verification.

### Input Parameters

| Parameter          | Type                  | Required | Description |
| ------------------ | --------------------- | -------- | ----------- |
| `projectId`        | `string`              | Yes      |             |
| `allowlist`        | `object (optional)`   | No       |             |
| `hardKeepouts`     | `object[] (optional)` | No       |             |
| `reservedRegions`  | `object[] (optional)` | No       |             |
| `minimumClearance` | `number (optional)`   | No       |             |
| `maxMoves`         | `number (optional)`   | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  projectId: string;
  mode: 'preview';
  requiresConfirmWrite: 'true';
  violations: object[];
  moves: object[];
  report: object;
  allowlist: object;
  primitiveCount: number;
  unavailablePrimitiveIds: string[];
}
```

---

## `easyeda_schematic_layout_autofix_apply`

**Profile:** `pro` | **Risk Level:** `high`

> Apply component moves with complete bounds and unambiguous pins; connected or whitespace-sensitive components may be refused. Checks position, properties, geometry and connectivity; failures roll back or report unverified recovery. dryRun:true previews only.

### Input Parameters

| Parameter                   | Type                  | Required | Description                                                                           |
| --------------------------- | --------------------- | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string`              | Yes      |                                                                                       |
| `allowlist`                 | `object (optional)`   | No       |                                                                                       |
| `hardKeepouts`              | `object[] (optional)` | No       |                                                                                       |
| `reservedRegions`           | `object[] (optional)` | No       |                                                                                       |
| `minimumClearance`          | `number (optional)`   | No       |                                                                                       |
| `maxMoves`                  | `number (optional)`   | No       |                                                                                       |
| `batchSize`                 | `number (optional)`   | No       |                                                                                       |
| `dryRun`                    | `boolean`             | Yes      |                                                                                       |
| `confirmWrite`              | `'true'`              | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)`   | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`   | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  projectId: string;
  dryRun: boolean;
  mode: 'preview';
  requiresConfirmWrite: 'true';
  violations: object[];
  moves: object[];
  allowlist: object;
  primitiveCount: number;
  unavailablePrimitiveIds: string[];
  applied: boolean;
  batchesVerified: number;
  actualStateReadAfterFailure: boolean;
  beforeFingerprintHash: string (optional);
  afterFingerprintHash: string (optional);
  connectivityDiff: object (optional);
  report: object;
  transactionId: string (optional);
  transactionState: 'active' | 'validating' | 'validated' | 'committed' | 'rolling-back' | 'rolled-back' | 'failed' | 'expired' (optional);
  errorCode: string (optional);
  nativeFailureCode: 'CONNECTED_COMPONENT_MOVE_UNSAFE' | 'NATIVE_MODIFY_RESULT_UNVERIFIED' (optional);
  error: string (optional);
  targetDocument: object (optional);
}
```

---

## `easyeda_schematic_layout_qa`

**Profile:** `pro` | **Risk Level:** `low`

> Run a normalized post-write QA pass combining runtime DRC/ERC, expected component/pin topology, rendered primitive bounds, title-block and page constraints, wiring/grouping checks, and connectivity fingerprints, with optional full-page visual evidence. Critical geometry or connectivity findings always block commit.

### Input Parameters

| Parameter               | Type                  | Required | Description |
| ----------------------- | --------------------- | -------- | ----------- |
| `projectId`             | `string`              | Yes      |             |
| `expectedComponentRefs` | `string[] (optional)` | No       |             |
| `expectedNetNames`      | `string[] (optional)` | No       |             |
| `expectedPinMappings`   | `object[] (optional)` | No       |             |
| `relationships`         | `object[] (optional)` | No       |             |
| `connectivity`          | `object (optional)`   | No       |             |
| `thresholds`            | `object (optional)`   | No       |             |
| `visualFindings`        | `object[] (optional)` | No       |             |
| `runVisualCapture`      | `boolean`             | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  projectId: string;
  status: 'pass' | 'fail' | 'inconclusive';
  passed: boolean;
  commitBlocked: boolean;
  issues: object[];
  issueCounts: object;
  scores: object;
  evidence: object;
  summary: object;
}
```

---

## `easyeda_schematic_modify_primitive`

**Profile:** `core` | **Risk Level:** `medium`

> Modify a schematic primitive while preserving omitted fields. With transactionId and projectId, snapshot and restore after failed writes/read-back. Connected or unverified component moves fail closed before mutation.

### Input Parameters

| Parameter                   | Type                  | Required | Description                                                                           |
| --------------------------- | --------------------- | -------- | ------------------------------------------------------------------------------------- |
| `primitiveId`               | `string`              | Yes      |                                                                                       |
| `property`                  | `Record<string, any>` | Yes      |                                                                                       |
| `projectId`                 | `string (optional)`   | No       | Required when transactionId is supplied; must match the transaction document.         |
| `transactionId`             | `string (optional)`   | No       | Optional snapshot-backed project transaction ID.                                      |
| `confirmWrite`              | `'true'`              | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)`   | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)`   | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  result: any(optional);
  transaction: object(optional);
  error_code: string(optional);
  error: string(optional);
  details: Record<string, any>(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_net_detail`

**Profile:** `core` | **Risk Level:** `low`

> Get full details for a specific net in the current schematic context including connected pins and components. Explicit focused scope is supported; page/all_pages scopes fail closed on EasyEDA Pro 3.2.149.

### Input Parameters

| Parameter   | Type                                                | Required | Description              |
| ----------- | --------------------------------------------------- | -------- | ------------------------ |
| `projectId` | `string`                                            | Yes      | The project/schematic ID |
| `netName`   | `string`                                            | Yes      |                          |
| `pageUuid`  | `string (optional)`                                 | No       |                          |
| `scope`     | `'focused'` \| `'page'` \| `'all_pages' (optional)` | No       |                          |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  net_name: string;
  node_count: number;
  nodes: object[];
  read_scope: object (optional);
  not_available: boolean (optional);
  timed_out: boolean (optional);
  error_code: string (optional);
  error_data: object (optional);
  timeout_stage: string (optional);
  timeout_component: string (optional);
  error: string (optional);
}
```

---

## `easyeda_schematic_nets`

**Profile:** `core` | **Risk Level:** `low`

> List nets from the current schematic context. Explicit focused scope is supported; page/all_pages scopes fail closed on EasyEDA Pro 3.2.149.

### Input Parameters

| Parameter   | Type                                                | Required | Description              |
| ----------- | --------------------------------------------------- | -------- | ------------------------ |
| `projectId` | `string`                                            | Yes      | The project/schematic ID |
| `pageUuid`  | `string (optional)`                                 | No       |                          |
| `scope`     | `'focused'` \| `'page'` \| `'all_pages' (optional)` | No       |                          |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  nets: object[];
  total: number;
  read_consistency: object (optional);
  read_scope: object (optional);
  not_available: boolean (optional);
  error_code: string (optional);
  error_data: object (optional);
  error: string (optional);
}
```

---

## `easyeda_schematic_place_component`

**Profile:** `core` | **Risk Level:** `medium`

> Place device from schematic_search_device (project-local IDs invalid). For multi-unit parts provide exact subPartName + shared designator and uniqueId; native readback checks linkage. On timeout inspect before retry. projectId + transactionId enables rollback; without transactionId the write is standalone.

### Input Parameters

| Parameter                   | Type                 | Required | Description                                                                             |
| --------------------------- | -------------------- | -------- | --------------------------------------------------------------------------------------- |
| `deviceItem`                | `object`             | Yes      |                                                                                         |
| `x`                         | `number`             | Yes      |                                                                                         |
| `y`                         | `number`             | Yes      |                                                                                         |
| `subPartName`               | `string (optional)`  | No       | Exact native device unit name. Requires matching designator and uniqueId for all units. |
| `designator`                | `string (optional)`  | No       | Shared reference for units of one physical component.                                   |
| `uniqueId`                  | `string (optional)`  | No       | Shared native physical identity for units of one component.                             |
| `rotation`                  | `number (optional)`  | No       |                                                                                         |
| `mirror`                    | `boolean (optional)` | No       |                                                                                         |
| `addIntoBom`                | `boolean (optional)` | No       |                                                                                         |
| `addIntoPcb`                | `boolean (optional)` | No       |                                                                                         |
| `dryRun`                    | `boolean (optional)` | No       |                                                                                         |
| `verifyAfterWrite`          | `boolean (optional)` | No       |                                                                                         |
| `checkPlacementCollision`   | `boolean (optional)` | No       |                                                                                         |
| `collisionRadius`           | `number (optional)`  | No       |                                                                                         |
| `projectId`                 | `string (optional)`  | No       | Required when transactionId is supplied; must match the transaction document.           |
| `transactionId`             | `string (optional)`  | No       | Optional snapshot-backed project transaction ID.                                        |
| `confirmWrite`              | `'true'`             | Yes      | Must be the literal boolean true (not the string "true") to allow this write.           |
| `expectedPcbUuid`           | `string (optional)`  | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.      |
| `expectedSchematicPageUuid` | `string (optional)`  | No       | Expected focused schematic page UUID; reject a different focused page before a write.   |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  component: any(optional);
  dry_run: boolean(optional);
  placement_guard: any(optional);
  verification: any(optional);
  reconciled: boolean(optional);
  unconfirmed: boolean(optional);
  transaction: object(optional);
  warning: string(optional);
  error_code: string(optional);
  error: string(optional);
  details: Record<string, any>(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_plan_layout`

**Profile:** `pro` | **Risk Level:** `low`

> Plan functional blocks from verified native A4 frame and rendered component bounds. Returns reservations, coordinates, occupancy, score and optional hypothetical A3 fallback. Unverified frames or missing component bounds are refused. Caller supplies roles/blockId/parentId. No writes.

### Input Parameters

| Parameter         | Type                  | Required | Description |
| ----------------- | --------------------- | -------- | ----------- |
| `projectId`       | `string`              | Yes      |             |
| `components`      | `object[]`            | Yes      |             |
| `allowA3Fallback` | `boolean`             | Yes      |             |
| `hardKeepouts`    | `object[] (optional)` | No       |             |
| `constraints`     | `object (optional)`   | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  feasible: boolean;
  deterministic: 'true';
  layoutHash: string;
  selectedSheet: object;
  blockReservations: object[];
  supportReservations: object[];
  placements: object[];
  placementOrder: string[];
  occupancyMap: object[];
  conflicts: object[];
  pageSuitability: object;
  score: object;
}
```

---

## `easyeda_schematic_plan_safe_region`

**Profile:** `core` | **Risk Level:** `low`

> Compute a safe schematic drawing region before placing components. Uses live sheet info when available, assumes EasyEDA bottom-left coordinates, reserves the default lower-right title-block keep-out, and returns an anchor/bounds plan that avoids title-block overlap.

### Input Parameters

| Parameter           | Type                                                                                                                                                                | Required | Description                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------- |
| `projectId`         | `string (optional)`                                                                                                                                                 | No       |                                                                                   |
| `contentWidth`      | `number`                                                                                                                                                            | Yes      | Estimated width of the planned circuit block in EasyEDA coordinates               |
| `contentHeight`     | `number`                                                                                                                                                            | Yes      | Estimated height of the planned circuit block in EasyEDA coordinates              |
| `preferredRegion`   | `'upper-left'` \| `'upper-center'` \| `'upper-right'` \| `'center-left'` \| `'center'` \| `'center-right'` \| `'lower-left'` \| `'lower-center'` \| `'lower-right'` | Yes      |                                                                                   |
| `margin`            | `number (optional)`                                                                                                                                                 | No       |                                                                                   |
| `titleBlockKeepout` | `object (optional)`                                                                                                                                                 | No       | Optional explicit title-block keep-out rectangle when the sheet template is known |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string (optional);
  blocked: boolean;
  preferred_region: string;
  sheet: object;
  usable_bounds: object;
  requested_bounds: object;
  bounds: object;
  anchor: object;
  keepouts: object[];
  warnings: string[];
  issues: object[];
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_schematic_preview_imported_normalization`

**Profile:** `core` | **Risk Level:** `low`

> Read the live schematic and produce a deterministic, read-only normalization plan with a stable plan ID, model hash, proposed net-name/reference/metadata operations, validation gates, warnings, and blockers. This tool never writes to EasyEDA.

### Input Parameters

| Parameter                    | Type       | Required | Description                         |
| ---------------------------- | ---------- | -------- | ----------------------------------- |
| `projectId`                  | `string`   | Yes      | The project/schematic ID to preview |
| `componentLimit`             | `number`   | Yes      |                                     |
| `normalizeNetNames`          | `boolean`  | Yes      |                                     |
| `annotateReferences`         | `boolean`  | Yes      |                                     |
| `resolveMetadataExpressions` | `boolean`  | Yes      |                                     |
| `componentOverrides`         | `object[]` | Yes      |                                     |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  source: object;
  plan: object;
  not_available: boolean(optional);
  error: string(optional);
}
```

---

## `easyeda_schematic_primitive_bounds`

**Profile:** `pro` | **Risk Level:** `low`

> Read real rendered (sheet-space, rotation-aware) component bounding boxes from the live bridge, batched in one call. Origin is not a collision bound -- use combinedBounds for overlap/page/title-block checks. Reference/value text is not independently addressable here and reports not_available.

### Input Parameters

| Parameter      | Type                  | Required | Description |
| -------------- | --------------------- | -------- | ----------- |
| `projectId`    | `string`              | Yes      |             |
| `primitiveIds` | `string[] (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  items: object[];
  availableCount: number;
  notAvailableCount: number;
  units: string;
  coordinateOrigins: object[];
}
```

---

## `easyeda_schematic_search_device`

**Profile:** `core` | **Risk Level:** `low`

> Search for schematic symbols/devices in the EasyEDA library by keywords. Full results carry the library's complete metadata object per device; pass minimal:true to get back only uuid/libraryUuid/name/pin_count/symbol_type when that is all you need.

### Input Parameters

| Parameter        | Type                              | Required | Description                                                                                                                                                                                                                                        |
| ---------------- | --------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `key`            | `string`                          | Yes      | Search keyword(s), matched against device name/description in the library                                                                                                                                                                          |
| `libraryUuid`    | `string (optional)`               | No       |                                                                                                                                                                                                                                                    |
| `classification` | `string` \| `string[] (optional)` | No       |                                                                                                                                                                                                                                                    |
| `symbolType`     | `string (optional)`               | No       |                                                                                                                                                                                                                                                    |
| `itemsOfPage`    | `number`                          | Yes      |                                                                                                                                                                                                                                                    |
| `page`           | `number`                          | Yes      |                                                                                                                                                                                                                                                    |
| `minimal`        | `boolean (optional)`              | No       | When true, return only uuid/libraryUuid/name/pin_count/symbol_type per device instead of the full library metadata object — use this when the goal is just picking a deviceItem for place_component, to avoid paying for fields you will not read. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  devices: object[];
  total: number;
  provider_tier: 'local_library' (optional);
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_schematic_set_pin_no_connect`

**Profile:** `core` | **Risk Level:** `medium`

> Set or clear EasyEDA Pro's native No Connect marker on one exact component pin. This changes the component pin noConnected state; it does not create a net, label, power flag, or short-circuit flag. The bridge rejects missing/ambiguous pins and verifies the native readback after the write.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string`            | Yes      | The project/schematic ID                                                              |
| `primitiveId`               | `string`            | Yes      | The component primitive ID                                                            |
| `pinNumber`                 | `string`            | Yes      | The exact component pin number                                                        |
| `noConnected`               | `boolean`           | Yes      | true places the native No Connect marker; false removes it                            |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  component_primitive_id: string;
  pin_primitive_id: string(optional);
  pin_number: string;
  previous_no_connected: boolean(optional);
  no_connected: boolean(optional);
  changed: boolean(optional);
  verified: boolean(optional);
  error_code: string(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_set_title_block`

**Profile:** `core` | **Risk Level:** `medium`

> Update schematic title block text fields (Company, Version, Drawn, Reviewed, Page Size). Only these 5 are exposed — writing Symbol/Border/Device/etc once corrupted a real title block; those are read-only natively and must be fixed via the EasyEDA Pro UI.

### Input Parameters

| Parameter                   | Type                 | Required | Description                                                                                                           |
| --------------------------- | -------------------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `fields`                    | `object`             | Yes      | Map of title block field name to the sub-fields to change, e.g. { "Company": { "value": "ACME", "showValue": true } } |
| `showTitleBlock`            | `boolean (optional)` | No       | Show/hide the whole title block                                                                                       |
| `confirmWrite`              | `'true'`             | Yes      | Must be the literal boolean true (not the string "true") to allow this write.                                         |
| `expectedPcbUuid`           | `string (optional)`  | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.                                    |
| `expectedSchematicPageUuid` | `string (optional)`  | No       | Expected focused schematic page UUID; reject a different focused page before a write.                                 |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_sheet_info`

**Profile:** `core` | **Risk Level:** `low`

> Return read-only schematic sheet metadata. Supports focused, pageUuid/page, and all_pages page-list reads without changing EasyEDA focus; aggregate geometry is never invented.

### Input Parameters

| Parameter   | Type                                                | Required | Description |
| ----------- | --------------------------------------------------- | -------- | ----------- |
| `projectId` | `string (optional)`                                 | No       |             |
| `pageUuid`  | `string (optional)`                                 | No       |             |
| `scope`     | `'focused'` \| `'page'` \| `'all_pages' (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string (optional);
  sheet: any (optional);
  pages: any[] (optional);
  read_scope: object (optional);
  page_size: object (optional);
  frame: any (optional);
  origin: any (optional);
  grid: any (optional);
  raw: any (optional);
  metadata_source: string (optional);
  focused_document: any (optional);
  diagnostics: any (optional);
  geometry_available: boolean;
  warning: string (optional);
  not_available: boolean (optional);
  error_code: string (optional);
  error_data: object (optional);
  error: string (optional);
}
```

---

## `easyeda_schematic_sync_to_pcb`

**Profile:** `core` | **Risk Level:** `medium`

> Prefer easyeda_pcb_import_from_schematic (no click). This request opens a dialog in EasyEDA Pro that a HUMAN must approve before the PCB write (live-verified): success only means the request was sent. Ask the user to approve it, then verify with pcb_components.

### Input Parameters

| Parameter                   | Type                | Required | Description                                                                           |
| --------------------------- | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `projectId`                 | `string (optional)` | No       |                                                                                       |
| `confirmWrite`              | `'true'`            | Yes      | Must be the literal boolean true (not the string "true") to allow this write.         |
| `expectedPcbUuid`           | `string (optional)` | No       | Expected focused PCB document UUID; reject a different focused PCB before a write.    |
| `expectedSchematicPageUuid` | `string (optional)` | No       | Expected focused schematic page UUID; reject a different focused page before a write. |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  requested: boolean(optional);
  note: string(optional);
  error: string(optional);
  targetDocument: object(optional);
}
```

---

## `easyeda_schematic_validate_netlist`

**Profile:** `core` | **Risk Level:** `low`

> Validate inferred nets/floating pins and cross-check native ERC. Only native noConnected=true excludes a pin; unavailable/malformed state stays visible. `valid` requires clean inference and zero native errors. Explicit focused is supported; page/all_pages fail closed on EasyEDA Pro 3.2.149.

### Input Parameters

| Parameter          | Type                                                | Required | Description                                                            |
| ------------------ | --------------------------------------------------- | -------- | ---------------------------------------------------------------------- |
| `projectId`        | `string`                                            | Yes      | The project/schematic ID                                               |
| `includeWireCheck` | `boolean`                                           | Yes      | When true, also check for graphical wires without netlist connectivity |
| `pageUuid`         | `string (optional)`                                 | No       |                                                                        |
| `scope`            | `'focused'` \| `'page'` \| `'all_pages' (optional)` | No       |                                                                        |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  netlist: object[];
  total_nets: number;
  floating_pins: object[];
  wires_without_netlist: object[] (optional);
  native_erc: object (optional);
  valid: boolean;
  warnings: string[];
  read_scope: object (optional);
  not_available: boolean (optional);
  error_code: string (optional);
  error_data: object (optional);
  error: string (optional);
}
```

---

## `easyeda_schematic_verify_write`

**Profile:** `core` | **Risk Level:** `low`

> Read back schematic state after an agent-authored write. Returns component-count delta evidence and optional netlist validation so agents can confirm a placement or connection before continuing.

### Input Parameters

| Parameter                     | Type                 | Required | Description |
| ----------------------------- | -------------------- | -------- | ----------- |
| `projectId`                   | `string (optional)`  | No       |             |
| `netName`                     | `string (optional)`  | No       |             |
| `beforeComponentCount`        | `number (optional)`  | No       |             |
| `expectedComponentCountDelta` | `number (optional)`  | No       |             |
| `includeWireCheck`            | `boolean (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string (optional);
  net_name: string (optional);
  components_available: boolean;
  component_count: number (optional);
  component_count_delta: number (optional);
  component_delta_matches: boolean (optional);
  netlist_available: boolean;
  netlist_validation: any (optional);
  warnings: string[];
  error: string (optional);
}
```

---

## `easyeda_schematic_wires`

**Profile:** `core` | **Risk Level:** `low`

> List wire segments with primitiveId, coordinates, net, color, and style; paginate past 50 with offset. Explicit focused is supported; page/all_pages fail closed on EasyEDA Pro 3.2.149. primitiveId is required by delete_primitive/modify_primitive.

### Input Parameters

| Parameter   | Type                                                | Required | Description              |
| ----------- | --------------------------------------------------- | -------- | ------------------------ |
| `projectId` | `string`                                            | Yes      | The project/schematic ID |
| `limit`     | `number`                                            | Yes      |                          |
| `offset`    | `number`                                            | Yes      |                          |
| `pageUuid`  | `string (optional)`                                 | No       |                          |
| `scope`     | `'focused'` \| `'page'` \| `'all_pages' (optional)` | No       |                          |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  wires: object[];
  total: number;
  read_consistency: object (optional);
  read_scope: object (optional);
  not_available: boolean (optional);
  error_code: string (optional);
  error_data: object (optional);
  error: string (optional);
}
```

---

## `easyeda_semantic_erc_auto`

**Profile:** `core` | **Risk Level:** `low`

> Read LIVE nets, devices and pins of the focused schematic page for semantic ERC. Optional caller-declared datasheet rules compare pin/net identity without source authentication; UNKNOWN evidence never yields passed=true or electrical approval. Pin types remain inferred; incomplete inventories block datasheet review.

### Input Parameters

| Parameter              | Type                                                                  | Required | Description |
| ---------------------- | --------------------------------------------------------------------- | -------- | ----------- |
| `projectId`            | `string`                                                              | Yes      |             |
| `datasheetConstraints` | `object` \| `object` \| `object` \| `object` \| `object[] (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  passed: boolean;
  error_count: number;
  warning_count: number;
  total_issues: number;
  errors: object[];
  warnings: object[];
  inferred_net_count: number;
  inferred_device_count: number;
  datasheet_review: object (optional);
  electrical_approval: 'false' (optional);
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_semantic_erc_validate`

**Profile:** `core` | **Risk Level:** `medium`

> Run typed semantic ERC over caller-supplied pin/net metadata. Optional exact part/package/revision constraints report source-declared voltage, I/O supply-domain, intentional NC, support-part and headroom evidence; a requested but unverified datasheet review never yields passed=true or electrical approval.

### Input Parameters

| Parameter              | Type                                                                  | Required | Description |
| ---------------------- | --------------------------------------------------------------------- | -------- | ----------- |
| `projectId`            | `string (optional)`                                                   | No       |             |
| `nets`                 | `object[]`                                                            | Yes      |             |
| `devices`              | `object[] (optional)`                                                 | No       |             |
| `interfaces`           | `object[] (optional)`                                                 | No       |             |
| `datasheetConstraints` | `object` \| `object` \| `object` \| `object` \| `object[] (optional)` | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  project_id: string;
  passed: boolean;
  error_count: number;
  warning_count: number;
  total_issues: number;
  errors: object[];
  warnings: object[];
  datasheet_review: object (optional);
  electrical_approval: 'false' (optional);
}
```

---

## `easyeda_simulate_operating_point`

**Profile:** `pro` | **Risk Level:** `low`

> Translate a typed circuit description into a SPICE deck and run an offline ngspice operating-point (.op) simulation, optionally checking rail node voltages against a spec. Read-only, local-only. Reports a capability gap rather than failing when ngspice is absent.

### Input Parameters

| Parameter   | Type                  | Required | Description |
| ----------- | --------------------- | -------- | ----------- |
| `circuit`   | `object`              | Yes      |             |
| `railSpecs` | `object[] (optional)` | No       |             |
| `timeoutMs` | `number (optional)`   | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  available: boolean;
  ngspice_version: string (optional);
  node_voltages: Record<string, number> (optional);
  rail_verdicts: object[] (optional);
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_simulate_transient`

**Profile:** `pro` | **Risk Level:** `low`

> Translate a typed circuit description into a SPICE deck and run an offline ngspice transient (.tran) simulation, optionally checking the final rail voltage against a spec. Read-only, local-only. Reports a capability gap rather than failing when ngspice is absent.

### Input Parameters

| Parameter         | Type                  | Required | Description |
| ----------------- | --------------------- | -------- | ----------- |
| `circuit`         | `object`              | Yes      |             |
| `stepSeconds`     | `number`              | Yes      |             |
| `stopTimeSeconds` | `number`              | Yes      |             |
| `railSpecs`       | `object[] (optional)` | No       |             |
| `timeoutMs`       | `number (optional)`   | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  available: boolean;
  ngspice_version: string (optional);
  samples: object[] (optional);
  truncated: boolean (optional);
  rail_verdicts: object[] (optional);
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_wire_probe`

**Profile:** `dev` | **Risk Level:** `low`

> Inspect live schematic wire objects, including line coordinates, net names, methods, and state getter values, to validate EasyEDA runtime mappings.

### Input Parameters

| Parameter | Type     | Required | Description |
| --------- | -------- | -------- | ----------- |
| `limit`   | `number` | Yes      |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  total: number;
  samples: any[];
  not_available: boolean (optional);
  error: string (optional);
}
```

---

## `easyeda_workflow_connector_breakout`

**Profile:** `pro` | **Risk Level:** `medium`

> Place a connector, wire each declared pin to its net, and create a net port for each net so the breakout is accessible off-sheet — all as a single atomic transaction (confirmWrite required).

### Input Parameters

| Parameter       | Type                     | Required | Description |
| --------------- | ------------------------ | -------- | ----------- |
| `projectId`     | `string`                 | Yes      |             |
| `mode`          | `'preview'` \| `'apply'` | Yes      |             |
| `anchor`        | `object`                 | Yes      |             |
| `netPortAnchor` | `object (optional)`      | No       |             |
| `connectorRef`  | `string`                 | Yes      |             |
| `connector`     | `object`                 | Yes      |             |
| `rotation`      | `number (optional)`      | No       |             |
| `mirror`        | `boolean (optional)`     | No       |             |
| `subPartName`   | `string (optional)`      | No       |             |
| `pins`          | `object[]`               | Yes      |             |
| `confirmWrite`  | `boolean (optional)`     | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: string;
  applied: boolean;
  blocked: boolean;
  rolled_back: boolean;
  placements: object[];
  operations: object[];
  apply_results: object[] (optional);
  issues: object[];
  summary: string;
  rollback_notes: string[];
  error: string (optional);
}
```

---

## `easyeda_workflow_decouple_ic`

**Profile:** `pro` | **Risk Level:** `medium`

> Place one decoupling capacitor per declared IC power pin and wire each to the pin's net and ground, in a single atomic transaction. Cites design-rules decoupling guidance (rule-of-thumb, not datasheet-specific) alongside the plan (confirmWrite required).

### Input Parameters

| Parameter            | Type                                                                                                  | Required | Description |
| -------------------- | ----------------------------------------------------------------------------------------------------- | -------- | ----------- |
| `projectId`          | `string`                                                                                              | Yes      |             |
| `mode`               | `'preview'` \| `'apply'`                                                                              | Yes      |             |
| `anchor`             | `object`                                                                                              | Yes      |             |
| `spacing`            | `number (optional)`                                                                                   | No       |             |
| `groundNetName`      | `string`                                                                                              | Yes      |             |
| `icPowerPins`        | `object[]`                                                                                            | Yes      |             |
| `capacitor`          | `object`                                                                                              | Yes      |             |
| `capacitorPins`      | `object`                                                                                              | Yes      |             |
| `decouplingCategory` | `'digital-logic'` \| `'mcu'` \| `'analog'` \| `'rf'` \| `'crystal-oscillator'` \| `'power-regulator'` | Yes      |             |
| `confirmWrite`       | `boolean (optional)`                                                                                  | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: string;
  applied: boolean;
  blocked: boolean;
  rolled_back: boolean;
  placements: object[];
  operations: object[];
  apply_results: object[] (optional);
  issues: object[];
  summary: string;
  rollback_notes: string[];
  error: string (optional);
  decoupling_guidance: object (optional);
}
```

---

## `easyeda_workflow_layout_section`

**Profile:** `pro` | **Risk Level:** `medium`

> Compute and create a section rectangle + title sized from the real pin extents of the given already-placed components (or replace an existing rectangle/title pair). Reports overlap with other rectangles and page-size overflow as warnings; never resizes the page.

### Input Parameters

| Parameter                     | Type                     | Required | Description                                                                   |
| ----------------------------- | ------------------------ | -------- | ----------------------------------------------------------------------------- |
| `projectId`                   | `string`                 | Yes      |                                                                               |
| `mode`                        | `'preview'` \| `'apply'` | Yes      |                                                                               |
| `componentPrimitiveIds`       | `string[]`               | Yes      | Components belonging to this section — their pin extents define the box.      |
| `title`                       | `string`                 | Yes      |                                                                               |
| `margin`                      | `number`                 | Yes      | Padding between the component cluster and the box edge.                       |
| `componentPadding`            | `number`                 | Yes      | Per-component padding around its pins, approximating body extent beyond them. |
| `titleGap`                    | `number`                 | Yes      | Gap between the title and the box top edge.                                   |
| `titleFontSize`               | `number`                 | Yes      |                                                                               |
| `color`                       | `string`                 | Yes      |                                                                               |
| `replaceRectanglePrimitiveId` | `string (optional)`      | No       | An existing section rectangle to delete and replace with the newly-sized one. |
| `replaceTitlePrimitiveId`     | `string (optional)`      | No       | An existing section title to delete and replace with the repositioned one.    |
| `confirmWrite`                | `boolean (optional)`     | No       |                                                                               |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  applied: boolean;
  bounds: object (optional);
  overlapping_rectangles: object[];
  page_frame_warning: string (optional);
  rectangle_primitive_id: string (optional);
  title_primitive_id: string (optional);
  deleted_primitive_ids: string[];
  error: string (optional);
}
```

---

## `easyeda_workflow_led_blinker`

**Profile:** `pro` | **Risk Level:** `medium`

> Create a deterministic LED blinker workflow: a switch, current-limiting resistor, and indicator LED. Uses safe sheet-region planning, left-to-right layout, generic wire stubs, and optional post-write QA. Caller supplies resolved device items (confirmWrite required); simplest circuit for validating the MCP pipeline.

### Input Parameters

| Parameter         | Type                                                                                                                                                                | Required | Description |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------- |
| `projectId`       | `string`                                                                                                                                                            | Yes      |             |
| `mode`            | `'preview'` \| `'apply'`                                                                                                                                            | Yes      |             |
| `devices`         | `object`                                                                                                                                                            | Yes      |             |
| `anchor`          | `object (optional)`                                                                                                                                                 | No       |             |
| `preferredRegion` | `'upper-left'` \| `'upper-center'` \| `'upper-right'` \| `'center-left'` \| `'center'` \| `'center-right'` \| `'lower-left'` \| `'lower-center'` \| `'lower-right'` | Yes      |             |
| `margin`          | `number (optional)`                                                                                                                                                 | No       |             |
| `createNetPorts`  | `boolean`                                                                                                                                                           | Yes      |             |
| `createWireStubs` | `boolean`                                                                                                                                                           | Yes      |             |
| `refs`            | `object (optional)`                                                                                                                                                 | No       |             |
| `nets`            | `object (optional)`                                                                                                                                                 | No       |             |
| `values`          | `object (optional)`                                                                                                                                                 | No       |             |
| `pinMaps`         | `object (optional)`                                                                                                                                                 | No       |             |
| `runPostWriteQa`  | `boolean`                                                                                                                                                           | Yes      |             |
| `confirmWrite`    | `boolean (optional)`                                                                                                                                                | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: string;
  applied: boolean;
  blocked: boolean;
  rolled_back: boolean;
  placements: object[];
  operations: object[];
  apply_results: object[] (optional);
  issues: object[];
  summary: string;
  rollback_notes: string[];
  error: string (optional);
  safe_region: object;
  design: object;
  post_write_qa: object (optional);
}
```

---

## `easyeda_workflow_ne555_astable`

**Profile:** `pro` | **Risk Level:** `medium`

> Create a deterministic NE555 astable LED flasher workflow using safe sheet-region planning, component-level layout offsets, explicit pin-to-net connectivity, and optional post-write QA. Caller supplies already-resolved EasyEDA device items; this tool does not guess catalog parts (confirmWrite required).

### Input Parameters

| Parameter         | Type                                                                                                                                                                | Required | Description |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------- |
| `projectId`       | `string`                                                                                                                                                            | Yes      |             |
| `mode`            | `'preview'` \| `'apply'`                                                                                                                                            | Yes      |             |
| `devices`         | `object`                                                                                                                                                            | Yes      |             |
| `anchor`          | `object (optional)`                                                                                                                                                 | No       |             |
| `preferredRegion` | `'upper-left'` \| `'upper-center'` \| `'upper-right'` \| `'center-left'` \| `'center'` \| `'center-right'` \| `'lower-left'` \| `'lower-center'` \| `'lower-right'` | Yes      |             |
| `margin`          | `number (optional)`                                                                                                                                                 | No       |             |
| `createNetPorts`  | `boolean`                                                                                                                                                           | Yes      |             |
| `createWireStubs` | `boolean`                                                                                                                                                           | Yes      |             |
| `refs`            | `object (optional)`                                                                                                                                                 | No       |             |
| `nets`            | `object (optional)`                                                                                                                                                 | No       |             |
| `values`          | `object (optional)`                                                                                                                                                 | No       |             |
| `pinMaps`         | `object (optional)`                                                                                                                                                 | No       |             |
| `runPostWriteQa`  | `boolean`                                                                                                                                                           | Yes      |             |
| `confirmWrite`    | `boolean (optional)`                                                                                                                                                | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: string;
  applied: boolean;
  blocked: boolean;
  rolled_back: boolean;
  placements: object[];
  operations: object[];
  apply_results: object[] (optional);
  issues: object[];
  summary: string;
  rollback_notes: string[];
  error: string (optional);
  safe_region: object;
  design: object;
  post_write_qa: object (optional);
}
```

---

## `easyeda_workflow_place_block`

**Profile:** `pro` | **Risk Level:** `medium`

> Place a group of components, wire their pin-to-net connections (new and/or pre-existing components), and create net ports for block-external nets — all as a single atomic transaction with rollback on partial failure (confirmWrite required).

### Input Parameters

| Parameter            | Type                     | Required | Description |
| -------------------- | ------------------------ | -------- | ----------- |
| `projectId`          | `string`                 | Yes      |             |
| `mode`               | `'preview'` \| `'apply'` | Yes      |             |
| `anchor`             | `object`                 | Yes      |             |
| `spacing`            | `number (optional)`      | No       |             |
| `blockName`          | `string (optional)`      | No       |             |
| `components`         | `object[]`               | Yes      |             |
| `existingComponents` | `object[]`               | Yes      |             |
| `netPorts`           | `object[]`               | Yes      |             |
| `netPortAnchor`      | `object (optional)`      | No       |             |
| `wires`              | `object[]`               | Yes      |             |
| `confirmWrite`       | `boolean (optional)`     | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: string;
  applied: boolean;
  blocked: boolean;
  rolled_back: boolean;
  placements: object[];
  operations: object[];
  apply_results: object[] (optional);
  issues: object[];
  summary: string;
  rollback_notes: string[];
  error: string (optional);
}
```

---

## `easyeda_workflow_power_rail`

**Profile:** `pro` | **Risk Level:** `medium`

> Place a regulator and its supporting passives and wire them to input/output/ground nets in a single atomic transaction, instead of one primitive call per component. Caller supplies already-resolved device items and pin connections; this tool does not select parts (confirmWrite required).

### Input Parameters

| Parameter       | Type                     | Required | Description |
| --------------- | ------------------------ | -------- | ----------- |
| `projectId`     | `string`                 | Yes      |             |
| `mode`          | `'preview'` \| `'apply'` | Yes      |             |
| `anchor`        | `object`                 | Yes      |             |
| `spacing`       | `number (optional)`      | No       |             |
| `groundNetName` | `string`                 | Yes      |             |
| `inputNetName`  | `string`                 | Yes      |             |
| `outputNetName` | `string`                 | Yes      |             |
| `components`    | `object[]`               | Yes      |             |
| `verifyRail`    | `object (optional)`      | No       |             |
| `confirmWrite`  | `boolean (optional)`     | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: string;
  applied: boolean;
  blocked: boolean;
  rolled_back: boolean;
  placements: object[];
  operations: object[];
  apply_results: object[] (optional);
  issues: object[];
  summary: string;
  rollback_notes: string[];
  error: string (optional);
  verification: object (optional);
}
```

---

## `easyeda_workflow_rp2040_servo_module`

**Profile:** `pro` | **Risk Level:** `medium`

> Plan or apply an RP2040 servo-module scaffold: 56 BOM parts in seven visible rollback-backed sections with deterministic titles and completeness diagnostics. Exact pin-to-net wiring stays intentionally absent until later block netlists supply it (confirmWrite required).

### Input Parameters

| Parameter         | Type                                                                                                                                                                | Required | Description |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------- |
| `projectId`       | `string`                                                                                                                                                            | Yes      |             |
| `mode`            | `'preview'` \| `'apply'`                                                                                                                                            | Yes      |             |
| `devices`         | `object`                                                                                                                                                            | Yes      |             |
| `anchor`          | `object (optional)`                                                                                                                                                 | No       |             |
| `preferredRegion` | `'upper-left'` \| `'upper-center'` \| `'upper-right'` \| `'center-left'` \| `'center'` \| `'center-right'` \| `'lower-left'` \| `'lower-center'` \| `'lower-right'` | Yes      |             |
| `margin`          | `number (optional)`                                                                                                                                                 | No       |             |
| `confirmWrite`    | `boolean (optional)`                                                                                                                                                | No       |             |

### Output Format

Returns a JSON object matching the schema:

```ts
{
  success: boolean;
  project_id: string;
  transaction_id: string;
  mode: string;
  applied: boolean;
  blocked: boolean;
  rolled_back: boolean;
  placements: object[];
  operations: object[];
  apply_results: object[] (optional);
  issues: object[];
  summary: string;
  rollback_notes: string[];
  error: string (optional);
  safe_region: object;
  scaffold: object;
}
```

---
