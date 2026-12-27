# Changelog

## [1.34.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.34.1...easyeda-mcp-pro-v1.34.2) (2026-12-27)


### Bug Fixes

* stop returning blank or wrong canvas captures ([#1393](https://github.com/oaslananka/easyeda-mcp-pro/issues/1393)) ([fff91a6](https://github.com/oaslananka/easyeda-mcp-pro/commit/fff91a6b741609762365b0ffbd2f7ddfcfd8116a))

## [1.34.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.34.0...easyeda-mcp-pro-v1.34.1) (2026-12-26)


### Bug Fixes

* start the project MCP server from inside the repository ([#1388](https://github.com/oaslananka/easyeda-mcp-pro/issues/1388)) ([1ee14b4](https://github.com/oaslananka/easyeda-mcp-pro/commit/1ee14b4c29f87d7d028b76d6d824236e4b6bdf58))
* stop the local server when its client disconnects ([#1390](https://github.com/oaslananka/easyeda-mcp-pro/issues/1390)) ([763ff86](https://github.com/oaslananka/easyeda-mcp-pro/commit/763ff863588702c2257a42bf78941190ed9559b6))

## [1.34.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.33.0...easyeda-mcp-pro-v1.34.0) (2026-12-26)


### Features

* **cloud:** add Gemini to the AI app choices ([#1385](https://github.com/oaslananka/easyeda-mcp-pro/issues/1385)) ([1444149](https://github.com/oaslananka/easyeda-mcp-pro/commit/14441491f1180e2a6fe94f6bc6e931b60d04e303))
* **cloud:** connect hosted plans to a billing service ([#1379](https://github.com/oaslananka/easyeda-mcp-pro/issues/1379)) ([c68b53c](https://github.com/oaslananka/easyeda-mcp-pro/commit/c68b53c180c27f2de5093a3becef92c326b20269))
* **cloud:** let new accounts try a recorded sample board ([#1377](https://github.com/oaslananka/easyeda-mcp-pro/issues/1377)) ([f7c9ffe](https://github.com/oaslananka/easyeda-mcp-pro/commit/f7c9ffe7d90de31311f0373816ee239a0e08fd8f))
* **cloud:** let the Gemini app leave the project ID out ([#1384](https://github.com/oaslananka/easyeda-mcp-pro/issues/1384)) ([078e1da](https://github.com/oaslananka/easyeda-mcp-pro/commit/078e1dafff1e6235b1b6378af91f0d0bf1913db5))
* **cloud:** list 18 design checks for the Gemini app ([#1383](https://github.com/oaslananka/easyeda-mcp-pro/issues/1383)) ([43120cb](https://github.com/oaslananka/easyeda-mcp-pro/commit/43120cbee06e7c22a5f897b99cb0dd98a048c4b5))
* **cloud:** log the type and outcome of each MCP request ([#1366](https://github.com/oaslananka/easyeda-mcp-pro/issues/1366)) ([a27c8ae](https://github.com/oaslananka/easyeda-mcp-pro/commit/a27c8ae1ec22af397f1b07eb55729368408f2b58))
* **cloud:** make setup and permissions simple for everyday users ([#1380](https://github.com/oaslananka/easyeda-mcp-pro/issues/1380)) ([e2d75cc](https://github.com/oaslananka/easyeda-mcp-pro/commit/e2d75cc16d9dc842c04c3a3db2860ec9f41e755c))
* **cloud:** show a sample report on the public page ([#1378](https://github.com/oaslananka/easyeda-mcp-pro/issues/1378)) ([6eca5b1](https://github.com/oaslananka/easyeda-mcp-pro/commit/6eca5b1c2f6cb05a6f46120d06c196138ac44253))
* **erc:** warn about I2C lines without a pull-up resistor ([#1374](https://github.com/oaslananka/easyeda-mcp-pro/issues/1374)) ([e8f1547](https://github.com/oaslananka/easyeda-mcp-pro/commit/e8f15474b46ab610b88904479f8818c57009c6e3))


### Bug Fixes

* **bom:** keep parts of other schematics out of the BOM and ERC ([#1375](https://github.com/oaslananka/easyeda-mcp-pro/issues/1375)) ([ee627a2](https://github.com/oaslananka/easyeda-mcp-pro/commit/ee627a28c1ec0e588d54c818828e4b00a2233d89))
* **cloud:** answer the host health check when a trusted ingress is set ([4f680fa](https://github.com/oaslananka/easyeda-mcp-pro/commit/4f680fa2fedd46e4fa659ddada1b8edd26641d9e))
* **cloud:** ask for a new code when an editor was not remembered ([#1381](https://github.com/oaslananka/easyeda-mcp-pro/issues/1381)) ([48b332d](https://github.com/oaslananka/easyeda-mcp-pro/commit/48b332d5f0e736d30aae769d2360be86a5e6fb78))
* **cloud:** keep in-memory tool state separate per account ([#1371](https://github.com/oaslananka/easyeda-mcp-pro/issues/1371)) ([4f680fa](https://github.com/oaslananka/easyeda-mcp-pro/commit/4f680fa2fedd46e4fa659ddada1b8edd26641d9e))
* **cloud:** limit AI app requests per token behind shared addresses ([4f680fa](https://github.com/oaslananka/easyeda-mcp-pro/commit/4f680fa2fedd46e4fa659ddada1b8edd26641d9e))
* **cloud:** load the portal script unmodified and offer follow mode only where it works ([4f680fa](https://github.com/oaslananka/easyeda-mcp-pro/commit/4f680fa2fedd46e4fa659ddada1b8edd26641d9e))
* **cloud:** retry the consent choice after a dropped connection ([#1382](https://github.com/oaslananka/easyeda-mcp-pro/issues/1382)) ([f9757b2](https://github.com/oaslananka/easyeda-mcp-pro/commit/f9757b2856e27fa0a6a1b42e8965b26d9f885ce7))
* **cloud:** serve requests whose MCP session a restart forgot ([#1367](https://github.com/oaslananka/easyeda-mcp-pro/issues/1367)) ([afcb3db](https://github.com/oaslananka/easyeda-mcp-pro/commit/afcb3db18789e19483107fea6e4e593efc8d167e))
* **erc:** recognize signed supply names and shared buses ([#1373](https://github.com/oaslananka/easyeda-mcp-pro/issues/1373)) ([37e2629](https://github.com/oaslananka/easyeda-mcp-pro/commit/37e2629f08ef226563ea4dda09bbe3d6ee736797))
* **export:** render a 3D preview for boards with larger 3D models ([#1376](https://github.com/oaslananka/easyeda-mcp-pro/issues/1376)) ([3067ff6](https://github.com/oaslananka/easyeda-mcp-pro/commit/3067ff6fe9df4ea937df874cb557b12f528b0760))
* **extension:** name the objects and values in DRC violation messages ([4f680fa](https://github.com/oaslananka/easyeda-mcp-pro/commit/4f680fa2fedd46e4fa659ddada1b8edd26641d9e))
* **remote:** dispatch approved calls at the risk tier of their grant ([4f680fa](https://github.com/oaslananka/easyeda-mcp-pro/commit/4f680fa2fedd46e4fa659ddada1b8edd26641d9e))
* **tools:** publish pair fields as arrays instead of tuples ([#1364](https://github.com/oaslananka/easyeda-mcp-pro/issues/1364)) ([be41083](https://github.com/oaslananka/easyeda-mcp-pro/commit/be41083c588fb24a60c2d16f6b29605e00b97000))
* **tools:** publish tool schemas without a $schema dialect ([#1370](https://github.com/oaslananka/easyeda-mcp-pro/issues/1370)) ([973669a](https://github.com/oaslananka/easyeda-mcp-pro/commit/973669a9487df44deb66f0357fcd32b6283e5fbe))

## [1.33.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.32.0...easyeda-mcp-pro-v1.33.0) (2026-12-24)


### Features

* **cloud:** deploy without a release by having hosts pull the image ([#1347](https://github.com/oaslananka/easyeda-mcp-pro/issues/1347)) ([65ec8fa](https://github.com/oaslananka/easyeda-mcp-pro/commit/65ec8fab116cb9b05a827c0c13c4c113db4a1a4f))
* **cloud:** open public sign-up, add app packages and use the project icon ([#1351](https://github.com/oaslananka/easyeda-mcp-pro/issues/1351)) ([484a673](https://github.com/oaslananka/easyeda-mcp-pro/commit/484a673ce18e577c0aa92d341b670c9a10662e20))
* **cloud:** use the project logo as the browser icon ([#1348](https://github.com/oaslananka/easyeda-mcp-pro/issues/1348)) ([199a955](https://github.com/oaslananka/easyeda-mcp-pro/commit/199a9557b52e28f6be2346de44122ecad680ec83))


### Bug Fixes

* **claude-plugin:** drop the manifest field the directory refuses ([#1353](https://github.com/oaslananka/easyeda-mcp-pro/issues/1353)) ([55ceac8](https://github.com/oaslananka/easyeda-mcp-pro/commit/55ceac82f8a4f2f1ee9c719b3e18f35f5e08aa0b))
* **claude-plugin:** pass the directory name and server rules ([#1352](https://github.com/oaslananka/easyeda-mcp-pro/issues/1352)) ([9b35a23](https://github.com/oaslananka/easyeda-mcp-pro/commit/9b35a238fe2a5abf0f4b6d76b42b1d40a215a65d))
* **cloud:** accept Gemini's signing keys from Google's static host ([#1361](https://github.com/oaslananka/easyeda-mcp-pro/issues/1361)) ([04f5289](https://github.com/oaslananka/easyeda-mcp-pro/commit/04f52897a1ce03b0719ef0906641c5cb5f0031d1))
* **cloud:** delete pre-upgrade database backups after 30 days ([#1359](https://github.com/oaslananka/easyeda-mcp-pro/issues/1359)) ([34a29ef](https://github.com/oaslananka/easyeda-mcp-pro/commit/34a29ef4b27ed9959dc79f95c1588f11e5b9cf4b))
* **cloud:** follow an activated document without waiting for a heartbeat ([#1360](https://github.com/oaslananka/easyeda-mcp-pro/issues/1360)) ([5413f5e](https://github.com/oaslananka/easyeda-mcp-pro/commit/5413f5e4fa9da4f87f733cd75d372a1f465c983f))
* **cloud:** make permissions, admin and phone layout usable ([#1350](https://github.com/oaslananka/easyeda-mcp-pro/issues/1350)) ([3084529](https://github.com/oaslananka/easyeda-mcp-pro/commit/30845292dff130381d899184f3543927c6a490e8))
* **cloud:** make the schematic to PCB flow possible in the core profile ([#1358](https://github.com/oaslananka/easyeda-mcp-pro/issues/1358)) ([38da5b6](https://github.com/oaslananka/easyeda-mcp-pro/commit/38da5b60ebd1080fbb780b490ba2a16d2543b935))
* **cloud:** stop repeated EasyEDA approvals for granted permissions ([#1356](https://github.com/oaslananka/easyeda-mcp-pro/issues/1356)) ([4d530be](https://github.com/oaslananka/easyeda-mcp-pro/commit/4d530be243eebfbdcf8604ed01eeda72610cc597))
* **cloud:** turn supplier lookups off in the Hosted service ([#1354](https://github.com/oaslananka/easyeda-mcp-pro/issues/1354)) ([c0bc952](https://github.com/oaslananka/easyeda-mcp-pro/commit/c0bc952fafc9467e250becf3e8d53370ba7ae300))
* **extension:** name every release in the Marketplace changelog ([#1355](https://github.com/oaslananka/easyeda-mcp-pro/issues/1355)) ([5e3a9d4](https://github.com/oaslananka/easyeda-mcp-pro/commit/5e3a9d41f6903b7b05eaf6eb0085488662cc78ff)), refs [#1341](https://github.com/oaslananka/easyeda-mcp-pro/issues/1341)
* **extension:** reconnect a dead Cloud socket from a throttled editor tab ([#1357](https://github.com/oaslananka/easyeda-mcp-pro/issues/1357)) ([b002b44](https://github.com/oaslananka/easyeda-mcp-pro/commit/b002b4437232af7fcbaa4120a28bcc3f5b6f0ac3))
* **tools:** let strict PCB tools accept the target document guard ([#1362](https://github.com/oaslananka/easyeda-mcp-pro/issues/1362)) ([3e0cb24](https://github.com/oaslananka/easyeda-mcp-pro/commit/3e0cb248e2453e72331087ab26ddf0928f84ecd3))

## [1.32.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.31.0...easyeda-mcp-pro-v1.32.0) (2026-12-24)


### Features

* **cloud:** add owner-only admin console and account suspension ([#1338](https://github.com/oaslananka/easyeda-mcp-pro/issues/1338)) ([45bfa3c](https://github.com/oaslananka/easyeda-mcp-pro/commit/45bfa3cc83dd1d9dd22688e03c9154059c93bbea))
* **cloud:** make Editors the workspace home and surface account deletion ([#1337](https://github.com/oaslananka/easyeda-mcp-pro/issues/1337)) ([56ab01d](https://github.com/oaslananka/easyeda-mcp-pro/commit/56ab01d072abc53a780844bdbeb46aef74d4b5e7))

## [1.31.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.30.3...easyeda-mcp-pro-v1.31.0) (2026-12-23)


### Features

* **pcb:** add constraint-driven placement planning for the focused PCB ([#1335](https://github.com/oaslananka/easyeda-mcp-pro/issues/1335)) ([ef005bf](https://github.com/oaslananka/easyeda-mcp-pro/commit/ef005bf8043827e76671b09557c5eec92812448a))


### Bug Fixes

* **remote:** scope /remote/audit to the calling owner in hosted mode ([#1339](https://github.com/oaslananka/easyeda-mcp-pro/issues/1339)) ([bf55ae6](https://github.com/oaslananka/easyeda-mcp-pro/commit/bf55ae67ab797d38a1690f981564e8c3aeb48a08))

## [1.30.3](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.30.2...easyeda-mcp-pro-v1.30.3) (2026-12-21)


### Bug Fixes

* **ci:** update Alpine BusyBox security pins to 1.37.0-r35 ([#1325](https://github.com/oaslananka/easyeda-mcp-pro/issues/1325)) ([a0e8457](https://github.com/oaslananka/easyeda-mcp-pro/commit/a0e84573f0037ed903627e73466c48e3a19db9c0))
* **docs:** restore VitePress page assets ([#1332](https://github.com/oaslananka/easyeda-mcp-pro/issues/1332)) ([5cedc98](https://github.com/oaslananka/easyeda-mcp-pro/commit/5cedc98c509cc6f96d2d9ced5db738a7f4a122d9))

## [1.30.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.30.1...easyeda-mcp-pro-v1.30.2) (2026-12-16)


### Bug Fixes

* **ci:** restore container builds and reconcile 1.30.1 readiness ([#1291](https://github.com/oaslananka/easyeda-mcp-pro/issues/1291)) ([a07acef](https://github.com/oaslananka/easyeda-mcp-pro/commit/a07acef9a99a0f9ce49c052bd84cc0f5d9f3a40e))

## [1.30.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.30.0...easyeda-mcp-pro-v1.30.1) (2026-12-16)


### Bug Fixes

* **cloud:** implement OpenAI publisher domain challenge without weakening OAuth ([#1289](https://github.com/oaslananka/easyeda-mcp-pro/issues/1289)) ([e1bd892](https://github.com/oaslananka/easyeda-mcp-pro/commit/e1bd8923c8c080997a92874f2a95e3b775dbe333))

## [1.30.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.29.1...easyeda-mcp-pro-v1.30.0) (2026-12-16)


### Features

* **cloud:** add verified self-service account deletion ([#1284](https://github.com/oaslananka/easyeda-mcp-pro/issues/1284)) ([c60b75a](https://github.com/oaslananka/easyeda-mcp-pro/commit/c60b75a5375a0476c3cad25137cc2cf796d56c91))

## [1.29.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.29.0...easyeda-mcp-pro-v1.29.1) (2026-12-16)


### Bug Fixes

* declare MCP tool effects and isolate artifact delivery ([#1280](https://github.com/oaslananka/easyeda-mcp-pro/issues/1280)) ([eaf5328](https://github.com/oaslananka/easyeda-mcp-pro/commit/eaf53282c5d81108acd4d97762df1fd0e270a32e))
* **exports:** confine exclusive artifact creation ([#1282](https://github.com/oaslananka/easyeda-mcp-pro/issues/1282)) ([56589c2](https://github.com/oaslananka/easyeda-mcp-pro/commit/56589c2b6489223cee037a4caf957a976cacd2e1))

## [1.29.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.28.0...easyeda-mcp-pro-v1.29.0) (2026-12-16)


### Features

* **cloud:** follow active editor with scoped native approvals ([#1277](https://github.com/oaslananka/easyeda-mcp-pro/issues/1277)) ([095d558](https://github.com/oaslananka/easyeda-mcp-pro/commit/095d5583b3bb153abcd2d2f053803a679e8d172b))

## [1.28.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.27.0...easyeda-mcp-pro-v1.28.0) (2026-12-16)


### Features

* **cloud:** modern editor workspace, Hosted MCP usage and Marketplace readiness ([#1276](https://github.com/oaslananka/easyeda-mcp-pro/issues/1276)) ([d7d0817](https://github.com/oaslananka/easyeda-mcp-pro/commit/d7d08172ddde8e086bd25364ccff576f113fdceb))


### Bug Fixes

* **cloud:** conform public agent manifests and canonical content negotiation ([#1274](https://github.com/oaslananka/easyeda-mcp-pro/issues/1274)) ([8bd7d52](https://github.com/oaslananka/easyeda-mcp-pro/commit/8bd7d5227529d3ea4f90019623a2d495cdf969b4))

## [1.27.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.26.4...easyeda-mcp-pro-v1.27.0) (2026-12-16)


### Features

* **cloud:** agent discovery and premium user-first dark workspace ([#1272](https://github.com/oaslananka/easyeda-mcp-pro/issues/1272)) ([693e1b7](https://github.com/oaslananka/easyeda-mcp-pro/commit/693e1b783516bdceb1a0ecd5e833a0f5817511b6))

## [1.26.4](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.26.3...easyeda-mcp-pro-v1.26.4) (2026-12-15)


### Bug Fixes

* **cloud:** correct continuous consent language in signed-in workspace ([#1268](https://github.com/oaslananka/easyeda-mcp-pro/issues/1268)) ([3594087](https://github.com/oaslananka/easyeda-mcp-pro/commit/3594087b50dd31842654227b482fadf8fb32c744))

## [1.26.3](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.26.2...easyeda-mcp-pro-v1.26.3) (2026-12-15)


### Bug Fixes

* **cloud:** portable authorization rollback guard ([#1267](https://github.com/oaslananka/easyeda-mcp-pro/issues/1267)) ([1484cba](https://github.com/oaslananka/easyeda-mcp-pro/commit/1484cba3acefc6082535b56e321875e1c99bc236))
* **cloud:** preserve authorized workflow across reconnects ([#1264](https://github.com/oaslananka/easyeda-mcp-pro/issues/1264)) ([1d7ce78](https://github.com/oaslananka/easyeda-mcp-pro/commit/1d7ce787b237100a086b34996fff91d905abc32e))

## [1.26.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.26.1...easyeda-mcp-pro-v1.26.2) (2026-12-14)


### Bug Fixes

* **cloud:** distinguish same-name editor connections ([#1259](https://github.com/oaslananka/easyeda-mcp-pro/issues/1259)) ([0eb644c](https://github.com/oaslananka/easyeda-mcp-pro/commit/0eb644c668e6cdcfdbd70119dd6d6f53ca5eda4e))

## [1.26.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.26.0...easyeda-mcp-pro-v1.26.1) (2026-12-14)


### Bug Fixes

* **extension:** preserve partial title block updates ([#1255](https://github.com/oaslananka/easyeda-mcp-pro/issues/1255)) ([d10b116](https://github.com/oaslananka/easyeda-mcp-pro/commit/d10b1161fbe007f2669409d861c48172145ec984))

## [1.26.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.25.0...easyeda-mcp-pro-v1.26.0) (2026-12-14)


### Features

* **export:** add one-folder fabrication package for JLCPCB ([#1243](https://github.com/oaslananka/easyeda-mcp-pro/issues/1243)) ([c825285](https://github.com/oaslananka/easyeda-mcp-pro/commit/c825285466e192c0d21c5041ffc9d6036b0bfc6c))
* **pcb:** add board outline and cutouts from a DXF file ([#1245](https://github.com/oaslananka/easyeda-mcp-pro/issues/1245)) ([219775e](https://github.com/oaslananka/easyeda-mcp-pro/commit/219775e674de130ba9d416f9ffb09ed1357b5449))
* **pcb:** add read-only placement context for the focused PCB ([#1246](https://github.com/oaslananka/easyeda-mcp-pro/issues/1246)) ([93d980f](https://github.com/oaslananka/easyeda-mcp-pro/commit/93d980f59d445dca45ee3ac1af92e0ce40570b2a))


### Bug Fixes

* verify native PCB fabrication BOM and circular outline bounds ([#1248](https://github.com/oaslananka/easyeda-mcp-pro/issues/1248)) ([d29f16a](https://github.com/oaslananka/easyeda-mcp-pro/commit/d29f16a7a7c571c098ca033f89fe259cb765c4c9))

## [1.25.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.24.8...easyeda-mcp-pro-v1.25.0) (2026-12-06)


### Features

* **cloud:** streamline onboarding and workspace presentation ([#1228](https://github.com/oaslananka/easyeda-mcp-pro/issues/1228)) ([bc13bb7](https://github.com/oaslananka/easyeda-mcp-pro/commit/bc13bb7c202c9f54557d38f7cc395806b03f263f))

## [1.24.8](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.24.7...easyeda-mcp-pro-v1.24.8) (2026-12-05)


### Bug Fixes

* **bridge:** support EasyEDA Pro 4.1.126 ([#1237](https://github.com/oaslananka/easyeda-mcp-pro/issues/1237)) ([3709dab](https://github.com/oaslananka/easyeda-mcp-pro/commit/3709dabb29b512a193f7c28875295cf7a8e590f4))
* **security:** pin patched Alpine BusyBox packages ([#1234](https://github.com/oaslananka/easyeda-mcp-pro/issues/1234)) ([64a47b0](https://github.com/oaslananka/easyeda-mcp-pro/commit/64a47b08547ac7dbdd6f9030d63fa77a296708b9))

## [1.24.7](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.24.6...easyeda-mcp-pro-v1.24.7) (2026-12-02)


### Bug Fixes

* **pcb:** reject stale zone preview net and layer evidence ([#1225](https://github.com/oaslananka/easyeda-mcp-pro/issues/1225)) ([21ef53c](https://github.com/oaslananka/easyeda-mcp-pro/commit/21ef53cfd816e5325bed3ef9ef31d7115222e55b))
* **schematic-model:** stabilize connectivity identities across reorder ([#1232](https://github.com/oaslananka/easyeda-mcp-pro/issues/1232)) ([f035336](https://github.com/oaslananka/easyeda-mcp-pro/commit/f03533669e58238fcce89dc299dec1d72dd0da92))
* **schematic:** allow least-privilege autofix previews ([#1218](https://github.com/oaslananka/easyeda-mcp-pro/issues/1218)) ([42464c7](https://github.com/oaslananka/easyeda-mcp-pro/commit/42464c742e109f8d38a93d8b65235626b8d47a83)), closes [#1217](https://github.com/oaslananka/easyeda-mcp-pro/issues/1217)
* **schematic:** refuse layout moves with incomplete occupancy ([#1222](https://github.com/oaslananka/easyeda-mcp-pro/issues/1222)) ([f0550a0](https://github.com/oaslananka/easyeda-mcp-pro/commit/f0550a0b38f3b672a6ee2ebda410e5b0897259c5))
* **schematic:** reject ambiguous fingerprint pin endpoints ([#1215](https://github.com/oaslananka/easyeda-mcp-pro/issues/1215)) ([3001a08](https://github.com/oaslananka/easyeda-mcp-pro/commit/3001a08ea0e661f82e2c225f1481f4ec328aabe5))
* **schematic:** validate native frame and projected autofix geometry ([#1220](https://github.com/oaslananka/easyeda-mcp-pro/issues/1220)) ([aaa1bfc](https://github.com/oaslananka/easyeda-mcp-pro/commit/aaa1bfc700b23f2a96fe4a7c3d92751e151c25c4)), closes [#1219](https://github.com/oaslananka/easyeda-mcp-pro/issues/1219)
* **schematic:** verify autofix movement and preserve native attributes ([#1224](https://github.com/oaslananka/easyeda-mcp-pro/issues/1224)) ([89d844c](https://github.com/oaslananka/easyeda-mcp-pro/commit/89d844c5e03ea39a56a2f9927f4072d571110c9a))
* **security:** update pinned Alpine OpenSSL to 3.5.10-r0 ([#1230](https://github.com/oaslananka/easyeda-mcp-pro/issues/1230)) ([ea08f8a](https://github.com/oaslananka/easyeda-mcp-pro/commit/ea08f8a0b2941fd078fa90b9faa60be1af71180f))

## [1.24.6](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.24.5...easyeda-mcp-pro-v1.24.6) (2026-11-29)


### Bug Fixes

* allow read-only schematic connectivity fingerprints ([#1212](https://github.com/oaslananka/easyeda-mcp-pro/issues/1212)) ([d4a3f69](https://github.com/oaslananka/easyeda-mcp-pro/commit/d4a3f690590fb2326619d6d022467273ddf1fa30))
* retain native no-connect pin evidence in live fingerprints ([#1209](https://github.com/oaslananka/easyeda-mcp-pro/issues/1209)) ([8bf2944](https://github.com/oaslananka/easyeda-mcp-pro/commit/8bf2944bfa2bf15208da3940a077289296a9b4f4))

## [1.24.5](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.24.4...easyeda-mcp-pro-v1.24.5) (2026-11-28)


### Bug Fixes

* **schematic:** preserve standalone delete refusal guidance ([#1204](https://github.com/oaslananka/easyeda-mcp-pro/issues/1204)) ([161d76d](https://github.com/oaslananka/easyeda-mcp-pro/commit/161d76d64e73805699b3ab2d1cdc20a9e32f2317))
* **schematic:** provide safe standalone delete recovery guidance ([#1206](https://github.com/oaslananka/easyeda-mcp-pro/issues/1206)) ([12953c2](https://github.com/oaslananka/easyeda-mcp-pro/commit/12953c23cdbb61aecb589eb9ecec885144bc3114))

## [1.24.4](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.24.3...easyeda-mcp-pro-v1.24.4) (2026-11-28)


### Bug Fixes

* **cloud:** isolate hosted ingress client rate limits ([#1197](https://github.com/oaslananka/easyeda-mcp-pro/issues/1197)) ([54cad61](https://github.com/oaslananka/easyeda-mcp-pro/commit/54cad61c42a22fa8cdaba45f13f05c36fa5a511b))

## [1.24.3](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.24.2...easyeda-mcp-pro-v1.24.3) (2026-11-28)


### Bug Fixes

* **ci:** track the pinned Node Alpine image in Renovate ([#1195](https://github.com/oaslananka/easyeda-mcp-pro/issues/1195)) ([6f4b5cb](https://github.com/oaslananka/easyeda-mcp-pro/commit/6f4b5cb9db99693e7b2bebc3834f99c71ce0489d))

## [1.24.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.24.1...easyeda-mcp-pro-v1.24.2) (2026-11-27)


### Bug Fixes

* **deps:** update HTTP transport and brace expansion ([#1188](https://github.com/oaslananka/easyeda-mcp-pro/issues/1188)) ([2a08ee1](https://github.com/oaslananka/easyeda-mcp-pro/commit/2a08ee168bd0f15c8300339cd886a99ce5055919))

## [1.24.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.24.0...easyeda-mcp-pro-v1.24.1) (2026-11-27)


### Bug Fixes

* **deps:** update stable security and transport dependencies ([#1182](https://github.com/oaslananka/easyeda-mcp-pro/issues/1182)) ([e60e897](https://github.com/oaslananka/easyeda-mcp-pro/commit/e60e897cc88292dba32fd838aa39a8f045784cc3))

## [1.24.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.23.1...easyeda-mcp-pro-v1.24.0) (2026-11-27)


### Features

* **extension:** add opt-in public message-bus RPC with per-call confirmation and bounded payloads ([#1177](https://github.com/oaslananka/easyeda-mcp-pro/issues/1177)) ([a16069a](https://github.com/oaslananka/easyeda-mcp-pro/commit/a16069a1a9c8e652d2f884991431e9e6491f42c1))
* **pcb:** create a rectangular board outline in the pro profile ([#1178](https://github.com/oaslananka/easyeda-mcp-pro/issues/1178)) ([cc25be7](https://github.com/oaslananka/easyeda-mcp-pro/commit/cc25be774071b19cad3751a3dbc7a447ed1860c6))


### Bug Fixes

* **bridge:** report the owning server version when following another local bridge ([#1179](https://github.com/oaslananka/easyeda-mcp-pro/issues/1179)) ([a85fde2](https://github.com/oaslananka/easyeda-mcp-pro/commit/a85fde2db2be11dd7df0473d4e10e424ab172702))

## [1.23.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.23.0...easyeda-mcp-pro-v1.23.1) (2026-11-27)


### Bug Fixes

* **board:** measure native curved outline paths faithfully ([#1174](https://github.com/oaslananka/easyeda-mcp-pro/issues/1174)) ([345d8b3](https://github.com/oaslananka/easyeda-mcp-pro/commit/345d8b3732b2b1928f53d1f0df9b7773575b2796))

## [1.23.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.22.0...easyeda-mcp-pro-v1.23.0) (2026-11-27)


### Features

* **pcb:** correlate declared ESD return via evidence ([#1170](https://github.com/oaslananka/easyeda-mcp-pro/issues/1170)) ([69e1657](https://github.com/oaslananka/easyeda-mcp-pro/commit/69e16577965f33bb4e54d73375259cd6e0eedbd5)), closes [#842](https://github.com/oaslananka/easyeda-mcp-pro/issues/842)

## [1.22.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.21.0...easyeda-mcp-pro-v1.22.0) (2026-11-27)


### Features

* **pcb:** review declared crystal support network ([#1167](https://github.com/oaslananka/easyeda-mcp-pro/issues/1167)) ([f8ad19d](https://github.com/oaslananka/easyeda-mcp-pro/commit/f8ad19df4af99fe39ca7a30e35e507d531aee313)), closes [#842](https://github.com/oaslananka/easyeda-mcp-pro/issues/842)

## [1.21.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.20.0...easyeda-mcp-pro-v1.21.0) (2026-11-27)


### Features

* **pcb:** correlate declared return pads with filled contour evidence ([#1164](https://github.com/oaslananka/easyeda-mcp-pro/issues/1164)) ([a09b2f9](https://github.com/oaslananka/easyeda-mcp-pro/commit/a09b2f972b7af7fffac0eb280014a74aaaa9b089)), closes [#842](https://github.com/oaslananka/easyeda-mcp-pro/issues/842)
* **pcb:** group declared switching loop path evidence ([#1162](https://github.com/oaslananka/easyeda-mcp-pro/issues/1162)) ([2889905](https://github.com/oaslananka/easyeda-mcp-pro/commit/28899057f0c4dff2dbd9966ddf9163a5ba3f453d)), closes [#842](https://github.com/oaslananka/easyeda-mcp-pro/issues/842)

## [1.20.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.19.1...easyeda-mcp-pro-v1.20.0) (2026-11-27)


### Features

* **export:** add design file export (IPC-2581C, IPC-D-356A, PCB info, test points, PADS, schematic SVG) ([#1145](https://github.com/oaslananka/easyeda-mcp-pro/issues/1145)) ([579ebfe](https://github.com/oaslananka/easyeda-mcp-pro/commit/579ebfeffacf9f136b5475a5778938d2a8d9f930))
* **pcb:** correlate local Gerber and IPC export geometry ([#1149](https://github.com/oaslananka/easyeda-mcp-pro/issues/1149)) ([b98e38d](https://github.com/oaslananka/easyeda-mcp-pro/commit/b98e38de184da56469b4eedbc962d5d260655a24))
* **pcb:** expose bounded native via adjacency evidence ([#1152](https://github.com/oaslananka/easyeda-mcp-pro/issues/1152)) ([c038362](https://github.com/oaslananka/easyeda-mcp-pro/commit/c038362ba27a0e60bdcd6b56c1a0c9d0aac69a65))
* **pcb:** group centre-only decoupling line evidence ([#1153](https://github.com/oaslananka/easyeda-mcp-pro/issues/1153)) ([8381f16](https://github.com/oaslananka/easyeda-mcp-pro/commit/8381f16d25fbe276e9e0d4c64bf045009cc0d6e4))
* **pcb:** observe native pad-associated route chains ([#1147](https://github.com/oaslananka/easyeda-mcp-pro/issues/1147)) ([4bfc2d6](https://github.com/oaslananka/easyeda-mcp-pro/commit/4bfc2d65375e06c8ddddab14b067672b314add29))
* **pcb:** prioritize source-bound placement review actions ([#1151](https://github.com/oaslananka/easyeda-mcp-pro/issues/1151)) ([8975635](https://github.com/oaslananka/easyeda-mcp-pro/commit/897563558d4d60c9aea92ae0a9ca0a5bdaaefc55))
* **pcb:** report native via type metadata on request ([#1158](https://github.com/oaslananka/easyeda-mcp-pro/issues/1158)) ([71606d5](https://github.com/oaslananka/easyeda-mcp-pro/commit/71606d54abd3b4d0fe9c2f61b9cee0c4a6cf072d))
* **pcb:** review selected via and filled contour overlap ([#1159](https://github.com/oaslananka/easyeda-mcp-pro/issues/1159)) ([ddaef63](https://github.com/oaslananka/easyeda-mcp-pro/commit/ddaef63f3a87a30f907b5cae540d940e76a58c20)), closes [#842](https://github.com/oaslananka/easyeda-mcp-pro/issues/842)
* **pcb:** review source-bound selected line width ([#1154](https://github.com/oaslananka/easyeda-mcp-pro/issues/1154)) ([edd2f19](https://github.com/oaslananka/easyeda-mcp-pro/commit/edd2f19f9b6b1fca3ddd6883ca12a73c1bed8388))
* **pcb:** review source-declared sensitive line spacing ([#1157](https://github.com/oaslananka/easyeda-mcp-pro/issues/1157)) ([0acad45](https://github.com/oaslananka/easyeda-mcp-pro/commit/0acad4502d1b2b3bbf1a1f4f7b94a85efab1311b))
* **pcb:** review source-linked filled copper pad annulus candidates ([#1155](https://github.com/oaslananka/easyeda-mcp-pro/issues/1155)) ([119463b](https://github.com/oaslananka/easyeda-mcp-pro/commit/119463be008358eaaf82217218d1899495c1872c))
* **pcb:** summarize observed line paths in placement priorities ([#1156](https://github.com/oaslananka/easyeda-mcp-pro/issues/1156)) ([b3ba1f1](https://github.com/oaslananka/easyeda-mcp-pro/commit/b3ba1f1f82d0c6dcbaf9694a2df182f343f99969))


### Bug Fixes

* **export:** accept EasyEDA's native PADS archive in pads_layout validation ([#1148](https://github.com/oaslananka/easyeda-mcp-pro/issues/1148)) ([e77cd7e](https://github.com/oaslananka/easyeda-mcp-pro/commit/e77cd7e4bd94fa87b06fe561b5144617d0df734c))
* **pcb:** preserve unique pins on multi-pad connectors ([#1150](https://github.com/oaslananka/easyeda-mcp-pro/issues/1150)) ([552d3e5](https://github.com/oaslananka/easyeda-mcp-pro/commit/552d3e51ecbb6baaf21120672c47deada941d975))

## [1.19.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.19.0...easyeda-mcp-pro-v1.19.1) (2026-11-25)


### Bug Fixes

* **cloud:** confirm previous device trust is cleared before switching ([#1143](https://github.com/oaslananka/easyeda-mcp-pro/issues/1143)) ([baee57a](https://github.com/oaslananka/easyeda-mcp-pro/commit/baee57a2a79763ed3118700810eef584929c5784))

## [1.19.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.18.3...easyeda-mcp-pro-v1.19.0) (2026-11-24)


### Features

* **pcb:** render scoped native 3D geometry previews ([#1138](https://github.com/oaslananka/easyeda-mcp-pro/issues/1138)) ([cbbda5e](https://github.com/oaslananka/easyeda-mcp-pro/commit/cbbda5e2418c1ac59b74be47cfbd0ae2201b0e9d))

## [1.18.3](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.18.2...easyeda-mcp-pro-v1.18.3) (2026-11-24)


### Bug Fixes

* **cloud:** forget remembered trust on explicit Local selection after failed startup ([#1134](https://github.com/oaslananka/easyeda-mcp-pro/issues/1134)) ([ae310cb](https://github.com/oaslananka/easyeda-mcp-pro/commit/ae310cbd9536374bce2c60ea3b608ec42de52f02))

## [1.18.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.18.1...easyeda-mcp-pro-v1.18.2) (2026-11-24)


### Bug Fixes

* **pcb:** expose unverified autoroute persistence and recovery guidance ([#1128](https://github.com/oaslananka/easyeda-mcp-pro/issues/1128)) ([9891faf](https://github.com/oaslananka/easyeda-mcp-pro/commit/9891faf01b27ddeb393a63d60e4cded1a677fcd6))

## [1.18.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.18.0...easyeda-mcp-pro-v1.18.1) (2026-11-24)


### Bug Fixes

* **pcb:** bind autoroute to the verified native project and PCB ([#1122](https://github.com/oaslananka/easyeda-mcp-pro/issues/1122)) ([e48e909](https://github.com/oaslananka/easyeda-mcp-pro/commit/e48e909f2adbea2a4b31eadc25175cbeaaacb2ac))
* **schematic:** verify batch drawing create ownership before rollback ([#1125](https://github.com/oaslananka/easyeda-mcp-pro/issues/1125)) ([06219bd](https://github.com/oaslananka/easyeda-mcp-pro/commit/06219bd993512eacf7c618ddafc74ab58d1f7f11))

## [1.18.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.17.0...easyeda-mcp-pro-v1.18.0) (2026-11-24)


### Features

* **schematic:** deliver verified isolated Ground deletion and rollback ([#1102](https://github.com/oaslananka/easyeda-mcp-pro/issues/1102)) ([c94e551](https://github.com/oaslananka/easyeda-mcp-pro/commit/c94e5511e322a64ac2af9c088d253635105edbe1))
* tools for an unattended design cycle (activate, create, import from schematic, 3D export) ([#1106](https://github.com/oaslananka/easyeda-mcp-pro/issues/1106)) ([6ccc2d7](https://github.com/oaslananka/easyeda-mcp-pro/commit/6ccc2d7c6bbb51fd157458f28e01e5e010c18147))
* **ui:** modernize cloud portal, project review app, and docs design ([#1111](https://github.com/oaslananka/easyeda-mcp-pro/issues/1111)) ([3aac7dd](https://github.com/oaslananka/easyeda-mcp-pro/commit/3aac7dd4155780abe590894672354ccb340e1743))


### Bug Fixes

* **bridge:** preserve selected local editor ownership ([#1116](https://github.com/oaslananka/easyeda-mcp-pro/issues/1116)) ([db65d2e](https://github.com/oaslananka/easyeda-mcp-pro/commit/db65d2e2438caf12b7daa67d8afcf7929ac25773))
* **cloud:** match first question to selected EasyEDA design ([#1114](https://github.com/oaslananka/easyeda-mcp-pro/issues/1114)) ([2348653](https://github.com/oaslananka/easyeda-mcp-pro/commit/2348653bd56d859a9ef216107504458428f4c8b6))
* **cloud:** prevent stale-ready guidance when connection checks fail ([#1113](https://github.com/oaslananka/easyeda-mcp-pro/issues/1113)) ([01484df](https://github.com/oaslananka/easyeda-mcp-pro/commit/01484dffcfa58b792f935d40403e462aa0474bdb))
* **cloud:** reverify focused design when owner returns to workspace ([#1115](https://github.com/oaslananka/easyeda-mcp-pro/issues/1115)) ([c1e72c8](https://github.com/oaslananka/easyeda-mcp-pro/commit/c1e72c87ec4bb99bdbdae752d9595f560d78fbb7))
* **export:** bind netlist generation to native project identity ([#1117](https://github.com/oaslananka/easyeda-mcp-pro/issues/1117)) ([3728603](https://github.com/oaslananka/easyeda-mcp-pro/commit/3728603141761bf75e91f9010f06e35838feaf85))
* **extension:** recognize EasyEDA Pro 4.x PCB tabs in project open/close ([#1105](https://github.com/oaslananka/easyeda-mcp-pro/issues/1105)) ([a687f08](https://github.com/oaslananka/easyeda-mcp-pro/commit/a687f086f1c32976c0cc50ccd88bb55b6fe11159))
* **pcb:** let autoroute pre-flight route with unknown checks and wait for the router ([#1104](https://github.com/oaslananka/easyeda-mcp-pro/issues/1104)) ([d5e7ccc](https://github.com/oaslananka/easyeda-mcp-pro/commit/d5e7ccc0ab26480590cc5d2da6858b669ad2fc25))
* **schematic:** classify native part IDs in transaction inventories ([#1119](https://github.com/oaslananka/easyeda-mcp-pro/issues/1119)) ([80d5886](https://github.com/oaslananka/easyeda-mcp-pro/commit/80d588649eef5e6e08f3441438fbf0b8b5a2cdc9))
* **schematic:** reject unowned component creation and rollback ([#1112](https://github.com/oaslananka/easyeda-mcp-pro/issues/1112)) ([b8872f1](https://github.com/oaslananka/easyeda-mcp-pro/commit/b8872f15f3a8c97c9a3b012d2c108ffc2c2c48d9))
* **schematic:** verify component absence before drawing deletion ([#1118](https://github.com/oaslananka/easyeda-mcp-pro/issues/1118)) ([e8a3204](https://github.com/oaslananka/easyeda-mcp-pro/commit/e8a32044a18aa9f1d5c779c196eb4906c687e2dc))
* **security:** bound relay deadlines and avoid sensitive operational logs ([#1108](https://github.com/oaslananka/easyeda-mcp-pro/issues/1108)) ([494fb89](https://github.com/oaslananka/easyeda-mcp-pro/commit/494fb8963c1b902f11f5b0b97d9dcf8703ef1462))
* **security:** close relay timer alert and stabilize bridge CI ([#1109](https://github.com/oaslananka/easyeda-mcp-pro/issues/1109)) ([0aebbc2](https://github.com/oaslananka/easyeda-mcp-pro/commit/0aebbc2c246d32be74abc4fb33accde7ab271665))

## [1.17.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.16.1...easyeda-mcp-pro-v1.17.0) (2026-11-20)


### Features

* **cloud:** guide first-time MCP connection ([#1092](https://github.com/oaslananka/easyeda-mcp-pro/issues/1092)) ([fdd8007](https://github.com/oaslananka/easyeda-mcp-pro/commit/fdd8007caacd0daaa36870ec20d0ba2ab9a5cbd4))


### Bug Fixes

* **cloud:** clarify client authorization and offline reconnect ([#1093](https://github.com/oaslananka/easyeda-mcp-pro/issues/1093)) ([c0ee639](https://github.com/oaslananka/easyeda-mcp-pro/commit/c0ee63918921f1682a7e52e10856012f29704511))
* **cloud:** guide owners when a selected editor session is replaced ([#1100](https://github.com/oaslananka/easyeda-mcp-pro/issues/1100)) ([547db00](https://github.com/oaslananka/easyeda-mcp-pro/commit/547db00a89349f8577b1ccf4eaac709ca2fafd42))
* **cloud:** guide returning owners to the current connection step ([#1101](https://github.com/oaslananka/easyeda-mcp-pro/issues/1101)) ([d31a76c](https://github.com/oaslananka/easyeda-mcp-pro/commit/d31a76c2051c83171cd064eeb8af68070c7ac7d4))
* **cloud:** improve pairing setup and README badge layout ([#1088](https://github.com/oaslananka/easyeda-mcp-pro/issues/1088)) ([5dfee84](https://github.com/oaslananka/easyeda-mcp-pro/commit/5dfee84483e2176de033b50f74e98e3853127f04))
* **cloud:** refresh OAuth permissions when returning to workspace ([#1091](https://github.com/oaslananka/easyeda-mcp-pro/issues/1091)) ([38459ed](https://github.com/oaslananka/easyeda-mcp-pro/commit/38459ed5e7356784270305cd52f76491e67d9d63))
* **cloud:** restore browser MCP OAuth access for trusted origins ([#1094](https://github.com/oaslananka/easyeda-mcp-pro/issues/1094)) ([f928c3e](https://github.com/oaslananka/easyeda-mcp-pro/commit/f928c3e05c0cdb5d4538d163c2aca413cd027a2d))
* **extension:** compact packaged manifest without changing metadata ([#1095](https://github.com/oaslananka/easyeda-mcp-pro/issues/1095)) ([46ffdaa](https://github.com/oaslananka/easyeda-mcp-pro/commit/46ffdaaa9dde04fa70874d28f01547771851c525))
* **mcp:** support export approval errors in strict clients ([#1090](https://github.com/oaslananka/easyeda-mcp-pro/issues/1090)) ([beacdbc](https://github.com/oaslananka/easyeda-mcp-pro/commit/beacdbc1693da0e38b66d3ef575edae8e5523ec1))
* **schematic:** recognize verified multi-unit BOM identity ([#1096](https://github.com/oaslananka/easyeda-mcp-pro/issues/1096)) ([f407309](https://github.com/oaslananka/easyeda-mcp-pro/commit/f407309f94a62c535fa3df00d53ad7384837e8d9))
* **security:** require write authorization for transaction locks ([#1098](https://github.com/oaslananka/easyeda-mcp-pro/issues/1098)) ([ffeb7c5](https://github.com/oaslananka/easyeda-mcp-pro/commit/ffeb7c5e8c79e37b3febccacb3dcf97441a2defc))

## [1.16.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.16.0...easyeda-mcp-pro-v1.16.1) (2026-11-19)


### Bug Fixes

* **cloud:** deliver BOM exports inline with scoped authorization ([#1085](https://github.com/oaslananka/easyeda-mcp-pro/issues/1085)) ([4d4a464](https://github.com/oaslananka/easyeda-mcp-pro/commit/4d4a4645d3bc851b6e2dcbad113546ef368ef8e4))
* **cloud:** reject foreign project IDs before MCP dispatch ([#1086](https://github.com/oaslananka/easyeda-mcp-pro/issues/1086)) ([6067401](https://github.com/oaslananka/easyeda-mcp-pro/commit/60674016e48e570b3fff196f600fc94e14e80614))
* **cloud:** renew expiring relay sessions and show accurate device readiness ([#1083](https://github.com/oaslananka/easyeda-mcp-pro/issues/1083)) ([d285e18](https://github.com/oaslananka/easyeda-mcp-pro/commit/d285e186b9f59c6c4c25ba2d75c3b974fd39f7c7))

## [1.16.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.15.6...easyeda-mcp-pro-v1.16.0) (2026-11-19)


### Features

* **cloud:** implement opt-in hosted OAuth and native MCP relay ([#849](https://github.com/oaslananka/easyeda-mcp-pro/issues/849)) ([#1057](https://github.com/oaslananka/easyeda-mcp-pro/issues/1057)) ([a2d635b](https://github.com/oaslananka/easyeda-mcp-pro/commit/a2d635b60fd3eed26a1091cd95adc1a785accfba))
* **ui:** improve accessibility, feedback states, and toast notifications ([#1068](https://github.com/oaslananka/easyeda-mcp-pro/issues/1068)) ([d5d82e0](https://github.com/oaslananka/easyeda-mcp-pro/commit/d5d82e0fcd98f397ce5a86f775c21d519abe07a3))


### Bug Fixes

* **bridge:** fail closed on unverified source-text removal ([#1076](https://github.com/oaslananka/easyeda-mcp-pro/issues/1076)) ([bc7fe65](https://github.com/oaslananka/easyeda-mcp-pro/commit/bc7fe65db78d0e9622cebc9b818f2e16eca4c9c2))
* **cloud:** avoid false relay timeout after Web editor suspension ([#1079](https://github.com/oaslananka/easyeda-mcp-pro/issues/1079)) ([9f5227b](https://github.com/oaslananka/easyeda-mcp-pro/commit/9f5227bce23d27bf6fe2c35e54be66c59ab8001e))
* **cloud:** remember approved device pairing across editor restarts ([#1077](https://github.com/oaslananka/easyeda-mcp-pro/issues/1077)) ([2d1d801](https://github.com/oaslananka/easyeda-mcp-pro/commit/2d1d8017ffba197dc1f9e118fbc70dd1f927e80c))
* **extension:** clarify native approval expiry window ([#1071](https://github.com/oaslananka/easyeda-mcp-pro/issues/1071)) ([ecf96c5](https://github.com/oaslananka/easyeda-mcp-pro/commit/ecf96c54b73f17c7246538d8532dd0dbe285f87a))
* **onboarding:** make first connection clear and report setup failures ([#1075](https://github.com/oaslananka/easyeda-mcp-pro/issues/1075)) ([dccb5ac](https://github.com/oaslananka/easyeda-mcp-pro/commit/dccb5ac6750f42d224134c02e0b0afc5cdc90991))
* **release:** align measured extension archive size with v1.16.0 ([#1080](https://github.com/oaslananka/easyeda-mcp-pro/issues/1080)) ([2cc540c](https://github.com/oaslananka/easyeda-mcp-pro/commit/2cc540c1cb1f40fc53f17c268509db0a137908d0))
* **schematic:** enable verified single-text deletion on EasyEDA Pro 4.1.105 ([#1081](https://github.com/oaslananka/easyeda-mcp-pro/issues/1081)) ([82385a4](https://github.com/oaslananka/easyeda-mcp-pro/commit/82385a46fb60c63adb30402a9518928168dba3d6))
* **security:** resolve audit vulnerabilities in remote gateway, bridge, and tool scopes ([#1070](https://github.com/oaslananka/easyeda-mcp-pro/issues/1070)) ([1d737dd](https://github.com/oaslananka/easyeda-mcp-pro/commit/1d737dd5c1d6155c6e524fec357507a896e0403a))
* **windows,security:** restore native bridge and harden picomatch ([#1072](https://github.com/oaslananka/easyeda-mcp-pro/issues/1072)) ([b769d53](https://github.com/oaslananka/easyeda-mcp-pro/commit/b769d537e89c783bbed6f45061c444eb16d4df70))

## [1.15.6](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.15.5...easyeda-mcp-pro-v1.15.6) (2026-11-15)


### Bug Fixes

* **bom:** verify multi-unit identity and physical quantities ([#1062](https://github.com/oaslananka/easyeda-mcp-pro/issues/1062)) ([047c74a](https://github.com/oaslananka/easyeda-mcp-pro/commit/047c74a69c74f15b779094c27c10ab57ce51a46b))
* **bridge:** fail closed on unverified schematic saves ([#1061](https://github.com/oaslananka/easyeda-mcp-pro/issues/1061)) ([43fe487](https://github.com/oaslananka/easyeda-mcp-pro/commit/43fe4872daad0f515697d6558b7ad403422cf123))

## [1.15.5](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.15.4...easyeda-mcp-pro-v1.15.5) (2026-11-13)


### Bug Fixes

* **cloud:** prepare persistent data and Doppler main deployment ([#850](https://github.com/oaslananka/easyeda-mcp-pro/issues/850)) ([f9a7286](https://github.com/oaslananka/easyeda-mcp-pro/commit/f9a728625c89a18e138867fba63add400e385076))

## [1.15.4](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.15.3...easyeda-mcp-pro-v1.15.4) (2026-11-13)


### Bug Fixes

* **deps:** update Node 24 LTS runtime and compatible security patches ([#650](https://github.com/oaslananka/easyeda-mcp-pro/issues/650)) ([#1053](https://github.com/oaslananka/easyeda-mcp-pro/issues/1053)) ([5058b8f](https://github.com/oaslananka/easyeda-mcp-pro/commit/5058b8fb080fa5524003cae1840fdf845bfa63cc))

## [1.15.3](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.15.2...easyeda-mcp-pro-v1.15.3) (2026-11-13)


### Bug Fixes

* **pcb:** prevent partial differential-pair samples from looking like full coverage ([#841](https://github.com/oaslananka/easyeda-mcp-pro/issues/841)) ([#1051](https://github.com/oaslananka/easyeda-mcp-pro/issues/1051)) ([3e0156b](https://github.com/oaslananka/easyeda-mcp-pro/commit/3e0156b08f92aade7aeca3fdb93efc3bbc60d2f8))

## [1.15.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.15.1...easyeda-mcp-pro-v1.15.2) (2026-11-13)


### Bug Fixes

* **erc:** complete datasheet review acceptance without false green ([#844](https://github.com/oaslananka/easyeda-mcp-pro/issues/844)) ([#1049](https://github.com/oaslananka/easyeda-mcp-pro/issues/1049)) ([b14793b](https://github.com/oaslananka/easyeda-mcp-pro/commit/b14793b15a2cd848189b96fcd8b00d64579a951e))

## [1.15.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.15.0...easyeda-mcp-pro-v1.15.1) (2026-11-13)


### Bug Fixes

* **manufacturing:** complete source-bound production QA review ([#846](https://github.com/oaslananka/easyeda-mcp-pro/issues/846)) ([#1047](https://github.com/oaslananka/easyeda-mcp-pro/issues/1047)) ([6dfb890](https://github.com/oaslananka/easyeda-mcp-pro/commit/6dfb890d0a96af6758535704e10df49e5d718fcb))

## [1.15.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.14.0...easyeda-mcp-pro-v1.15.0) (2026-11-12)


### Features

* **project:** safe EasyEDA project lifecycle tools ([#1013](https://github.com/oaslananka/easyeda-mcp-pro/issues/1013)) ([9cf61e3](https://github.com/oaslananka/easyeda-mcp-pro/commit/9cf61e3cce0f1dbf73fc72569619ec4cdad0fe71))


### Bug Fixes

* **pcb:** bind native zone preview to owning project ([#1043](https://github.com/oaslananka/easyeda-mcp-pro/issues/1043)) ([c8081ac](https://github.com/oaslananka/easyeda-mcp-pro/commit/c8081ac49bed45ce87184118e389d4e4c10ab8de))
* **pcb:** make native zone preview report measured capabilities ([#1040](https://github.com/oaslananka/easyeda-mcp-pro/issues/1040)) ([18d3c98](https://github.com/oaslananka/easyeda-mcp-pro/commit/18d3c9861dbf564b17f13a626e58b1506139886d))
* **pcb:** recheck zone-preview focus after native reads ([f076920](https://github.com/oaslananka/easyeda-mcp-pro/commit/f0769200251ed8ae2b78301171c7e83d630b359f))
* **pcb:** reject unverified native runtime in zone preview ([#1044](https://github.com/oaslananka/easyeda-mcp-pro/issues/1044)) ([f561f36](https://github.com/oaslananka/easyeda-mcp-pro/commit/f561f36eff42d014f30f7eea951c4590643cecc1))
* **pcb:** validate focused board identity in native zone preview ([#1042](https://github.com/oaslananka/easyeda-mcp-pro/issues/1042)) ([015b7e7](https://github.com/oaslananka/easyeda-mcp-pro/commit/015b7e7b2a65f33746ca932d13b3dae5d754cba7))

## [1.14.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.13.1...easyeda-mcp-pro-v1.14.0) (2026-11-12)


### Features

* **erc:** review declared datasheet rules on live schematic ([#987](https://github.com/oaslananka/easyeda-mcp-pro/issues/987)) ([6d2c726](https://github.com/oaslananka/easyeda-mcp-pro/commit/6d2c7265fd2918717b5ec74245b585ad0de052c8))
* **pcb:** add fail-closed extension host reservation client ([#1026](https://github.com/oaslananka/easyeda-mcp-pro/issues/1026)) ([f7eaecc](https://github.com/oaslananka/easyeda-mcp-pro/commit/f7eaeccaa0beb8f5b97b0bcc2b38a85baa634398))
* **pcb:** expose read-only native copper pour associations ([#1011](https://github.com/oaslananka/easyeda-mcp-pro/issues/1011)) ([8984f78](https://github.com/oaslananka/easyeda-mcp-pro/commit/8984f78e41b20c4d3c260c197fb79311f31ce68d))
* **pcb:** guard internal Bridge host reservation handshake ([#1025](https://github.com/oaslananka/easyeda-mcp-pro/issues/1025)) ([6deab28](https://github.com/oaslananka/easyeda-mcp-pro/commit/6deab28e781e42c9ccd7e7d2da3e10c668a2c9fb))
* **pcb:** inspect live prerequisites during native zone preview ([#1016](https://github.com/oaslananka/easyeda-mcp-pro/issues/1016)) ([274a663](https://github.com/oaslananka/easyeda-mcp-pro/commit/274a663b75e1762c82f7959137267cd8404c080d))
* **pcb:** stage crash-retained host-wide native writer lease ([#1024](https://github.com/oaslananka/easyeda-mcp-pro/issues/1024)) ([f38fa66](https://github.com/oaslananka/easyeda-mcp-pro/commit/f38fa66158e3ee43eac08e8a3067fc6154308994))
* **pcb:** stage guarded native zone creation candidate ([#1015](https://github.com/oaslananka/easyeda-mcp-pro/issues/1015)) ([a3e32da](https://github.com/oaslananka/easyeda-mcp-pro/commit/a3e32dafa230cfc818c489f8afda97d2f0de5b9a))
* **schematic:** expose declared device subparts without design writes ([#998](https://github.com/oaslananka/easyeda-mcp-pro/issues/998)) ([f31a3b3](https://github.com/oaslananka/easyeda-mcp-pro/commit/f31a3b3b4dc315786cd1573f9ece3633bc15e528))


### Bug Fixes

* **bom:** avoid false LCSC validation without supplier evidence ([#1000](https://github.com/oaslananka/easyeda-mcp-pro/issues/1000)) ([a276d35](https://github.com/oaslananka/easyeda-mcp-pro/commit/a276d35e0d4173a5ede5bc1ba20835bdac81bdd5))
* **bom:** prevent multi-unit parts from doubling purchase quantity ([#999](https://github.com/oaslananka/easyeda-mcp-pro/issues/999)) ([327dd18](https://github.com/oaslananka/easyeda-mcp-pro/commit/327dd1865d698f410e9c2024ee0d9d50c5d026d2))
* **dfm:** do not infer drilled holes from zero native diameters ([#990](https://github.com/oaslananka/easyeda-mcp-pro/issues/990)) ([02d4653](https://github.com/oaslananka/easyeda-mcp-pro/commit/02d46539ba9b231a39ee8009c6febc5e8277440d))
* **dfm:** do not treat zero board dimensions as within factory limits ([#989](https://github.com/oaslananka/easyeda-mcp-pro/issues/989)) ([1a2c449](https://github.com/oaslananka/easyeda-mcp-pro/commit/1a2c44911e03670a417826dcf88012dff8249798))
* **dfm:** reject impossible zero-millimetre factory limits ([#994](https://github.com/oaslananka/easyeda-mcp-pro/issues/994)) ([406fd49](https://github.com/oaslananka/easyeda-mcp-pro/commit/406fd4971d35363d634ca311f51bd161c4fba6b4))
* **erc:** scope duplicate native component identities ([#986](https://github.com/oaslananka/easyeda-mcp-pro/issues/986)) ([d502d70](https://github.com/oaslananka/easyeda-mcp-pro/commit/d502d708126fc616338f7dc519a3c1e7de4a81d7))
* **extension:** identify contradictory pending zone markers before recovery ([#1038](https://github.com/oaslananka/easyeda-mcp-pro/issues/1038)) ([85ceb14](https://github.com/oaslananka/easyeda-mcp-pro/commit/85ceb14bdb98023c56f68a4a1c97010205b602c4))
* **extension:** make packages reproducible across Windows and Linux ([#1010](https://github.com/oaslananka/easyeda-mcp-pro/issues/1010)) ([301fffa](https://github.com/oaslananka/easyeda-mcp-pro/commit/301fffa03b60403a961b6b1806dc2289febc6830))
* **manufacturing:** flag signed copper-edge violations ([#1004](https://github.com/oaslananka/easyeda-mcp-pro/issues/1004)) ([7ca1607](https://github.com/oaslananka/easyeda-mcp-pro/commit/7ca160718bf169ed08c55a8f6e7e71baeb7edaa4))
* **pcb:** confirm native mutators and flag stale zone telemetry ([#1023](https://github.com/oaslananka/easyeda-mcp-pro/issues/1023)) ([0dede3c](https://github.com/oaslananka/easyeda-mcp-pro/commit/0dede3c2a957082d260164906242dce6c1ea96db))
* **pcb:** diagnose native zone readback without exposing project data ([#1032](https://github.com/oaslananka/easyeda-mcp-pro/issues/1032)) ([b533c10](https://github.com/oaslananka/easyeda-mcp-pro/commit/b533c1060093a4992b8cba9b73dc452bd0f89592))
* **pcb:** explain recovery after uncertain copper rebuild ([#480](https://github.com/oaslananka/easyeda-mcp-pro/issues/480)) ([d446633](https://github.com/oaslananka/easyeda-mcp-pro/commit/d446633506500d8a14d0c9fb75031060346944d5))
* **pcb:** expose native zone safety gates in bridge status ([#1022](https://github.com/oaslananka/easyeda-mcp-pro/issues/1022)) ([a036111](https://github.com/oaslananka/easyeda-mcp-pro/commit/a0361119343a3df3aa97bd27f8d7b02d067449cf))
* **pcb:** preserve copper baseline for safe zone recovery ([#1020](https://github.com/oaslananka/easyeda-mcp-pro/issues/1020)) ([524dc7b](https://github.com/oaslananka/easyeda-mcp-pro/commit/524dc7b219aea4f5f0d05881d5be4347a2a7150f))
* **pcb:** preserve native zone write quarantine after reconnect ([#1018](https://github.com/oaslananka/easyeda-mcp-pro/issues/1018)) ([d394b8e](https://github.com/oaslananka/easyeda-mcp-pro/commit/d394b8e2b533bac4f3c14fd5380b4d8665adb062))
* **pcb:** prevent zero board extents from passing validation ([#992](https://github.com/oaslananka/easyeda-mcp-pro/issues/992)) ([84e40ae](https://github.com/oaslananka/easyeda-mcp-pro/commit/84e40ae365d17609e6c08ff0ae439614419fe0a8))
* **pcb:** reject case-colliding testpoint net inventories ([#993](https://github.com/oaslananka/easyeda-mcp-pro/issues/993)) ([8451248](https://github.com/oaslananka/easyeda-mcp-pro/commit/8451248423efa09e401c020cf4947da0f5a01865))
* **pcb:** reject contour-only copper rebuild results ([#1012](https://github.com/oaslananka/easyeda-mcp-pro/issues/1012)) ([755adb6](https://github.com/oaslananka/easyeda-mcp-pro/commit/755adb679a0b6f56596cb4545038059ca1187430))
* **pcb:** reject orphan Poured evidence during native recovery ([#1034](https://github.com/oaslananka/easyeda-mcp-pro/issues/1034)) ([197a561](https://github.com/oaslananka/easyeda-mcp-pro/commit/197a56150150ef677163bc491df038e3239f371d))
* **pcb:** reject reused Poured IDs in post-write reconciliation ([#1036](https://github.com/oaslananka/easyeda-mcp-pro/issues/1036)) ([b8935a2](https://github.com/oaslananka/easyeda-mcp-pro/commit/b8935a2bb117a5677bfe932e1e745cb271658bd8))
* **pcb:** reject shared native Poured identity in recovery evidence ([#1035](https://github.com/oaslananka/easyeda-mcp-pro/issues/1035)) ([0f6e4ce](https://github.com/oaslananka/easyeda-mcp-pro/commit/0f6e4cec4599ffcef418d6929f4b2a4c2b7f9df0))
* **pcb:** reject shared Poured identity before copper rebuild ([#1037](https://github.com/oaslananka/easyeda-mcp-pro/issues/1037)) ([7dba5ad](https://github.com/oaslananka/easyeda-mcp-pro/commit/7dba5ad45dccee21bdad1f4aca805a82e949bc09))
* **pcb:** report host writer lease and prevent redundant pending fence ([#1030](https://github.com/oaslananka/easyeda-mcp-pro/issues/1030)) ([864dbc4](https://github.com/oaslananka/easyeda-mcp-pro/commit/864dbc463fbaf839753257db665cbe45791d80a2))
* **pcb:** report safe read-only pending zone recovery state ([#1029](https://github.com/oaslananka/easyeda-mcp-pro/issues/1029)) ([0f412ee](https://github.com/oaslananka/easyeda-mcp-pro/commit/0f412eed0d5a59185394452074ed9264b8e3e94a))
* **pcb:** require explicit coordinator before native zone mutation ([#1021](https://github.com/oaslananka/easyeda-mcp-pro/issues/1021)) ([76b89d9](https://github.com/oaslananka/easyeda-mcp-pro/commit/76b89d99880814bfcdec509f15fa32ac177abd3e))
* **pcb:** require verified host client for native zone candidate ([#1027](https://github.com/oaslananka/easyeda-mcp-pro/issues/1027)) ([ecba904](https://github.com/oaslananka/easyeda-mcp-pro/commit/ecba9046d4ac7700a24a8e5e989041bb86108359))
* **pcb:** retain recovery quarantine after native zone reservation ([#1033](https://github.com/oaslananka/easyeda-mcp-pro/issues/1033)) ([f9b029e](https://github.com/oaslananka/easyeda-mcp-pro/commit/f9b029e9a518364f3c8405c252b29230ff2a6c15))
* **pcb:** serialize native zone reservations with extension storage ([#1019](https://github.com/oaslananka/easyeda-mcp-pro/issues/1019)) ([86c4c78](https://github.com/oaslananka/easyeda-mcp-pro/commit/86c4c78c871a8e3e9c402b9b795905439321faab))
* **pcb:** verify exact board focus and zone containment ([#1014](https://github.com/oaslananka/easyeda-mcp-pro/issues/1014)) ([8268032](https://github.com/oaslananka/easyeda-mcp-pro/commit/82680327ad028b193a1b8d06ad9af2c0944e4f7f))
* **pcb:** verify native Pour-to-Poured associations before accepting copper ([#1028](https://github.com/oaslananka/easyeda-mcp-pro/issues/1028)) ([f6cea9d](https://github.com/oaslananka/easyeda-mcp-pro/commit/f6cea9dfb39b6f8e85cf835380597c83b3c806de))
* **qa:** prevent production review pass when warnings remain ([#991](https://github.com/oaslananka/easyeda-mcp-pro/issues/991)) ([425c4d7](https://github.com/oaslananka/easyeda-mcp-pro/commit/425c4d701146175de36bd93341f65295c91911c9))
* **schematic:** block unverified orientation in native fallback ([#996](https://github.com/oaslananka/easyeda-mcp-pro/issues/996)) ([8279f7d](https://github.com/oaslananka/easyeda-mcp-pro/commit/8279f7d7ee08c2831046c98ffb01a28f00626c9a))
* **schematic:** enable verified native multi-unit placement ([#1001](https://github.com/oaslananka/easyeda-mcp-pro/issues/1001)) ([3f2d3c6](https://github.com/oaslananka/easyeda-mcp-pro/commit/3f2d3c611b8b4b181409e594a52ed0f2214e55ff))
* **schematic:** fail closed on unverified multi-unit previews ([#997](https://github.com/oaslananka/easyeda-mcp-pro/issues/997)) ([80b4118](https://github.com/oaslananka/easyeda-mcp-pro/commit/80b4118d26f6e39262262aa5013a56e597acd645))
* **schematic:** refuse unsafe net marker relocation ([#984](https://github.com/oaslananka/easyeda-mcp-pro/issues/984)) ([e98ac15](https://github.com/oaslananka/easyeda-mcp-pro/commit/e98ac159c75acd7e8a8fdb8aa8fb2f44dad34ea0))
* **schematic:** reject moves with stale native wire inventory ([#945](https://github.com/oaslananka/easyeda-mcp-pro/issues/945)) ([b56e71b](https://github.com/oaslananka/easyeda-mcp-pro/commit/b56e71b06ee56be83abcb0a95902673da20ac396))
* **schematic:** reject unconfirmed PCB import requests ([#1002](https://github.com/oaslananka/easyeda-mcp-pro/issues/1002)) ([82eb61b](https://github.com/oaslananka/easyeda-mcp-pro/commit/82eb61bcf0fba0512c0a52fa0562d8917290cd52))
* **schematic:** verify native wire snapshots and precise pin contact ([#945](https://github.com/oaslananka/easyeda-mcp-pro/issues/945)) ([042c900](https://github.com/oaslananka/easyeda-mcp-pro/commit/042c90076fd864cef9ab2801c8a93e690210e9a2))
* **schematic:** verify project before PCB sync request ([#1003](https://github.com/oaslananka/easyeda-mcp-pro/issues/1003)) ([41bb401](https://github.com/oaslananka/easyeda-mcp-pro/commit/41bb40100a011e97010e41134f60b74f9892ab2a))

## [1.13.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.13.0...easyeda-mcp-pro-v1.13.1) (2026-11-09)


### Bug Fixes

* **pcb:** disclose unscreened native copper strokes ([#981](https://github.com/oaslananka/easyeda-mcp-pro/issues/981)) ([d3c827f](https://github.com/oaslananka/easyeda-mcp-pro/commit/d3c827f47ce419b2377ca388918ae2f4523ae8b3))
* **pcb:** report native stroke-to-fill boundary candidates ([#983](https://github.com/oaslananka/easyeda-mcp-pro/issues/983)) ([502db49](https://github.com/oaslananka/easyeda-mcp-pro/commit/502db493b57dec772189528b6d06c913eb9fe9fd))

## [1.13.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.12.0...easyeda-mcp-pro-v1.13.0) (2026-11-09)


### Features

* **pcb:** add bounded read-only native pad contact evidence ([#966](https://github.com/oaslananka/easyeda-mcp-pro/issues/966)) ([ac7cfbc](https://github.com/oaslananka/easyeda-mcp-pro/commit/ac7cfbca918bdae0a4ec2576347bc10da39ba827))
* **pcb:** surface bounded native pad endpoint-chain candidates ([#963](https://github.com/oaslananka/easyeda-mcp-pro/issues/963)) ([52a5789](https://github.com/oaslananka/easyeda-mcp-pro/commit/52a5789b59b88b2d61fca05fd2b6b913adf65ac6))


### Bug Fixes

* **bridge:** reject invalid schematic component coordinates ([#971](https://github.com/oaslananka/easyeda-mcp-pro/issues/971)) ([a89d3a8](https://github.com/oaslananka/easyeda-mcp-pro/commit/a89d3a8e4320bcfba09aae433c0edad1e7e70bc6))
* **bridge:** withhold unverified schematic rotation and mirror edits ([#973](https://github.com/oaslananka/easyeda-mcp-pro/issues/973)) ([c0bd1e3](https://github.com/oaslananka/easyeda-mcp-pro/commit/c0bd1e3cdadb7ac1d9b6d2c904039fd9c829a9cb))
* **erc:** reject malformed datasheet expected-net identities ([#976](https://github.com/oaslananka/easyeda-mcp-pro/issues/976)) ([e2cfd79](https://github.com/oaslananka/easyeda-mcp-pro/commit/e2cfd791f922106a4041a6f80538105ede4240d6))
* **pcb:** fail closed on wrong-net routed-pad evidence ([#967](https://github.com/oaslananka/easyeda-mcp-pro/issues/967)) ([fa08710](https://github.com/oaslananka/easyeda-mcp-pro/commit/fa0871081abb08c09155ea0eebb906dab9347c21))
* **pcb:** reject ambiguous cross-component pad identities ([#968](https://github.com/oaslananka/easyeda-mcp-pro/issues/968)) ([cc608c0](https://github.com/oaslananka/easyeda-mcp-pro/commit/cc608c01794699b700428f3d92a23300f36ea6b1))
* **pcb:** reject reused native pad association identities ([#975](https://github.com/oaslananka/easyeda-mcp-pro/issues/975)) ([563edb8](https://github.com/oaslananka/easyeda-mcp-pro/commit/563edb8e7bc04f3e1c749a9a9f99be8792ccec0a))

## [1.12.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.11.2...easyeda-mcp-pro-v1.12.0) (2026-11-08)


### Features

* **pcb:** add source-bound native pad evidence to placement review ([#959](https://github.com/oaslananka/easyeda-mcp-pro/issues/959)) ([d52ba9a](https://github.com/oaslananka/easyeda-mcp-pro/commit/d52ba9acb80547396bd3ee9382e3697484203479))

## [1.11.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.11.1...easyeda-mcp-pro-v1.11.2) (2026-11-08)


### Bug Fixes

* **bridge:** identify focused PCB on document mismatch ([#957](https://github.com/oaslananka/easyeda-mcp-pro/issues/957)) ([a2b03fa](https://github.com/oaslananka/easyeda-mcp-pro/commit/a2b03fab0eca8e60faa4ee96005f685904ed7776))

## [1.11.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.11.0...easyeda-mcp-pro-v1.11.1) (2026-11-08)


### Bug Fixes

* **api:** expand reviewed read-only getters with typed focus errors ([#951](https://github.com/oaslananka/easyeda-mcp-pro/issues/951)) ([c591e5b](https://github.com/oaslananka/easyeda-mcp-pro/commit/c591e5bc78b9216877029e437fe226ccdef59546))
* **bridge:** guard writes by expected focused document UUID ([#947](https://github.com/oaslananka/easyeda-mcp-pro/issues/947)) ([6b31cf6](https://github.com/oaslananka/easyeda-mcp-pro/commit/6b31cf606114a63ee19e6e8bba1924c8eb1baa24))
* **bridge:** verify focused document name and fail closed on stale identity ([#949](https://github.com/oaslananka/easyeda-mcp-pro/issues/949)) ([fa69d86](https://github.com/oaslananka/easyeda-mcp-pro/commit/fa69d86ee4ad89a40765bb014f682313dbd9dfd5))
* **schematic:** block component moves touching wire segments ([#953](https://github.com/oaslananka/easyeda-mcp-pro/issues/953)) ([c81529d](https://github.com/oaslananka/easyeda-mcp-pro/commit/c81529d7eee9874b46d779f0a66bbac0cf915d29))
* **schematic:** fail closed on unverified native coordinate fallbacks ([#955](https://github.com/oaslananka/easyeda-mcp-pro/issues/955)) ([a4576b9](https://github.com/oaslananka/easyeda-mcp-pro/commit/a4576b9765ceee890cfdcd0ca95d583dad855d97)), partially mitigates [#945](https://github.com/oaslananka/easyeda-mcp-pro/issues/945)
* **schematic:** refuse unsafe connected-component moves before mutation ([#950](https://github.com/oaslananka/easyeda-mcp-pro/issues/950)) ([8a3d0eb](https://github.com/oaslananka/easyeda-mcp-pro/commit/8a3d0ebd7a1fc1d72208695bc54e5b4fb3d2e366))

## [1.11.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.10.2...easyeda-mcp-pro-v1.11.0) (2026-11-07)


### Features

* **dfm:** compare source-bound trace width and copper gap limits ([#941](https://github.com/oaslananka/easyeda-mcp-pro/issues/941)) ([fc020ce](https://github.com/oaslananka/easyeda-mcp-pro/commit/fc020ce01ad1d3f12e083958e5bdcaf075ecc7b4))
* **pcb:** screen native copper/pad center candidates without electrical sign-off ([#918](https://github.com/oaslananka/easyeda-mcp-pro/issues/918)) ([a7aa49b](https://github.com/oaslananka/easyeda-mcp-pro/commit/a7aa49bd3fe14ac837525e929e9dcfa10d00182b))


### Bug Fixes

* **api:** add audited read tool and compact native results ([#937](https://github.com/oaslananka/easyeda-mcp-pro/issues/937)) ([fcb69c8](https://github.com/oaslananka/easyeda-mcp-pro/commit/fcb69c8c0eb5dd3ed76d4c712bc3615de898412b))
* **canvas:** reconcile zoom viewport units with requested center ([#938](https://github.com/oaslananka/easyeda-mcp-pro/issues/938)) ([45859c6](https://github.com/oaslananka/easyeda-mcp-pro/commit/45859c6236870b57e26e774f415b22c05bbfe6fc))
* **drc:** avoid exposing opaque native netlist details ([#932](https://github.com/oaslananka/easyeda-mcp-pro/issues/932)) ([6fe6eff](https://github.com/oaslananka/easyeda-mcp-pro/commit/6fe6eff7f41aa35196b633efc275019dab954552))
* **pcb:** classify missing stackup and real via drills correctly ([#934](https://github.com/oaslananka/easyeda-mcp-pro/issues/934)) ([57bd007](https://github.com/oaslananka/easyeda-mcp-pro/commit/57bd007dd3210bdbe7f08fa9872e2981ab769982))
* **pcb:** distinguish native copper cutout from outside-boundary pad centers ([#921](https://github.com/oaslananka/easyeda-mcp-pro/issues/921)) ([db27612](https://github.com/oaslananka/easyeda-mcp-pro/commit/db2761252e289ea408a26cfac9c26bb829c3d032))
* **pcb:** flag different-net contact in differential-pair review ([#939](https://github.com/oaslananka/easyeda-mcp-pro/issues/939)) ([81bca9b](https://github.com/oaslananka/easyeda-mcp-pro/commit/81bca9b5771d802b161c7079aa058386b5642f5f))
* **pcb:** inspect closed nonrectangular outlines in zone preflight ([#936](https://github.com/oaslananka/easyeda-mcp-pro/issues/936)) ([b5a9df2](https://github.com/oaslananka/easyeda-mcp-pro/commit/b5a9df2b407dc8571b88c4d1f8d60afc79b43492))
* **pcb:** keep declared inner contours UNKNOWN under native nonzero fill ([#923](https://github.com/oaslananka/easyeda-mcp-pro/issues/923)) ([31a2565](https://github.com/oaslananka/easyeda-mcp-pro/commit/31a2565fe1a88e6a58dfebaa4691a39f6d9ea071))
* **pcb:** paginate bounded native component placement evidence ([#940](https://github.com/oaslananka/easyeda-mcp-pro/issues/940)) ([7b3e723](https://github.com/oaslananka/easyeda-mcp-pro/commit/7b3e7235ccbd7143f9dd4ab165f437cfdac05260))
* **pcb:** paginate native route review beyond 200 primitives ([#933](https://github.com/oaslananka/easyeda-mcp-pro/issues/933)) ([0ca7d4a](https://github.com/oaslananka/easyeda-mcp-pro/commit/0ca7d4a8a1cccc687460e67efbe606554c9d4341))
* **pcb:** prevent false copper candidates from overlapping native holes ([#922](https://github.com/oaslananka/easyeda-mcp-pro/issues/922)) ([1539c00](https://github.com/oaslananka/easyeda-mcp-pro/commit/1539c00ffe5d6be351aa94012d7db15d7a6c51fb))
* **schematic:** make pin read context failures actionable ([#935](https://github.com/oaslananka/easyeda-mcp-pro/issues/935)) ([b9b1309](https://github.com/oaslananka/easyeda-mcp-pro/commit/b9b13094bee7247b43e8a1bc3072652fa3df4ab2))

## [1.10.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.10.1...easyeda-mcp-pro-v1.10.2) (2026-11-06)


### Bug Fixes

* **pcb:** reject overlapping and self-intersecting differential routes ([#914](https://github.com/oaslananka/easyeda-mcp-pro/issues/914)) ([784e84f](https://github.com/oaslananka/easyeda-mcp-pro/commit/784e84f7191b2454409c8d422b35e3356c7ac73a))

## [1.10.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.10.0...easyeda-mcp-pro-v1.10.1) (2026-11-06)


### Bug Fixes

* **pcb:** reject unsupported native component placement layers ([#912](https://github.com/oaslananka/easyeda-mcp-pro/issues/912)) ([84a71cc](https://github.com/oaslananka/easyeda-mcp-pro/commit/84a71cc79328a7b3a9add273307899ef3e3742ba))

## [1.10.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.9.0...easyeda-mcp-pro-v1.10.0) (2026-11-06)


### Features

* **engineering:** strengthen source-bound PCB and schematic reviews ([#895](https://github.com/oaslananka/easyeda-mcp-pro/issues/895)) ([2c35a3d](https://github.com/oaslananka/easyeda-mcp-pro/commit/2c35a3d274bad5c7cf7cde79a207286103f9aaa5))
* **pcb:** review native net widths against declared current reference ([#893](https://github.com/oaslananka/easyeda-mcp-pro/issues/893)) ([4220a0d](https://github.com/oaslananka/easyeda-mcp-pro/commit/4220a0dde3c2e6fba74cc287ae7b0aedaa15926d))


### Bug Fixes

* **dfm:** escape caller-controlled Markdown in production QA artifacts ([#898](https://github.com/oaslananka/easyeda-mcp-pro/issues/898)) ([936ebdb](https://github.com/oaslananka/easyeda-mcp-pro/commit/936ebdb000fd410ef06491a62ee970357027ef17))
* **dfm:** preserve assembly reference identity in QA handoff ([#897](https://github.com/oaslananka/easyeda-mcp-pro/issues/897)) ([45dd50d](https://github.com/oaslananka/easyeda-mcp-pro/commit/45dd50d2bc9c90de30ce8c8e6672a50ec33ad976))
* **drc:** fail closed on malformed native findings and unsafe PCB fallback ([#907](https://github.com/oaslananka/easyeda-mcp-pro/issues/907)) ([1a5fcb1](https://github.com/oaslananka/easyeda-mcp-pro/commit/1a5fcb19e3ce969ffc44e7289380d89ef9dc507e))
* **drc:** reject unsupported native rule-check responses ([#906](https://github.com/oaslananka/easyeda-mcp-pro/issues/906)) ([3e159b4](https://github.com/oaslananka/easyeda-mcp-pro/commit/3e159b40e4adfb235613e22c2f91c1b4c5dcfea7))
* **engineering:** reject untrustworthy native layer and datasheet identities ([#903](https://github.com/oaslananka/easyeda-mcp-pro/issues/903)) ([8f95f73](https://github.com/oaslananka/easyeda-mcp-pro/commit/8f95f73d4fb559e95e46369de8be39a3ef4c1439))
* **erc:** reject reused regulator headroom pin ([#896](https://github.com/oaslananka/easyeda-mcp-pro/issues/896)) ([926c580](https://github.com/oaslananka/easyeda-mcp-pro/commit/926c580adeeba45999de89cdfa7c9c2fd71a8606))
* **pcb:** check declared same-layer copper clearances ([#909](https://github.com/oaslananka/easyeda-mcp-pro/issues/909)) ([ee16c69](https://github.com/oaslananka/easyeda-mcp-pro/commit/ee16c692816896eabdcccba0af6ebed97a0e80c8))
* **pcb:** flag observed differential-pair copper contact ([#899](https://github.com/oaslananka/easyeda-mcp-pro/issues/899)) ([4a5cc36](https://github.com/oaslananka/easyeda-mcp-pro/commit/4a5cc364e5a9e5c607af9ad0734a7b429d416c97))
* **pcb:** reject implausible native VIA dimensions in evidence review ([#901](https://github.com/oaslananka/easyeda-mcp-pro/issues/901)) ([4ed8ff4](https://github.com/oaslananka/easyeda-mcp-pro/commit/4ed8ff4a08ecef803b2131f4a9acb8d58bcb68d0))
* **pcb:** reject invalid native layer IDs in geometry evidence ([#905](https://github.com/oaslananka/easyeda-mcp-pro/issues/905)) ([cbf9f2b](https://github.com/oaslananka/easyeda-mcp-pro/commit/cbf9f2b0892139eb9178572e79111e4efeb9b6ef))
* **pcb:** reject untrustworthy native via observations ([#904](https://github.com/oaslananka/easyeda-mcp-pro/issues/904)) ([d6b6b87](https://github.com/oaslananka/easyeda-mcp-pro/commit/d6b6b8760b1d6bd15fecc32e59ed49e6e2dc461f))
* **pcb:** restrict route evidence to documented copper layers ([#908](https://github.com/oaslananka/easyeda-mcp-pro/issues/908)) ([39fad34](https://github.com/oaslananka/easyeda-mcp-pro/commit/39fad345f7db657781bce8c1c7009178c842a9ae))
* **pcb:** withhold single-layer thermal verdict on mixed native layers ([#900](https://github.com/oaslananka/easyeda-mcp-pro/issues/900)) ([ba11619](https://github.com/oaslananka/easyeda-mcp-pro/commit/ba11619231b3e0dcf466ff71a6a3e8a48dd617f7))
* **qa:** catch test-point collisions with optional critical nets ([#902](https://github.com/oaslananka/easyeda-mcp-pro/issues/902)) ([3a832f1](https://github.com/oaslananka/easyeda-mcp-pro/commit/3a832f1c16a3a2a7f8cf8ff890bc6fea0628a4e4))

## [1.9.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.8.1...easyeda-mcp-pro-v1.9.0) (2026-11-04)


### Features

* **engineering:** introduce evidence-aware read-only design review ([#851](https://github.com/oaslananka/easyeda-mcp-pro/issues/851)) ([571e98c](https://github.com/oaslananka/easyeda-mcp-pro/commit/571e98c938204ecc78fdb6f6172730d118c6791d))
* **pcb:** add evidence-aware native route geometry review ([#854](https://github.com/oaslananka/easyeda-mcp-pro/issues/854)) ([8b7fbf9](https://github.com/oaslananka/easyeda-mcp-pro/commit/8b7fbf99280a9a0889b0a8b3c8f3f024cec6ab9b))
* **pcb:** add evidence-aware placement relationship review ([#856](https://github.com/oaslananka/easyeda-mcp-pro/issues/856)) ([17a2a98](https://github.com/oaslananka/easyeda-mcp-pro/commit/17a2a989e028d2158e4b2b0dd2f50f741ab93e6f))
* **pcb:** add evidence-aware trace current review ([#853](https://github.com/oaslananka/easyeda-mcp-pro/issues/853)) ([fc4040f](https://github.com/oaslananka/easyeda-mcp-pro/commit/fc4040fa7bb4af38f26663a651e742e167eb7b14))
* **pcb:** review declared differential pair evidence ([#855](https://github.com/oaslananka/easyeda-mcp-pro/issues/855)) ([037962f](https://github.com/oaslananka/easyeda-mcp-pro/commit/037962fa1903d4fd4f4131a5e73d5a48dc47ccf3))
* **pcb:** review declared manufacturer process profiles ([#860](https://github.com/oaslananka/easyeda-mcp-pro/issues/860)) ([aa4e2a0](https://github.com/oaslananka/easyeda-mcp-pro/commit/aa4e2a0816e3b60518b7e295665583dd36ec9617))
* **pcb:** review source-scoped isolation and EMC evidence ([#859](https://github.com/oaslananka/easyeda-mcp-pro/issues/859)) ([7cb8502](https://github.com/oaslananka/easyeda-mcp-pro/commit/7cb85023fb1b493b75052472396c1f794de0d1f5))
* **schematic:** add source-aware electrical constraints review ([#857](https://github.com/oaslananka/easyeda-mcp-pro/issues/857)) ([df5623b](https://github.com/oaslananka/easyeda-mcp-pro/commit/df5623bbbb6753aa561b2188b38e3236ef7f4e8e))


### Bug Fixes

* **engineering:** reject stale bridge evidence in design reviews ([#852](https://github.com/oaslananka/easyeda-mcp-pro/issues/852)) ([ee78e5a](https://github.com/oaslananka/easyeda-mcp-pro/commit/ee78e5abc221c453b6592cc2031008a44368fcda))
* **engineering:** reject unversioned native evidence ([#888](https://github.com/oaslananka/easyeda-mcp-pro/issues/888)) ([49d07b2](https://github.com/oaslananka/easyeda-mcp-pro/commit/49d07b2046540b1bff62f4ad797576e5269339e5))
* **extension:** report documented native editor version ([#885](https://github.com/oaslananka/easyeda-mcp-pro/issues/885)) ([2bfb797](https://github.com/oaslananka/easyeda-mcp-pro/commit/2bfb797425ecbbb96617699aaa669f9e21932364))
* **extension:** surface native editor version in bridge status ([#889](https://github.com/oaslananka/easyeda-mcp-pro/issues/889)) ([ff88d0c](https://github.com/oaslananka/easyeda-mcp-pro/commit/ff88d0c4ab3f27351e7b71a0d5d6a193309e654c))
* **live:** reject non-structured smoke evidence ([#883](https://github.com/oaslananka/easyeda-mcp-pro/issues/883)) ([8dd8f60](https://github.com/oaslananka/easyeda-mcp-pro/commit/8dd8f608add445c30a83dfb199f0e7cda4db6918))
* **live:** reject unavailable smoke evidence ([#882](https://github.com/oaslananka/easyeda-mcp-pro/issues/882)) ([7fb88a0](https://github.com/oaslananka/easyeda-mcp-pro/commit/7fb88a08758661d57bf4a98d31bdb98eb7706656))
* **pcb:** distinguish unavailable native readers from empty collections ([#871](https://github.com/oaslananka/easyeda-mcp-pro/issues/871)) ([2a43b91](https://github.com/oaslananka/easyeda-mcp-pro/commit/2a43b914934f9fa1de88d8deedfd1962334dc2e8))
* **pcb:** fail closed on unreadable outline inventories ([#877](https://github.com/oaslananka/easyeda-mcp-pro/issues/877)) ([705ee61](https://github.com/oaslananka/easyeda-mcp-pro/commit/705ee613d856ce1ae9ae051a91fb8c41868fcee9)), closes [#848](https://github.com/oaslananka/easyeda-mcp-pro/issues/848)
* **pcb:** preserve unknown drill and rule evidence ([#836](https://github.com/oaslananka/easyeda-mcp-pro/issues/836)) ([9d80538](https://github.com/oaslananka/easyeda-mcp-pro/commit/9d8053836031a40130ea56a8ff8f5467c69b0aa2))
* **pcb:** reject invalid physical stackup layers ([#878](https://github.com/oaslananka/easyeda-mcp-pro/issues/878)) ([5b58cb9](https://github.com/oaslananka/easyeda-mcp-pro/commit/5b58cb9456a355b12e2df1e36af81be62132ea3a)), closes [#848](https://github.com/oaslananka/easyeda-mcp-pro/issues/848)
* **pcb:** reject malformed native collection evidence ([#872](https://github.com/oaslananka/easyeda-mcp-pro/issues/872)) ([6361389](https://github.com/oaslananka/easyeda-mcp-pro/commit/6361389aef52af474a219e41ecc26001570c6efa))
* **pcb:** reject malformed native layer inventories ([#874](https://github.com/oaslananka/easyeda-mcp-pro/issues/874)) ([ef80d57](https://github.com/oaslananka/easyeda-mcp-pro/commit/ef80d574bd88b3fa432a47d4a9673dcbd4762ba9)), closes [#848](https://github.com/oaslananka/easyeda-mcp-pro/issues/848)
* **pcb:** reject malformed native layer records ([#876](https://github.com/oaslananka/easyeda-mcp-pro/issues/876)) ([dc805fa](https://github.com/oaslananka/easyeda-mcp-pro/commit/dc805fad0a189942915eb73ee57f28f9fca6a612)), closes [#848](https://github.com/oaslananka/easyeda-mcp-pro/issues/848)
* **pcb:** verify focused project identity for board inspection evidence ([#866](https://github.com/oaslananka/easyeda-mcp-pro/issues/866)) ([5019340](https://github.com/oaslananka/easyeda-mcp-pro/commit/5019340d992c6e90d8be226c27bb85ebff99d1b2))
* **review:** invalidate evidence on runtime version drift ([#880](https://github.com/oaslananka/easyeda-mcp-pro/issues/880)) ([c7d6e52](https://github.com/oaslananka/easyeda-mcp-pro/commit/c7d6e52551610f8a7138add2b1af7af160d6e6c8))
* **review:** reject malformed native observation responses ([#879](https://github.com/oaslananka/easyeda-mcp-pro/issues/879)) ([4850b0a](https://github.com/oaslananka/easyeda-mcp-pro/commit/4850b0a86395605895bf362329bf7ff0c46e84dd)), closes [#848](https://github.com/oaslananka/easyeda-mcp-pro/issues/848)
* **review:** reject stale native observations from rule verdicts ([#862](https://github.com/oaslananka/easyeda-mcp-pro/issues/862)) ([20b12ae](https://github.com/oaslananka/easyeda-mcp-pro/commit/20b12ae8767795d25e3f2a2cfe77eaa7d5f7a442))
* **review:** reject unavailable native evidence sentinels ([#881](https://github.com/oaslananka/easyeda-mcp-pro/issues/881)) ([3e23f04](https://github.com/oaslananka/easyeda-mcp-pro/commit/3e23f04d67a468647c056791f05e416c4efaabfa))
* **rules:** avoid false differential warnings at exact declared limits ([#867](https://github.com/oaslananka/easyeda-mcp-pro/issues/867)) ([7cb0ebc](https://github.com/oaslananka/easyeda-mcp-pro/commit/7cb0ebcacd054964081f7947ddbd947d1e64a1c1))
* **rules:** fail closed on invalid datasheet and placement limits ([#869](https://github.com/oaslananka/easyeda-mcp-pro/issues/869)) ([ebceb05](https://github.com/oaslananka/easyeda-mcp-pro/commit/ebceb05a8c85071efef55dcdc940738365693e85))
* **rules:** fail closed on invalid isolation and process limits ([#868](https://github.com/oaslananka/easyeda-mcp-pro/issues/868)) ([b222752](https://github.com/oaslananka/easyeda-mcp-pro/commit/b22275236e15a8bbe47044242ed297cf423d8a26))
* **rules:** fail closed on invalid isolation context evidence ([#870](https://github.com/oaslananka/easyeda-mcp-pro/issues/870)) ([5d47e49](https://github.com/oaslananka/easyeda-mcp-pro/commit/5d47e498ccbc0c158df8092ae84b461ede83cd80))
* **schematic:** read nets from the focused page only ([#865](https://github.com/oaslananka/easyeda-mcp-pro/issues/865)) ([815ab39](https://github.com/oaslananka/easyeda-mcp-pro/commit/815ab39c9477ea990f34042d63c41a73ad2e2693))
* **schematic:** reject malformed native component inventories ([#875](https://github.com/oaslananka/easyeda-mcp-pro/issues/875)) ([5b99cfb](https://github.com/oaslananka/easyeda-mcp-pro/commit/5b99cfb0f53a665b5ae1a1411ddd476e16bd8925)), closes [#848](https://github.com/oaslananka/easyeda-mcp-pro/issues/848)
* **schematic:** validate source project identity for reads ([#884](https://github.com/oaslananka/easyeda-mcp-pro/issues/884)) ([0e630fc](https://github.com/oaslananka/easyeda-mcp-pro/commit/0e630fc53ce97151f78e7c8a804949bfe2897e75))

## [1.8.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.8.0...easyeda-mcp-pro-v1.8.1) (2026-11-02)


### Bug Fixes

* **export:** correct native netlists and pick-and-place CSV ([#831](https://github.com/oaslananka/easyeda-mcp-pro/issues/831)) ([9c88adf](https://github.com/oaslananka/easyeda-mcp-pro/commit/9c88adf0fa6e67b9f775af7af749189db5b1ab1a))
* **pcb:** distinguish unknown evidence from verified constraints ([#834](https://github.com/oaslananka/easyeda-mcp-pro/issues/834)) ([0a49ff6](https://github.com/oaslananka/easyeda-mcp-pro/commit/0a49ff6a4e8a3e9d2f0651f4186be9e30e4e241b))
* **pcb:** enforce exact keepout intersections and rotated placement ([#833](https://github.com/oaslananka/easyeda-mcp-pro/issues/833)) ([254144d](https://github.com/oaslananka/easyeda-mcp-pro/commit/254144dfd67e1a36c1066d4969cc1f6975acc2a0))

## [1.8.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.7.0...easyeda-mcp-pro-v1.8.0) (2026-11-02)


### Features

* **extension:** add Local and Custom Remote Relay connection modes ([#827](https://github.com/oaslananka/easyeda-mcp-pro/issues/827)) ([00886f1](https://github.com/oaslananka/easyeda-mcp-pro/commit/00886f1d9940758c39076d5e8b19f336ef46fe67))


### Bug Fixes

* **extension:** use native PCB text defaults independent of editor URL ([#829](https://github.com/oaslananka/easyeda-mcp-pro/issues/829)) ([5e440fc](https://github.com/oaslananka/easyeda-mcp-pro/commit/5e440fc9d716312471163ce39f6177b61870e52f))

## [1.7.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.6.0...easyeda-mcp-pro-v1.7.0) (2026-11-02)


### Features

* **api:** support configurable bounded EasyEDA result depth ([#812](https://github.com/oaslananka/easyeda-mcp-pro/issues/812)) ([b287863](https://github.com/oaslananka/easyeda-mcp-pro/commit/b287863171623c641aed00a5231aa1b76780a968))
* **export:** add experimental ODB++ archive export with validation ([#815](https://github.com/oaslananka/easyeda-mcp-pro/issues/815)) ([fc33c4d](https://github.com/oaslananka/easyeda-mcp-pro/commit/fc33c4dd37815f65c8e8ac52bc353a4b61d952ba))
* **pcb:** add verified batch component placement with compact results ([#816](https://github.com/oaslananka/easyeda-mcp-pro/issues/816)) ([9601584](https://github.com/oaslananka/easyeda-mcp-pro/commit/9601584fde2658a3452372d0faa9abcf42075180))


### Bug Fixes

* **deps:** retain immediate vulnerability fixes with pnpm 11 ([#823](https://github.com/oaslananka/easyeda-mcp-pro/issues/823)) ([0bdd9f4](https://github.com/oaslananka/easyeda-mcp-pro/commit/0bdd9f44eca6fdf4ef3b3b051a77c1ea8939be81))
* **export:** avoid collisions from extensionless native file names ([#821](https://github.com/oaslananka/easyeda-mcp-pro/issues/821)) ([c010d94](https://github.com/oaslananka/easyeda-mcp-pro/commit/c010d94b72164d105319d78a894567c20122cf4f))
* **export:** route schematic PDFs through the correct EasyEDA API ([#810](https://github.com/oaslananka/easyeda-mcp-pro/issues/810)) ([912b5d1](https://github.com/oaslananka/easyeda-mcp-pro/commit/912b5d1273c77bdf2d70580723a7d823d2758794))
* integrate bridge timeout, CSV export and API create-result fixes ([#809](https://github.com/oaslananka/easyeda-mcp-pro/issues/809)) ([c02b7b0](https://github.com/oaslananka/easyeda-mcp-pro/commit/c02b7b075452db29a18a14681887965b20e57316))
* **pcb:** reconcile a net's second fresh pour against copper rebuilt earlier in the batch ([#819](https://github.com/oaslananka/easyeda-mcp-pro/issues/819)) ([a870639](https://github.com/oaslananka/easyeda-mcp-pro/commit/a870639c4271bdc6f798173b63c3e5fcd5bf445f))
* **pcb:** scope component transform reads to focused project ([#813](https://github.com/oaslananka/easyeda-mcp-pro/issues/813)) ([70ffc9b](https://github.com/oaslananka/easyeda-mcp-pro/commit/70ffc9ba58372b34f346e39dfe90252a20f8648d))
* **schematic:** expose optional title-block fields to Gemini ([#807](https://github.com/oaslananka/easyeda-mcp-pro/issues/807)) ([83a30d6](https://github.com/oaslananka/easyeda-mcp-pro/commit/83a30d617389bbccc8e7d4d21741194284c66829))
* **schematic:** preserve mirror and BOM/PCB flags after placement ([#814](https://github.com/oaslananka/easyeda-mcp-pro/issues/814)) ([306b96b](https://github.com/oaslananka/easyeda-mcp-pro/commit/306b96bb0db7f19b5ba492ec330517ceae030e00))

## [1.6.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.5.5...easyeda-mcp-pro-v1.6.0) (2026-10-28)


### Features

* **mcp:** bounded durable read-only Tasks runner substrate ([#779](https://github.com/oaslananka/easyeda-mcp-pro/issues/779)) ([bc060ec](https://github.com/oaslananka/easyeda-mcp-pro/commit/bc060ec4f9184e81514efa5c64852b7e89490262))
* **mcp:** durable owner-scoped Tasks state foundation (not enabled) ([#777](https://github.com/oaslananka/easyeda-mcp-pro/issues/777)) ([798d6f9](https://github.com/oaslananka/easyeda-mcp-pro/commit/798d6f9ef7ec52bebecaad896a840769f6712106))
* **mcp:** experimental packaged Skills over MCP pilot ([#774](https://github.com/oaslananka/easyeda-mcp-pro/issues/774)) ([bbcbd67](https://github.com/oaslananka/easyeda-mcp-pro/commit/bbcbd67600c0e3970d64c57849d22a6afea539c5))
* **mcp:** opt-in sandboxed read-only project review App ([#776](https://github.com/oaslananka/easyeda-mcp-pro/issues/776)) ([9397079](https://github.com/oaslananka/easyeda-mcp-pro/commit/93970794179981f097032491d1260de7dd3dedf0))
* **mcp:** stage authenticated Tasks polling protocol (not enabled) ([#778](https://github.com/oaslananka/easyeda-mcp-pro/issues/778)) ([68f96de](https://github.com/oaslananka/easyeda-mcp-pro/commit/68f96de730c36d990908eed30c158636cae3359a))
* **mcp:** stage durable Tasks worker lease fencing ([#780](https://github.com/oaslananka/easyeda-mcp-pro/issues/780)) ([3fde90e](https://github.com/oaslananka/easyeda-mcp-pro/commit/3fde90e1a3ec4b5a74257f8783cef2beab51fd9a))
* **mcp:** stage OAuth-free local Tasks creation and polling ([#784](https://github.com/oaslananka/easyeda-mcp-pro/issues/784)) ([2f4c270](https://github.com/oaslananka/easyeda-mcp-pro/commit/2f4c270849661e58299a1edd2fe39110810ac9dd))
* **mcp:** stage OAuth-free trusted local stdio Tasks identity ([#783](https://github.com/oaslananka/easyeda-mcp-pro/issues/783)) ([88a921c](https://github.com/oaslananka/easyeda-mcp-pro/commit/88a921c4d513136537cd230b206f86a22164d93f))
* **mcp:** stage read-only Tasks dispatch via ToolRegistry ([#782](https://github.com/oaslananka/easyeda-mcp-pro/issues/782)) ([53e251f](https://github.com/oaslananka/easyeda-mcp-pro/commit/53e251f8fc731c7037f88e87fe501218370693bb))
* **mcp:** stage verified OAuth and read-only Tasks scope policy ([#781](https://github.com/oaslananka/easyeda-mcp-pro/issues/781)) ([f1420cf](https://github.com/oaslananka/easyeda-mcp-pro/commit/f1420cfd91d36bafc747a8c96b9143b7cbcca604))


### Bug Fixes

* **release:** report compatibility source drift before old evidence expiry ([#789](https://github.com/oaslananka/easyeda-mcp-pro/issues/789)) ([b94ac3c](https://github.com/oaslananka/easyeda-mcp-pro/commit/b94ac3c655d4f462c10ee4ed51d4062c9119318e))

## [1.5.5](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.5.4...easyeda-mcp-pro-v1.5.5) (2026-10-27)


### Bug Fixes

* **ci:** reconcile Renovate updates and remove CodSpeed ([#771](https://github.com/oaslananka/easyeda-mcp-pro/issues/771)) ([dc8aa2d](https://github.com/oaslananka/easyeda-mcp-pro/commit/dc8aa2d76744ccaedd8292ffd320461440c747f2))

## [1.5.4](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.5.3...easyeda-mcp-pro-v1.5.4) (2026-10-24)


### Bug Fixes

* **deps:** apply reviewed production patch updates ([#757](https://github.com/oaslananka/easyeda-mcp-pro/issues/757)) ([1eab8e9](https://github.com/oaslananka/easyeda-mcp-pro/commit/1eab8e90cfcfad0eb0c7fc6ddfdfd3378bd8b62c))
* **release:** compare registry metadata semantically ([#762](https://github.com/oaslananka/easyeda-mcp-pro/issues/762)) ([954b059](https://github.com/oaslananka/easyeda-mcp-pro/commit/954b059844f35b3c89de826fe81650ddc3bc7448))
* **runtime:** update Node 24 LTS security release ([#767](https://github.com/oaslananka/easyeda-mcp-pro/issues/767)) ([09b6b02](https://github.com/oaslananka/easyeda-mcp-pro/commit/09b6b0228e731c09180bd20e6f0127376e60c223))

## [1.5.3](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.5.2...easyeda-mcp-pro-v1.5.3) (2026-10-24)


### Bug Fixes

* **deps:** unblock security updates and enforce live evidence expiry ([#747](https://github.com/oaslananka/easyeda-mcp-pro/issues/747)) ([742e9ee](https://github.com/oaslananka/easyeda-mcp-pro/commit/742e9ee66d7264f8f74a832479aaa7399f63819d))

## [1.5.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.5.1...easyeda-mcp-pro-v1.5.2) (2026-10-23)


### Bug Fixes

* **release:** make partial publication retries idempotent ([#743](https://github.com/oaslananka/easyeda-mcp-pro/issues/743)) ([71c406f](https://github.com/oaslananka/easyeda-mcp-pro/commit/71c406f9319c7c6d7d72c6be2175db53d9bb7cd2))

## [1.5.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.5.0...easyeda-mcp-pro-v1.5.1) (2026-10-22)


### Bug Fixes

* **bridge:** fail closed on mixed extension/server version writes ([#740](https://github.com/oaslananka/easyeda-mcp-pro/issues/740)) ([9192d1e](https://github.com/oaslananka/easyeda-mcp-pro/commit/9192d1e52013f37eec8559d4a5b621a24858b44f))

## [1.5.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.4.0...easyeda-mcp-pro-v1.5.0) (2026-10-22)


### Features

* **pcb:** add read-only live zone preflight with exact net validation ([#724](https://github.com/oaslananka/easyeda-mcp-pro/issues/724)) ([12db6db](https://github.com/oaslananka/easyeda-mcp-pro/commit/12db6dbd5a98f12c494e961ead28c6973e291f88))
* **pcb:** add typed copper-zone preview while keeping apply fail-closed ([#723](https://github.com/oaslananka/easyeda-mcp-pro/issues/723)) ([77da3df](https://github.com/oaslananka/easyeda-mcp-pro/commit/77da3dff946909216d5599bf7a4122f26c35045d))


### Bug Fixes

* **bridge:** bound UTF-8 bytes and chunk replacement ([#722](https://github.com/oaslananka/easyeda-mcp-pro/issues/722)) ([#735](https://github.com/oaslananka/easyeda-mcp-pro/issues/735)) ([c20d442](https://github.com/oaslananka/easyeda-mcp-pro/commit/c20d4426208c3484d14a2b8a2cd514ddfd0eb365))
* **bridge:** fail closed on dispatcher registry mismatch ([#727](https://github.com/oaslananka/easyeda-mcp-pro/issues/727)) ([#739](https://github.com/oaslananka/easyeda-mcp-pro/issues/739)) ([654fb2a](https://github.com/oaslananka/easyeda-mcp-pro/commit/654fb2a419ce80fe30718e69c4f37e86e474c33e))
* **catalog:** report failed SQLite writes accurately ([#720](https://github.com/oaslananka/easyeda-mcp-pro/issues/720)) ([#736](https://github.com/oaslananka/easyeda-mcp-pro/issues/736)) ([771b8e9](https://github.com/oaslananka/easyeda-mcp-pro/commit/771b8e940c4a248fd0c3e305e55cf92337f5c5b3))
* **deps:** patch Vitest audit advisories in main ([#732](https://github.com/oaslananka/easyeda-mcp-pro/issues/732)) ([f567d7a](https://github.com/oaslananka/easyeda-mcp-pro/commit/f567d7a9c7ac4c37f05e110198518e8e2f472aa5))
* **extension:** display active dispatcher build and restart requirement ([#727](https://github.com/oaslananka/easyeda-mcp-pro/issues/727)) ([#738](https://github.com/oaslananka/easyeda-mcp-pro/issues/738)) ([ff86793](https://github.com/oaslananka/easyeda-mcp-pro/commit/ff86793ce84b2eafea450d09d2f48c1df783d59b))
* **pcb:** harden native copper rebuild verification and read-only zone preflight ([#729](https://github.com/oaslananka/easyeda-mcp-pro/issues/729)) ([5837b39](https://github.com/oaslananka/easyeda-mcp-pro/commit/5837b393f17b40a7af86a0d772f9764364630ab9))
* **pcb:** reject copper rebuild results for other pours ([#718](https://github.com/oaslananka/easyeda-mcp-pro/issues/718)) ([1a0891b](https://github.com/oaslananka/easyeda-mcp-pro/commit/1a0891be50ffe7fc9011c53611d181a3790aac05))
* **pcb:** reject mismatched native Pour IDs before rebuild ([#728](https://github.com/oaslananka/easyeda-mcp-pro/issues/728)) ([ef30141](https://github.com/oaslananka/easyeda-mcp-pro/commit/ef30141dc2b287346ef876ee75216bedb0802d9c))
* **pcb:** verify active project UUID on every PCB list read ([#726](https://github.com/oaslananka/easyeda-mcp-pro/issues/726)) ([f5e5dfb](https://github.com/oaslananka/easyeda-mcp-pro/commit/f5e5dfb8d53159d694b5a76c44c81c4428f8ec58))
* **remote:** validate WebSocket upgrades before admission ([#721](https://github.com/oaslananka/easyeda-mcp-pro/issues/721)) ([#737](https://github.com/oaslananka/easyeda-mcp-pro/issues/737)) ([23e6529](https://github.com/oaslananka/easyeda-mcp-pro/commit/23e652919950a324488aa4cf5a0d408e5c7fd05b))

## [1.4.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.3.0...easyeda-mcp-pro-v1.4.0) (2026-10-16)


### Features

* **skills:** add datasheet, footprint and model review workflow ([#713](https://github.com/oaslananka/easyeda-mcp-pro/issues/713)) ([ffbe93d](https://github.com/oaslananka/easyeda-mcp-pro/commit/ffbe93d2e46ba01a277839fe437afad89855728c))

## [1.3.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.2.1...easyeda-mcp-pro-v1.3.0) (2026-10-16)


### Features

* **library:** update Device metadata with thumbnail reinsertion ([#709](https://github.com/oaslananka/easyeda-mcp-pro/issues/709)) ([4520214](https://github.com/oaslananka/easyeda-mcp-pro/commit/45202147aeaf61b38816086ce7675d72cbef5d87))

## [1.2.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.2.0...easyeda-mcp-pro-v1.2.1) (2026-10-16)


### Bug Fixes

* **bridge:** support EasyEDA 3.2.206 auto-connect without URL constructor ([#706](https://github.com/oaslananka/easyeda-mcp-pro/issues/706)) ([dc3d2d6](https://github.com/oaslananka/easyeda-mcp-pro/commit/dc3d2d69a49a8a606d6c3499b24506913bba217b))

## [1.2.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.1.0...easyeda-mcp-pro-v1.2.0) (2026-10-09)


### Features

* **pcb:** add typed region creation tool ([#633](https://github.com/oaslananka/easyeda-mcp-pro/issues/633)) ([de661b3](https://github.com/oaslananka/easyeda-mcp-pro/commit/de661b392f7a3de06211ebc3ff4c9a28d112fee2))
* **pcb:** rebuild existing copper pours ([#642](https://github.com/oaslananka/easyeda-mcp-pro/issues/642)) ([01f2f48](https://github.com/oaslananka/easyeda-mcp-pro/commit/01f2f48a47f7ba76f1742af48817a678487a8cbc))


### Bug Fixes

* **bridge:** share local owner across MCP processes ([#635](https://github.com/oaslananka/easyeda-mcp-pro/issues/635)) ([42cd9bc](https://github.com/oaslananka/easyeda-mcp-pro/commit/42cd9bcb5c758264a2c6d3f836feddaa14b4f001))
* **release:** reconcile published Release Please lifecycle ([#653](https://github.com/oaslananka/easyeda-mcp-pro/issues/653)) ([49c40a3](https://github.com/oaslananka/easyeda-mcp-pro/commit/49c40a3ae9f10ac7b49c515fe654b7dc6c3e0fe2))
* **security:** patch dependency advisories ([#652](https://github.com/oaslananka/easyeda-mcp-pro/issues/652)) ([69720ce](https://github.com/oaslananka/easyeda-mcp-pro/commit/69720ce6050ae2ff38fb93b4366241b5883dd9b3))
* **security:** remediate dependency audit advisories ([#636](https://github.com/oaslananka/easyeda-mcp-pro/issues/636)) ([a24a570](https://github.com/oaslananka/easyeda-mcp-pro/commit/a24a570ff4e484d947a9506c596a35481c14f725))

## [1.1.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.1.0-rc.5...easyeda-mcp-pro-v1.1.0) (2026-09-29)


### Documentation

* **release:** seed v1.1.0 stable promotion ([#630](https://github.com/oaslananka/easyeda-mcp-pro/issues/630)) ([0041d3f](https://github.com/oaslananka/easyeda-mcp-pro/commit/0041d3fea81b2cbf1b56182ab15c57bd8fbed432))

## [1.1.0-rc.5] - 2026-09-29

### Release candidate

- Supersedes RC.4 for stable-promotion purposes because release-verification code changed on `main` after the RC.4 candidate.
- Keeps the RC.4 runtime/bridge behavior intact while carrying the read-only post-publication verification recovery fixes from #626 and #627.
- Prerelease verification now skips MCP Registry network lookup by policy, rebuilds deterministic generated release artifacts only inside the disposable verification runner, and never replays npm/GitHub Release/GHCR publication mutations merely to retry observation.
- Requires fresh EasyEDA Pro 3.2.149 live validation of the exact RC.5 extension package before publication.
- Keeps stable npm/GHCR `latest` and the MCP Registry on `1.0.1`; RC.5 uses prerelease channels only.

## [1.1.0-rc.4] - 2026-09-29

### Release candidate

- Supersedes RC.3 after release-integrity incident #621; RC.3 remains immutable and must not be promoted.
- Makes the EasyEDA extension archive byte-reproducible across squash-equivalent Git commit identities by removing Git commit time from the default package timestamp.
- Adds a prerelease publication gate that requires the rebuilt `.eext` SHA-256 and byte size to match current live EasyEDA evidence for the exact candidate version.
- Extends final published-release verification to compare the uploaded GitHub `.eext` asset SHA-256 and byte size with the pre-publication approved identity.
- Requires fresh EasyEDA Pro 3.2.149 live validation of the exact RC.4 artifact before prerelease publication.
- Keeps stable npm/GHCR `latest` and the MCP Registry on `1.0.1`; RC.4 uses prerelease channels only.

## [1.1.0-rc.3] - 2026-09-29

### Release candidate

- Supersedes the unpublished RC.2 identity because runtime and dependency-maintenance changes landed after its live validation, including the Node 24.21.0 / pnpm 11.28.0 refresh and the Undici security remediation.
- Removes the repository-wide dependency release-age delay and narrows Renovate automerge to low-risk devDependency minor/patch updates plus weekly lockfile maintenance; runtime dependencies and critical automation updates remain reviewed.
- Preserves the RC.2 EasyEDA bridge behavior, polygon materialization fixes, fail-closed validation, and compatibility-sensitive runtime code; no new public MCP API or EasyEDA mutation contract is introduced by this candidate.
- Requires fresh commit-bound EasyEDA Pro 3.2.149 live evidence for the exact RC.3 package identity before prerelease publication.
- Leaves stable npm/GHCR `latest` and the MCP Registry on `1.0.1`; RC.3 uses prerelease channels only.

## [1.0.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.0.1-rc.1...easyeda-mcp-pro-v1.0.1) (2026-08-28)


### Documentation

* **release:** seed v1.0.1 stable promotion ([#562](https://github.com/oaslananka/easyeda-mcp-pro/issues/562)) ([f565687](https://github.com/oaslananka/easyeda-mcp-pro/commit/f5656877a016d686b712dafd5d51dafa85c3746e))

## [1.0.1-rc.1] - 2026-08-28

### Release candidate

- Validates the post-`1.0.0` security/correctness hardening from #558 before stable `1.0.1` promotion; no public MCP API, bridge contract, configuration, or project-file format is intentionally changed.
- Replaces reconnect jitter's weak PRNG with the existing cryptographic Node primitive, resolves platform helper/Python launchers through trusted absolute paths, and makes provenance timestamp and EasyEDA runtime identifier ordering deterministic.
- Preserves the published legacy `1.0.0-rc.N -> 0.99.N` EasyEDA install identities while explicitly allowing standard `1.0.1-rc.N` package SemVer after disposable EasyEDA Pro 3.2.149 validation confirmed import, restart persistence, and upgrade to stable `1.0.1`.
- Keeps every other prerelease family fail-closed until separately reviewed and validated.
- Requires fresh commit-bound EasyEDA live evidence for the exact RC.1 package before prerelease publication because connection-lifecycle/runtime-sensitive code changed after stable `1.0.0`.
- Leaves npm/GHCR `latest` and the MCP Registry on verified stable `1.0.0` while RC.1 uses prerelease channels only.

## [1.0.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.0.0-rc.8...easyeda-mcp-pro-v1.0.0) (2026-08-27)


### Documentation

* **release:** seed RC.8 stable promotion ([#555](https://github.com/oaslananka/easyeda-mcp-pro/issues/555)) ([23e6cc8](https://github.com/oaslananka/easyeda-mcp-pro/commit/23e6cc80f8a9bbe0d7f57021dc17b82aac22646b))

## [1.0.0-rc.8] - 2026-08-27

### Release candidate

- Supersedes RC.7 because the production container changed after the RC.7 candidate: the pinned Alpine runtime received the OpenSSL security update that clears the Trivy finding tracked in #551.
- Carries the no-time-wait stable-promotion policy from #550 while retaining numbered-RC source identity, live EasyEDA compatibility, CI/security, provenance, publication-integrity, rollback, and post-candidate runtime-drift gates.
- Makes no new EasyEDA behavioral change relative to RC.7; page-scoped schematic reads, PCB read/write safety, transaction rollback, and MCP 2025-11-25 compatibility remain unchanged.
- Requires fresh RC.8 package/bridge identity validation against EasyEDA Pro 3.2.149 and reuses no stale candidate identity.
- Uses EasyEDA numeric install version `0.99.8` while preserving `1.0.0-rc.8` as the server and extension runtime product version.
- Leaves #470, #476, and #480 outside the v1 stabilization payload.

## [1.0.0-rc.7] - 2026-08-27

### Release candidate

- Supersedes RC.6 because candidate-sensitive runtime work landed after the immutable RC.6 publication: fail-closed page-scoped schematic reads (#526 / #539) and the behavior-preserving PCB read/write maintainability refactor plus rollback/input regression coverage (#544). A fresh seven-day major-release soak starts only after RC.7 is published and its exact artifacts are independently verified.
- Adds explicit `pageUuid` / `scope: focused | page | all_pages` selection for supported schematic reads while preserving selector-free legacy behavior, never switching the user's active EasyEDA document, and failing closed for unsupported or contradictory scope requests (#526 / #539).
- Clears the remaining Sonar new-code maintainability findings in the PCB read/write surface without relaxing Sonar, Codecov, lint, complexity, or security gates; added resilience coverage preserves explicit-confirmation, transaction rollback, read-back verification, and fail-closed behavior (#544).
- Records that the earlier version-only `1.0.0` Release Please source PR merged before stable publication, but no `easyeda-mcp-pro-v1.0.0` tag/release or stable registry/channel was created; stable npm `latest`, GHCR `latest`, and MCP Registry remain on `0.35.4`.
- Requires fresh EasyEDA Pro 3.2.149 live compatibility evidence for the RC.7 exact runtime tree, with page-scoped schematic reads and affected PCB transaction/read paths explicitly covered where the disposable fixture supports them.
- Uses EasyEDA numeric install version `0.99.7` while preserving `1.0.0-rc.7` as the server and extension runtime product version.
- Keeps #470, #476, and #480 outside the RC.7 stabilization payload so unrelated runtime/research work cannot reset the candidate soak.

## [1.0.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v1.0.0-rc.6...easyeda-mcp-pro-v1.0.0) (2026-08-25)


### Bug Fixes

* **release:** preserve RC evidence for version-only stable promotion ([#543](https://github.com/oaslananka/easyeda-mcp-pro/issues/543)) ([58d7008](https://github.com/oaslananka/easyeda-mcp-pro/commit/58d7008bf25541c097d32a9e725b179894ecbaf8))


### Documentation

* **release:** define RC-to-stable promotion seed ([#541](https://github.com/oaslananka/easyeda-mcp-pro/issues/541)) ([19a8fdb](https://github.com/oaslananka/easyeda-mcp-pro/commit/19a8fdb25ae7dbccce49ff051d4bb10934e2b787))

## [1.0.0-rc.6] - 2026-08-22

### Release candidate

- Supersedes RC.5 because EasyEDA extension runtime security hardening landed after the RC.5 candidate was published; the required seven-day major-release soak restarts only after RC.6 is published and its exact artifacts are verified.
- Hardens Remote Relay message identifiers to prefer `crypto.randomUUID()`, use `crypto.getRandomValues()` as the cryptographic fallback, and avoid treating `Math.random()` as a security primitive; E2E diagnostics now escape and bound untrusted control characters before terminal output (#536 / #537).
- Removes avoidable PATH-based executable resolution from the E2E Node launcher and version-sync formatting path by using `process.execPath` and the installed Prettier API, while preserving cross-platform verification behavior (#536 / #537).
- Removes the persistently broken optional Codecov Bundle Analysis remote upload while retaining blocking Codecov patch coverage, LCOV/Test Analytics uploads, deterministic extension byte budgets, and the full security/platform gate set (#534 / #535).
- Reduces the legacy Sonar vulnerability backlog from 13 findings to 6; the remaining six are documented safe-by-context portability/timing cases, and RC.6 introduces no new Sonar issues or security hotspots.
- Requires fresh EasyEDA Pro 3.2.149 live compatibility evidence for the RC.6 exact runtime tree before prerelease publication because extension runtime code changed after RC.5.
- Uses EasyEDA numeric install version `0.99.6` while preserving `1.0.0-rc.6` as the server and extension runtime product version.
- Leaves npm/GHCR `latest` and the stable MCP Registry entry on `0.35.4` until the restarted RC.6 soak and stable promotion gates complete.

## [1.0.0-rc.5] - 2026-08-21

### Release candidate

- Supersedes RC.4 because P0 EasyEDA runtime corrections landed after the RC.4 candidate; the required seven-day major-release soak restarts only after RC.5 is published and its exact artifacts are verified.
- Rejects empty or non-PDF bridge payloads before writing a `.pdf` artifact, so PDF export no longer reports success for an unusable file (#527 / #529).
- Adds explicit `projectId + transactionId` participation for standalone schematic component placement and safely recreatable primitive deletion, with rollback-backed verification; unsupported transactional delete kinds and project mismatches fail closed before mutation while transaction-less writes retain their existing standalone behavior (#524 / #530).
- Corrects the documented prerelease publication workflow reference to `.github/workflows/publish-release.yml`, keeping RC publication aligned with the protected release process (#523).
- Requires fresh EasyEDA Pro 3.2.149 live evidence for transactional placement rollback, safe primitive delete rollback, unsupported-delete fail-closed behavior, standalone writes, and a successful non-empty `%PDF-` export before RC.5 publication.
- Uses EasyEDA numeric install version `0.99.5` while preserving `1.0.0-rc.5` as the server and extension runtime product version.
- Leaves npm/GHCR `latest` and the stable MCP Registry entry on `0.35.4` until the restarted RC.5 soak and stable promotion gates complete.

## [1.0.0-rc.4] - 2026-08-17

### Release candidate

- Supersedes RC.3 because the MCP runtime/dependency migration in #516 landed after the RC.3 candidate and invalidated its seven-day major-release soak under the release policy.
- Migrates the existing sessionful MCP runtime to the modular SDK v2 packages while deliberately preserving the current `2025-11-25` wire contract; advertised MCP input/output schemas now use the MCP-compatible JSON Schema 2020-12 dialect instead of the SDK-v1 draft-07 output that caused the Claude Code incompatibility tracked in #520, while MCP `2026-07-28` dual-era/stateless support remains deferred to #476.
- Adds a real MCP `tools/list` regression gate over every enabled dev-profile tool so an incompatible explicit schema dialect cannot silently return.
- Updates the reviewed transitive `nanoid` security pin to patched `3.3.18`, restoring the repository dependency audit without weakening supply-chain policy.
- Adds regression evidence that the global HTTP rate limiter runs before OAuth authorization middleware, preserving fail-closed remote HTTP behavior.
- Requires fresh EasyEDA Pro 3.2.149 compatibility evidence for the post-RC.3 transport/runtime surface and starts a new seven-day v1 soak only after RC.4 publication and exact published-asset verification.
- Uses EasyEDA numeric install version `0.99.4` while preserving `1.0.0-rc.4` as the server and extension runtime product version.
- Keeps copper-zone restoration, PCB side-aware work, and actual MCP `2026-07-28` compatibility outside the RC.4 stabilization scope.

## [1.0.0-rc.3] - 2026-08-11

### Release candidate

- Supersedes RC.2 because verified behavioral/runtime corrections landed after the RC.2 candidate; the required seven-day v1 soak restarts only after RC.3 publication verification.
- Preserves DRC/ERC unavailability as indeterminate and reports the focused-document precondition explicitly for native PCB DRC and schematic ERC without switching the user’s active document.
- Exposes native PCB Fill and Region primitives through typed read-only inspection while keeping Pour zones separate and adding no Fill/Region mutation capability.
- Bounds canvas capture payloads with deterministic proportional downsampling so oversized PNG results stay below the client-result budget without cropping, while small captures remain unchanged.
- Includes the nullable-inspection regression guards and the repository Mergify merge-protection integration that passed the protected quality/security gates.
- Uses EasyEDA numeric install version `0.99.3` while preserving `1.0.0-rc.3` as the server and extension runtime product version.
- Keeps copper-zone restoration, PCB side-aware view-orientation research, and MCP 2026-07-28 compatibility outside the RC.3 stabilization scope.

## [1.0.0-rc.2] - 2026-08-09

### Release candidate

- Replaces RC.1 after candidate-sensitive security, packaging, export, and safety corrections landed on `main`; its seven-day v1 soak starts only after RC.2 publication verification.
- Fails closed for the previously unverified PCB copper-zone creation path instead of issuing an incomplete native call.
- Includes the dependency and production-image remediation, including the patched transitive `nanoid` resolution and production-only dependency enforcement.
- Preserves primary CI failure causes by validating coverage reports before dependent Codecov uploads.
- Validates PCB export identifiers before native Gerber and pick-and-place calls, backed by disposable EasyEDA Pro 3.2.149 live export evidence.
- Supports the npm 12 object-shaped `npm pack --json` result while preserving deterministic package verification.
- Uses EasyEDA numeric install version `0.99.2` while preserving `1.0.0-rc.2` as the server and extension runtime product version.
- Keeps copper-zone restoration, PCB side-aware feature work, and MCP 2026-07-28 compatibility outside the RC.2 stabilization scope.

## [1.0.0-rc.1] - 2026-07-29

### Release candidate

- Opens the required seven-day v1 soak without moving npm `latest`, GHCR `latest`, or the MCP Registry stable entry.
- Carries the live-validated EasyEDA Pro 3.2.149 board-outline recovery and transactional `placeComponent` timeout reconciliation fixes.
- Adds Linux, Windows, and macOS CI that installs the packed npm tarball and runs the installed CLI doctor.
- Documents the opt-in upgrade, verification, and rollback path in `docs/MIGRATING_TO_V1.md`.
- Uses EasyEDA numeric install version `0.99.1` while preserving `1.0.0-rc.1` as the server and extension runtime product version.
- Keeps Remote Relay experimental and preserves the existing profile/tool compatibility contract.

## [0.35.4](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.35.3...easyeda-mcp-pro-v0.35.4) (2026-07-25)


### Bug Fixes

* restore live smoke primitive inventory parsing ([#413](https://github.com/oaslananka/easyeda-mcp-pro/issues/413)) ([f424ec1](https://github.com/oaslananka/easyeda-mcp-pro/commit/f424ec18dbc42113e69ace64f23cd366dbe4c3be))
* restore live smoke runtime helpers ([#414](https://github.com/oaslananka/easyeda-mcp-pro/issues/414)) ([b98f5fe](https://github.com/oaslananka/easyeda-mcp-pro/commit/b98f5fe9ca24a657317d90df3fcca164f950f842))
* verify OIDC publication and live rollback evidence ([#411](https://github.com/oaslananka/easyeda-mcp-pro/issues/411)) ([a75f8dd](https://github.com/oaslananka/easyeda-mcp-pro/commit/a75f8dd4305e19d07b4760355309a5576b50449c))

## [0.35.3](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.35.2...easyeda-mcp-pro-v0.35.3) (2026-07-24)


### Bug Fixes

* **deps:** patch brace-expansion advisory ([#405](https://github.com/oaslananka/easyeda-mcp-pro/issues/405)) ([05868e9](https://github.com/oaslananka/easyeda-mcp-pro/commit/05868e9f3cdfb9079b9ee1f512781137573ff937))
* remediate 24 July 2026 repository audit findings ([#402](https://github.com/oaslananka/easyeda-mcp-pro/issues/402)) ([d38cf4a](https://github.com/oaslananka/easyeda-mcp-pro/commit/d38cf4ac8b815f124871df819fab886c7783a7de))

## [0.35.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.35.1...easyeda-mcp-pro-v0.35.2) (2026-07-23)


### Bug Fixes

* **devex:** enforce supported automation runtime ([#359](https://github.com/oaslananka/easyeda-mcp-pro/issues/359)) ([581963c](https://github.com/oaslananka/easyeda-mcp-pro/commit/581963c506bfacc60223956383a240cb5de0e0aa))

## [0.35.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.35.0...easyeda-mcp-pro-v0.35.1) (2026-07-22)


### Bug Fixes

* **deps:** remediate current dependency advisories ([#351](https://github.com/oaslananka/easyeda-mcp-pro/issues/351)) ([5eba1f9](https://github.com/oaslananka/easyeda-mcp-pro/commit/5eba1f9f5e573d8fad9eca83b58a6018868648fb))
* **schematic:** honor native no-connect in floating-pin diagnostics ([#354](https://github.com/oaslananka/easyeda-mcp-pro/issues/354)) ([4d978a8](https://github.com/oaslananka/easyeda-mcp-pro/commit/4d978a8af6fb510d6816264b63246ba84667d3bc))

## [0.35.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.34.4...easyeda-mcp-pro-v0.35.0) (2026-07-21)


### Features

* **schematic:** support native pin no-connect state ([#329](https://github.com/oaslananka/easyeda-mcp-pro/issues/329)) ([e9a534c](https://github.com/oaslananka/easyeda-mcp-pro/commit/e9a534c761e0a8453714d8edcd089af109349e1f))

## [0.34.4](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.34.3...easyeda-mcp-pro-v0.34.4) (2026-07-20)


### Bug Fixes

* **bridge:** recover from silent register sockets ([#317](https://github.com/oaslananka/easyeda-mcp-pro/issues/317)) ([17f0334](https://github.com/oaslananka/easyeda-mcp-pro/commit/17f03347f12a9f167081c2166c7373e94262c3ac)), closes [#307](https://github.com/oaslananka/easyeda-mcp-pro/issues/307)
* **bridge:** resolve browser WebSocket through globalThis ([#321](https://github.com/oaslananka/easyeda-mcp-pro/issues/321)) ([f61f54d](https://github.com/oaslananka/easyeda-mcp-pro/commit/f61f54d3015c94d9bcb3d38db4f48c778f3f1c4b))
* **ci:** restore Sonar security gate ([#326](https://github.com/oaslananka/easyeda-mcp-pro/issues/326)) ([2366495](https://github.com/oaslananka/easyeda-mcp-pro/commit/236649507f182f868ffefc5c89ae9c7009edc424))
* **config:** reject invalid boolean literals ([#315](https://github.com/oaslananka/easyeda-mcp-pro/issues/315)) ([0d9100c](https://github.com/oaslananka/easyeda-mcp-pro/commit/0d9100cbdba37d1b04e2125a4c7e3b29f5e3c420)), closes [#311](https://github.com/oaslananka/easyeda-mcp-pro/issues/311)
* **remote:** preserve destructive risk classification ([#314](https://github.com/oaslananka/easyeda-mcp-pro/issues/314)) ([1f961de](https://github.com/oaslananka/easyeda-mcp-pro/commit/1f961de3d332ee7e9b9629ec988371f792bd0b34)), closes [#310](https://github.com/oaslananka/easyeda-mcp-pro/issues/310)
* **schematic:** bound collision scan RPCs ([#322](https://github.com/oaslananka/easyeda-mcp-pro/issues/322)) ([ff9e0dc](https://github.com/oaslananka/easyeda-mcp-pro/commit/ff9e0dc11fc2ecaeb667de446a5d76885d304cd1))
* **schematic:** bound net-detail reads ([#323](https://github.com/oaslananka/easyeda-mcp-pro/issues/323)) ([4bccca7](https://github.com/oaslananka/easyeda-mcp-pro/commit/4bccca78ec2fcbabc63327e43b87146b83b33211))
* **schematic:** recover focused sheet metadata ([#324](https://github.com/oaslananka/easyeda-mcp-pro/issues/324)) ([829c8fc](https://github.com/oaslananka/easyeda-mcp-pro/commit/829c8fc395ac3026916bbde25ce144a370b8c32c))
* **security:** require OAuth for remote HTTP ([#313](https://github.com/oaslananka/easyeda-mcp-pro/issues/313)) ([a37a516](https://github.com/oaslananka/easyeda-mcp-pro/commit/a37a516e1886d43e2973c38f5c5184bb0d1bf8ab)), closes [#309](https://github.com/oaslananka/easyeda-mcp-pro/issues/309)

## [0.34.3](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.34.2...easyeda-mcp-pro-v0.34.3) (2026-07-14)


### Bug Fixes

* **pcb:** harden runtime readiness ([#304](https://github.com/oaslananka/easyeda-mcp-pro/issues/304)) ([#305](https://github.com/oaslananka/easyeda-mcp-pro/issues/305)) ([e68d2f6](https://github.com/oaslananka/easyeda-mcp-pro/commit/e68d2f6682d3f85fd7f8c45cbbf00c5fb7281c1a))

## [0.34.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.34.1...easyeda-mcp-pro-v0.34.2) (2026-07-14)


### Bug Fixes

* **bridge:** align extension registry and modernize actions ([1426388](https://github.com/oaslananka/easyeda-mcp-pro/commit/1426388c6cc8423d5d706e53562b535ec210cfdd))
* **bridge:** keep extension method registry in parity ([08c6f8d](https://github.com/oaslananka/easyeda-mcp-pro/commit/08c6f8da6c66fb426574c3d07891fab474cce0f8))

## [0.34.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.34.0...easyeda-mcp-pro-v0.34.1) (2026-07-14)


### Bug Fixes

* **bridge:** preserve complete normalized values ([#295](https://github.com/oaslananka/easyeda-mcp-pro/issues/295)) ([e467af7](https://github.com/oaslananka/easyeda-mcp-pro/commit/e467af7f5c10a5c507d0b3baefad710645774585))
* **bridge:** stop truncating normalized API values ([698058c](https://github.com/oaslananka/easyeda-mcp-pro/commit/698058cfc612a86bc7a69dbafbadc418bf8f1657))
* **design-rules:** expose lookup input schema ([09ae084](https://github.com/oaslananka/easyeda-mcp-pro/commit/09ae084b499d99e000c742c99cd78c530720427c))
* **design-rules:** expose lookup input schema ([#292](https://github.com/oaslananka/easyeda-mcp-pro/issues/292)) ([40fae49](https://github.com/oaslananka/easyeda-mcp-pro/commit/40fae4991166fe593d7b92da9684e4fd189579e9))
* **visual:** capture requested canvas regions reliably ([da8a768](https://github.com/oaslananka/easyeda-mcp-pro/commit/da8a768ae57a72920d695a24521a94457c23a0df))
* **visual:** stabilize region capture zoom ([#294](https://github.com/oaslananka/easyeda-mcp-pro/issues/294)) ([cc37675](https://github.com/oaslananka/easyeda-mcp-pro/commit/cc376758d19c82e72b829a6040535d0141f402af))

## [0.34.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.33.0...easyeda-mcp-pro-v0.34.0) (2026-07-13)


### Features

* **schematic-layout:** live connectivity fingerprint ([#273](https://github.com/oaslananka/easyeda-mcp-pro/issues/273)) ([239f731](https://github.com/oaslananka/easyeda-mcp-pro/commit/239f731ce28a029543dcefe56cd9f11e5a9ebbb9))
* **schematic-layout:** live connectivity fingerprint for [#273](https://github.com/oaslananka/easyeda-mcp-pro/issues/273) ([480d78d](https://github.com/oaslananka/easyeda-mcp-pro/commit/480d78d9e43a466703d92861ce3ae227d090751a))
* **schematic-layout:** live deterministic functional-block layout planner for [#272](https://github.com/oaslananka/easyeda-mcp-pro/issues/272) ([3d0306b](https://github.com/oaslananka/easyeda-mcp-pro/commit/3d0306b6f4b19051aac19d3670e81c60e7add792))
* **schematic-layout:** live functional-block layout planner ([#272](https://github.com/oaslananka/easyeda-mcp-pro/issues/272)) ([00da038](https://github.com/oaslananka/easyeda-mcp-pro/commit/00da03887f54c74228df29266125e7498b523c0e))
* **schematic-layout:** live placement check / safe-region search ([#243](https://github.com/oaslananka/easyeda-mcp-pro/issues/243)) ([b78d97c](https://github.com/oaslananka/easyeda-mcp-pro/commit/b78d97c4d9fc5cab3c0702f9306c5dfb9e3a12fc))
* **schematic-layout:** live placement check + safe-region search for [#243](https://github.com/oaslananka/easyeda-mcp-pro/issues/243) ([be4b182](https://github.com/oaslananka/easyeda-mcp-pro/commit/be4b18241292ca6e2342dd41bce5c60598a18bd8))
* **schematic-layout:** live primitive bounding boxes ([#271](https://github.com/oaslananka/easyeda-mcp-pro/issues/271)) ([b8955ca](https://github.com/oaslananka/easyeda-mcp-pro/commit/b8955ca3fcf20c7a2361bc909be9c6f403c7e752))
* **schematic-layout:** live primitive bounding boxes for [#271](https://github.com/oaslananka/easyeda-mcp-pro/issues/271) ([c32ac7b](https://github.com/oaslananka/easyeda-mcp-pro/commit/c32ac7bbc7535aac83e69325aa432418b8348799))
* **schematic-layout:** wire confirmWrite-gated layout autofix apply mode ([8cc960c](https://github.com/oaslananka/easyeda-mcp-pro/commit/8cc960c93aa2a377b26e572cf3d3dbd378850316))
* **schematic-layout:** wire confirmWrite-gated layout autofix apply mode ([ffe3e5b](https://github.com/oaslananka/easyeda-mcp-pro/commit/ffe3e5bd083834eb6df281d778f12d92b9b92e65))
* **schematic-layout:** wire easyeda_schematic_layout_autofix (preview mode) ([dd13f8f](https://github.com/oaslananka/easyeda-mcp-pro/commit/dd13f8f55f55862790d447ada7684fcb560a5de7))
* **schematic-layout:** wire easyeda_schematic_layout_autofix (preview mode) ([4e3a531](https://github.com/oaslananka/easyeda-mcp-pro/commit/4e3a531c4f1eb34fa3e3a8ff6dce243ea7c3adc4))
* **workflows:** add visible RP2040 scaffold sections ([d52a943](https://github.com/oaslananka/easyeda-mcp-pro/commit/d52a943a202ccbbd0f8c4099780ff99520524cf5))
* **workflows:** add visible RP2040 scaffold sections ([1dc4c3a](https://github.com/oaslananka/easyeda-mcp-pro/commit/1dc4c3a5884065ba0e8983c033be482ec15bc271))


### Bug Fixes

* **ne555-astable:** stop createWireStubs from crashing every live apply ([7944938](https://github.com/oaslananka/easyeda-mcp-pro/commit/794493899e055c6bbc5c4237b0c5edebe706abc1))
* **ne555-astable:** stop createWireStubs from crashing every live apply (partial [#253](https://github.com/oaslananka/easyeda-mcp-pro/issues/253)) ([d4bc2e7](https://github.com/oaslananka/easyeda-mcp-pro/commit/d4bc2e72032f84995120c9c5cb9a837272d6e057))
* **schematic-layout-qa:** resolve component refs from listComponents, not primitiveBounds ([90f795a](https://github.com/oaslananka/easyeda-mcp-pro/commit/90f795ae6301b360a66163fdc13de7e6a1d3d4f5))
* **schematic-layout-qa:** resolve component refs from listComponents, not primitiveBounds ([#288](https://github.com/oaslananka/easyeda-mcp-pro/issues/288)) ([24b7969](https://github.com/oaslananka/easyeda-mcp-pro/commit/24b796927e4b6bdac53d89832bb42f931bebdef5))
* **schematic-layout:** clear remaining quality-gate failures on PR [#278](https://github.com/oaslananka/easyeda-mcp-pro/issues/278) ([41f2c74](https://github.com/oaslananka/easyeda-mcp-pro/commit/41f2c74b1f5dda932ea8b45b4cf4cd7e194ebf6e))
* **schematic-layout:** resolve CI quality-gate failures on PR [#278](https://github.com/oaslananka/easyeda-mcp-pro/issues/278) ([fc0b4fb](https://github.com/oaslananka/easyeda-mcp-pro/commit/fc0b4fbbced383723938d66d15f60aaee2af2fd4))

## [0.33.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.32.0...easyeda-mcp-pro-v0.33.0) (2026-07-11)


### Features

* **remote:** productionize durable relay routing ([#267](https://github.com/oaslananka/easyeda-mcp-pro/issues/267)) ([9d1d426](https://github.com/oaslananka/easyeda-mcp-pro/commit/9d1d426c178712ae3f141d0fe1ee07635e56dfe6))


### Bug Fixes

* **config:** anchor default storage paths to user home ([#266](https://github.com/oaslananka/easyeda-mcp-pro/issues/266)) ([33bd280](https://github.com/oaslananka/easyeda-mcp-pro/commit/33bd280c35df86470bf6e51be1217a50eaab37ed))
* **remote:** distinguish relay dispatch failures ([#263](https://github.com/oaslananka/easyeda-mcp-pro/issues/263)) ([91a1bca](https://github.com/oaslananka/easyeda-mcp-pro/commit/91a1bca250d69b10ef2ef1ccd30f093d6b230152))

## [0.32.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.31.0...easyeda-mcp-pro-v0.32.0) (2026-07-11)


### Features

* **schematic:** add transactional normalization engine ([#261](https://github.com/oaslananka/easyeda-mcp-pro/issues/261)) ([eb1b9b8](https://github.com/oaslananka/easyeda-mcp-pro/commit/eb1b9b85155cce7e883d26f53cc8d67c70f4850c))

## [0.31.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.30.0...easyeda-mcp-pro-v0.31.0) (2026-07-09)


### Features

* **workflows:** add RP2040 servo-module scaffold ([#259](https://github.com/oaslananka/easyeda-mcp-pro/issues/259)) ([563abdb](https://github.com/oaslananka/easyeda-mcp-pro/commit/563abdb0b5845f90e958e14cbdf1d0bae7254fbc))

## [0.30.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.29.1...easyeda-mcp-pro-v0.30.0) (2026-07-09)


### Features

* **workflows:** add NE555 visible wire stubs ([#256](https://github.com/oaslananka/easyeda-mcp-pro/issues/256)) ([bbb7483](https://github.com/oaslananka/easyeda-mcp-pro/commit/bbb74833bec7586fba2efc35304e3b53572eedc5))

## [0.29.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.29.0...easyeda-mcp-pro-v0.29.1) (2026-07-09)


### Bug Fixes

* **workflows:** reduce NE555 detached netports ([a686353](https://github.com/oaslananka/easyeda-mcp-pro/commit/a686353bbae9ab45a3b684a9373eb14e1fc02b2f))

## [0.29.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.28.0...easyeda-mcp-pro-v0.29.0) (2026-07-09)


### Features

* **workflows:** add NE555 astable template ([bed3cc7](https://github.com/oaslananka/easyeda-mcp-pro/commit/bed3cc7fa13fdc28a6406adaea6cae1d7d57a57a))

## [0.28.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.27.0...easyeda-mcp-pro-v0.28.0) (2026-07-09)


### Features

* **schematic:** add post-write QA classifier ([1a555f3](https://github.com/oaslananka/easyeda-mcp-pro/commit/1a555f396d0f5f5bdb8516a0b59aab65aeb6bc09))

## [0.27.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.26.0...easyeda-mcp-pro-v0.27.0) (2026-07-09)


### Features

* **schematic:** add safe region planner ([#247](https://github.com/oaslananka/easyeda-mcp-pro/issues/247)) ([4441530](https://github.com/oaslananka/easyeda-mcp-pro/commit/444153014a0f94c189271d81d0ae2297f7bf029b))

## [0.26.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.25.0...easyeda-mcp-pro-v0.26.0) (2026-07-09)


### Features

* **remote:** add relay readiness doctor checks ([fd1463e](https://github.com/oaslananka/easyeda-mcp-pro/commit/fd1463e12bffaa532a5c38b6c70e98b361b8b628))


### Bug Fixes

* **bridge:** include list rectangles in method registry ([10e6806](https://github.com/oaslananka/easyeda-mcp-pro/commit/10e6806b0f281933963ff3a6f91e53ec91707767))
* **dispatcher:** avoid duplicate same-net wire labels ([0f5cdff](https://github.com/oaslananka/easyeda-mcp-pro/commit/0f5cdffac9b23f0bb20499197c4c2121b3b46e2b))

## [0.25.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.24.2...easyeda-mcp-pro-v0.25.0) (2026-07-09)


### Features

* **extension:** harden remote relay reconnects ([#235](https://github.com/oaslananka/easyeda-mcp-pro/issues/235)) ([da9201a](https://github.com/oaslananka/easyeda-mcp-pro/commit/da9201a234f48b2e9dd643caf9486de8d1e44fc3))
* **remote:** add MCP relay backend foundation ([#238](https://github.com/oaslananka/easyeda-mcp-pro/issues/238)) ([5c73c80](https://github.com/oaslananka/easyeda-mcp-pro/commit/5c73c80a3aab1b28e11afc37337654796f17340e))


### Bug Fixes

* **vendors:** use locale-aware cache key sorting ([b875c94](https://github.com/oaslananka/easyeda-mcp-pro/commit/b875c946797988e6b4f06d7ada0aa6621c119cf0))

## [0.24.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.24.1...easyeda-mcp-pro-v0.24.2) (2026-07-09)


### Bug Fixes

* **dispatcher:** modify Circle/Polygon primitives correctly; fix Rectangle Y-sign ([#229](https://github.com/oaslananka/easyeda-mcp-pro/issues/229)) ([627c082](https://github.com/oaslananka/easyeda-mcp-pro/commit/627c0822bc5f2193d3053028313ad2f7a1e4a110))

## [0.24.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.24.0...easyeda-mcp-pro-v0.24.1) (2026-07-08)


### Bug Fixes

* **bridge:** safe write-loop + collision/wire-follow fixes for schematic MCP tools ([#227](https://github.com/oaslananka/easyeda-mcp-pro/issues/227)) ([dd61d51](https://github.com/oaslananka/easyeda-mcp-pro/commit/dd61d5160df639e9f547f296f855e21262afb7c9))

## [0.24.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.23.0...easyeda-mcp-pro-v0.24.0) (2026-07-07)


### Features

* add CDP bridge backend for EasyEDA debug mode ([f3e7990](https://github.com/oaslananka/easyeda-mcp-pro/commit/f3e7990dcfd9bbdefeff3a5a3973b4f1967bdaf4))

## [0.23.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.22.0...easyeda-mcp-pro-v0.23.0) (2026-07-07)


### Features

* auto-extract live semantic ERC (B5) + live write-path regression suite (B6) ([#221](https://github.com/oaslananka/easyeda-mcp-pro/issues/221)) ([b5552c9](https://github.com/oaslananka/easyeda-mcp-pro/commit/b5552c967f123d3f10f508291ec7f90abc9a8c76))

## [0.22.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.21.0...easyeda-mcp-pro-v0.22.0) (2026-07-07)


### Features

* **bridge:** hot-swappable dispatcher + schematic/ERC tool fixes (live-dogfooded) ([#218](https://github.com/oaslananka/easyeda-mcp-pro/issues/218)) ([2022493](https://github.com/oaslananka/easyeda-mcp-pro/commit/2022493c4aceb36c9378bbc91f647fb555d724cb))
* **pcb:** add PCB readback tools; fix delete_component silently ignoring vias/tracks ([#220](https://github.com/oaslananka/easyeda-mcp-pro/issues/220)) ([fe924c8](https://github.com/oaslananka/easyeda-mcp-pro/commit/fe924c83a07984137b2c62ed5fb6041a74203637))


### Bug Fixes

* **security:** pin unpinned dependencies and fix tainted format string ([#216](https://github.com/oaslananka/easyeda-mcp-pro/issues/216)) ([a3673ca](https://github.com/oaslananka/easyeda-mcp-pro/commit/a3673ca00514ca3d7936510fbf5436fccf955083))

## [0.21.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.20.0...easyeda-mcp-pro-v0.21.0) (2026-07-06)


### Features

* **catalog:** add a thin, honest device ingestion pipeline ([#207](https://github.com/oaslananka/easyeda-mcp-pro/issues/207)) ([a6495c0](https://github.com/oaslananka/easyeda-mcp-pro/commit/a6495c064976efd8800178d83f6b9d9fd1fcd5b2))
* **diagnostics:** enrich health checks and add doctor --fix guidance ([#197](https://github.com/oaslananka/easyeda-mcp-pro/issues/197)) ([4f5317c](https://github.com/oaslananka/easyeda-mcp-pro/commit/4f5317cd4127611ce96fb4af6f0efa248d263edf))
* **vendors:** fix and expand keyless LCSC sourcing tier ([#195](https://github.com/oaslananka/easyeda-mcp-pro/issues/195)) ([78e784a](https://github.com/oaslananka/easyeda-mcp-pro/commit/78e784ac1d2fb7ed46e18f491643105b4421c6ab))
* **visual:** add canvas capture tools and fix Blob export serialization ([#198](https://github.com/oaslananka/easyeda-mcp-pro/issues/198)) ([225e28c](https://github.com/oaslananka/easyeda-mcp-pro/commit/225e28ce4214accdedd6c2bb1b6112f2396f29ca))
* WS-06 through WS-13 — engineering knowledge pack, workflows, autorouting, simulation, golden benchmark, continuity audit ([#214](https://github.com/oaslananka/easyeda-mcp-pro/issues/214)) ([0e9e63c](https://github.com/oaslananka/easyeda-mcp-pro/commit/0e9e63c75f564611333e94f3b1478f9770b6f20e))

## [0.20.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.19.0...easyeda-mcp-pro-v0.20.0) (2026-07-04)


### Features

* add schematic placement safety guardrails ([#189](https://github.com/oaslananka/easyeda-mcp-pro/issues/189)) ([3e8ccea](https://github.com/oaslananka/easyeda-mcp-pro/commit/3e8ccea01f5c7833435a37d6ad4c5530c1fe49e9))
* add schematic sheet info tool ([f5b8bf1](https://github.com/oaslananka/easyeda-mcp-pro/commit/f5b8bf12fd2b90789e04c00afd08d7f678f018fc))
* add schematic write verification tool ([a2e2332](https://github.com/oaslananka/easyeda-mcp-pro/commit/a2e2332eac0a53942375b7a639b796ff7e041fa6))
* expose schematic search device metadata ([166949f](https://github.com/oaslananka/easyeda-mcp-pro/commit/166949fb2619ce1f77719cadf565fda81dca8b72))


### Bug Fixes

* align bridge runtime paths with EasyEDA inventory ([200587e](https://github.com/oaslananka/easyeda-mcp-pro/commit/200587e1a41cee034bdc34e4925ef1abcbc3c5ef))
* **bridge:** correct net-flag/net-port runtime API paths ([b436d15](https://github.com/oaslananka/easyeda-mcp-pro/commit/b436d1576ea4dc041c32c3b1b8ca6e456aeb4ebe))
* **bridge:** correct net-flag/net-port runtime API paths ([f8ad088](https://github.com/oaslananka/easyeda-mcp-pro/commit/f8ad088eecaaaccd90b35d3cc1a13a18f9763490))
* initialize logger before bridge connect in live scripts ([c54a5b8](https://github.com/oaslananka/easyeda-mcp-pro/commit/c54a5b8a378e5564641b2abf45555ffcd70aca51))
* initialize logger before bridge connect in live scripts ([7c08323](https://github.com/oaslananka/easyeda-mcp-pro/commit/7c08323a8086d54ccb7995b408bc617527a7be1c))

## [0.19.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.18.0...easyeda-mcp-pro-v0.19.0) (2026-07-04)


### Features

* **circuit:** add component planning synthesis ([#157](https://github.com/oaslananka/easyeda-mcp-pro/issues/157)) ([882f912](https://github.com/oaslananka/easyeda-mcp-pro/commit/882f9125dd7ce17bb575d9aef983c7daeaa03534))
* **remote:** add hosted runtime endpoints ([#161](https://github.com/oaslananka/easyeda-mcp-pro/issues/161)) ([6229683](https://github.com/oaslananka/easyeda-mcp-pro/commit/622968357f18fbd84907c682940800e46ab0083e))

## [0.18.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.17.1...easyeda-mcp-pro-v0.18.0) (2026-07-03)


### Features

* add extension remote relay mode ([#119](https://github.com/oaslananka/easyeda-mcp-pro/issues/119)) ([29db9ea](https://github.com/oaslananka/easyeda-mcp-pro/commit/29db9ea6d481aa8272d4cc729575a3551c021f72))
* add remote MCP routing core ([#117](https://github.com/oaslananka/easyeda-mcp-pro/issues/117)) ([02e5efc](https://github.com/oaslananka/easyeda-mcp-pro/commit/02e5efca112578038cde066597feae68fb6d091a))

## [0.17.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.17.0...easyeda-mcp-pro-v0.17.1) (2026-07-02)


### Bug Fixes

* harden release and governance checks ([#95](https://github.com/oaslananka/easyeda-mcp-pro/issues/95)) ([9d8c5cc](https://github.com/oaslananka/easyeda-mcp-pro/commit/9d8c5cca690120533e2027fa34fe4df250a529cc))

## [0.17.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.16.0...easyeda-mcp-pro-v0.17.0) (2026-07-02)


### Features

* add quote workflow gate ([016b5c2](https://github.com/oaslananka/easyeda-mcp-pro/commit/016b5c258afef7dba6ce9268746d6c68032a846a))
* add quote workflow gate ([18f6e52](https://github.com/oaslananka/easyeda-mcp-pro/commit/18f6e52c711e633b92c3d76a0bd5f52520891853))

## [0.16.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.15.0...easyeda-mcp-pro-v0.16.0) (2026-07-02)


### Features

* add component quality scoring ([5a02506](https://github.com/oaslananka/easyeda-mcp-pro/commit/5a025067d757cf073790074a6d7048cf77c73ad8))
* add component quality scoring ([421622d](https://github.com/oaslananka/easyeda-mcp-pro/commit/421622d8934fb51f4eb01286aee26e5e98a30f59))

## [0.15.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.14.0...easyeda-mcp-pro-v0.15.0) (2026-07-02)


### Features

* add benchmark suite ([1837107](https://github.com/oaslananka/easyeda-mcp-pro/commit/1837107072ec051732a447d0a00362ee8ea8149e))
* add benchmark suite ([d03d03f](https://github.com/oaslananka/easyeda-mcp-pro/commit/d03d03f6880c19d87398da57b703c1df60998520))

## [0.14.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.13.0...easyeda-mcp-pro-v0.14.0) (2026-07-01)


### Features

* add observability budgets ([d15965c](https://github.com/oaslananka/easyeda-mcp-pro/commit/d15965cf48d3445bd9a450db3b96b1ca4cfb4292))
* add observability budgets ([88fdc70](https://github.com/oaslananka/easyeda-mcp-pro/commit/88fdc7000e96b7cd244743b9bfcc124b62460757))

## [0.13.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.12.0...easyeda-mcp-pro-v0.13.0) (2026-07-01)


### Features

* add production qa artifacts ([c7be755](https://github.com/oaslananka/easyeda-mcp-pro/commit/c7be755612a754b7c5cc55d4cb6ad6024a941023))
* add production qa artifacts ([5fe3654](https://github.com/oaslananka/easyeda-mcp-pro/commit/5fe3654e2461d1492fbab2c1896d53ef5023fe77))

## [0.12.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.11.0...easyeda-mcp-pro-v0.12.0) (2026-07-01)


### Features

* add layout planning tools ([685e157](https://github.com/oaslananka/easyeda-mcp-pro/commit/685e157b4d2f478615ddd720f8a7df2f1b237631))
* add layout planning tools ([d6bf84f](https://github.com/oaslananka/easyeda-mcp-pro/commit/d6bf84f7972c88547452ca5d3d55e7dc1fc06311))

## [0.11.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.10.0...easyeda-mcp-pro-v0.11.0) (2026-07-01)


### Features

* add budget analyzer ([b030b6e](https://github.com/oaslananka/easyeda-mcp-pro/commit/b030b6ec1f0429b4b36508c6b74ca58fb18afdd9))
* add budget analyzer ([64af036](https://github.com/oaslananka/easyeda-mcp-pro/commit/64af03634a42821e04e670aaba09b3d8108a835d))

## [0.10.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.9.0...easyeda-mcp-pro-v0.10.0) (2026-07-01)


### Features

* **pcb:** add production review rules ([37aaf04](https://github.com/oaslananka/easyeda-mcp-pro/commit/37aaf044d901aa67e5aea21870d73bb52a6425d2))
* **pcb:** add production review rules ([b35f7a6](https://github.com/oaslananka/easyeda-mcp-pro/commit/b35f7a6e1be42f2ded76bce61f3facbdb4ecc8ca))

## [0.9.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.8.0...easyeda-mcp-pro-v0.9.0) (2026-07-01)


### Features

* **erc:** add semantic pin validation rules ([f043faa](https://github.com/oaslananka/easyeda-mcp-pro/commit/f043faa4b20becb8e6bd5a8877f69679a425bb7d))
* **erc:** add semantic pin validation rules ([0fe04d4](https://github.com/oaslananka/easyeda-mcp-pro/commit/0fe04d43fdffe4e0e94078b10c746aaa86c01e91))

## [0.8.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.7.0...easyeda-mcp-pro-v0.8.0) (2026-07-01)


### Features

* **vendors:** harden BOM sourcing failure handling ([0f48a29](https://github.com/oaslananka/easyeda-mcp-pro/commit/0f48a292b9e51224d9b3377205712fd1071401e9))
* **vendors:** harden BOM sourcing failure handling ([b27c264](https://github.com/oaslananka/easyeda-mcp-pro/commit/b27c264a2070ad2114fd24d1578339c56721bf68))

## [0.7.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.10...easyeda-mcp-pro-v0.7.0) (2026-07-01)


### Features

* **export:** enforce manufacturing package manifest checks ([d15b34a](https://github.com/oaslananka/easyeda-mcp-pro/commit/d15b34a11c2cb113e768c0adee3d1575e8329f8f))
* **export:** enforce manufacturing package manifest checks ([ea3adff](https://github.com/oaslananka/easyeda-mcp-pro/commit/ea3adff1e4229a9957c5fff6808bfa3ff2094d3f))

## [0.6.10](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.9...easyeda-mcp-pro-v0.6.10) (2026-07-01)


### Bug Fixes

* **extension:** sanitize marketplace package content ([9f33e37](https://github.com/oaslananka/easyeda-mcp-pro/commit/9f33e378c6019f239c1b90bebebf0f284d25980e))
* **extension:** sanitize marketplace package content ([6062fa7](https://github.com/oaslananka/easyeda-mcp-pro/commit/6062fa716f0ea6a7fb61482e74b33c17a221cfcf))

## [0.6.9](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.8...easyeda-mcp-pro-v0.6.9) (2026-07-01)


### Bug Fixes

* **extension:** use marketplace-compatible bugs URL ([556b710](https://github.com/oaslananka/easyeda-mcp-pro/commit/556b7107b8654171562431576f2b206edd18726a))
* **extension:** use marketplace-compatible bugs URL ([fc9cb8b](https://github.com/oaslananka/easyeda-mcp-pro/commit/fc9cb8b36d600e54033bb690540899cc57b2db41))

## [0.6.8](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.7...easyeda-mcp-pro-v0.6.8) (2026-07-01)


### Bug Fixes

* **extension:** release marketplace-ready package metadata ([9d770fa](https://github.com/oaslananka/easyeda-mcp-pro/commit/9d770fa2a5eec601d92173a0afdd5380ad63168e))
* **extension:** release marketplace-ready package metadata ([9c6f26e](https://github.com/oaslananka/easyeda-mcp-pro/commit/9c6f26e584c1085c7721f3567be084259f18c13c))

## [0.6.7](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.6...easyeda-mcp-pro-v0.6.7) (2026-06-30)


### Bug Fixes

* infer EasyEDA v3 schematic nets from wire coordinates ([93cb0af](https://github.com/oaslananka/easyeda-mcp-pro/commit/93cb0afc8150f92be4a8983d8863e0721a443614))
* infer EasyEDA v3 schematic nets from wire coordinates ([061913f](https://github.com/oaslananka/easyeda-mcp-pro/commit/061913f6e364b7942cc5179d66461314c75f7534))

## [0.6.6](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.5...easyeda-mcp-pro-v0.6.6) (2026-06-30)


### Bug Fixes

* flatten wire probe runtime output ([ed411eb](https://github.com/oaslananka/easyeda-mcp-pro/commit/ed411eb03b65f7b8ba5d2bbd540247f59e2a43ba))
* flatten wire probe runtime output ([cc73d04](https://github.com/oaslananka/easyeda-mcp-pro/commit/cc73d046c7686a02c3efd79e19772c682e02c2fc))

## [0.6.5](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.4...easyeda-mcp-pro-v0.6.5) (2026-06-30)


### Bug Fixes

* add wire probe and stabilize API call schema ([ba6706b](https://github.com/oaslananka/easyeda-mcp-pro/commit/ba6706bea0c16716d5f55215cff15308970a00a9))
* add wire probe and stabilize API call schema ([8ccd45e](https://github.com/oaslananka/easyeda-mcp-pro/commit/8ccd45e147d7928335e2285a081b84ab631b3ec5))

## [0.6.4](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.3...easyeda-mcp-pro-v0.6.4) (2026-06-30)


### Bug Fixes

* add CLI shebang for Windows npx ([4d37921](https://github.com/oaslananka/easyeda-mcp-pro/commit/4d37921c1789f50188661495f6733c6ae46bfbbe))
* add CLI shebang for Windows npx ([b9cb058](https://github.com/oaslananka/easyeda-mcp-pro/commit/b9cb0589a079c490865d0bb01272ff060dc90b93))

## [0.6.3](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.2...easyeda-mcp-pro-v0.6.3) (2026-06-30)


### Bug Fixes

* support EasyEDA v3 bridge handshake fallback ([deb86d9](https://github.com/oaslananka/easyeda-mcp-pro/commit/deb86d9055a967225bf16fa0896870d021f1587f))

## [0.6.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.1...easyeda-mcp-pro-v0.6.2) (2026-06-30)


### Bug Fixes

* make Docker pnpm prune non-interactive ([cb68b3d](https://github.com/oaslananka/easyeda-mcp-pro/commit/cb68b3d9ef7121b871c41bdbd8c28c86a15deb40))
* make Docker pnpm prune non-interactive ([6c13148](https://github.com/oaslananka/easyeda-mcp-pro/commit/6c13148b23d15d12e7b4cdadad596441715bf64e))

## [0.6.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.6.0...easyeda-mcp-pro-v0.6.1) (2026-06-30)


### Bug Fixes

* repair Docker and MCP registry publishing ([3309e2a](https://github.com/oaslananka/easyeda-mcp-pro/commit/3309e2af6b13a30118a4c225f40a0be3a2c0ff13))
* repair Docker and MCP registry publishing ([4c76d5b](https://github.com/oaslananka/easyeda-mcp-pro/commit/4c76d5b4bc5124a24c493188dc64c6e6d731c26d))

## [0.6.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.5.3...easyeda-mcp-pro-v0.6.0) (2026-06-30)


### Features

* add live EasyEDA smoke harness ([ac01112](https://github.com/oaslananka/easyeda-mcp-pro/commit/ac01112e1c87e21cb36ad9f4759dd3e2329a6db4))
* add project resources and review prompts ([4895c8c](https://github.com/oaslananka/easyeda-mcp-pro/commit/4895c8c46acea91f19e9d0706dc1e91d49c5bd78))
* add runtime inventory diff tooling ([9827694](https://github.com/oaslananka/easyeda-mcp-pro/commit/982769455ee7fe63985907576402d8062d9ef319))
* expand circuit ir domains and constraints ([301f3c8](https://github.com/oaslananka/easyeda-mcp-pro/commit/301f3c8890d3ea936b1b6002f13669998511beef))
* expose bridge telemetry diagnostics ([1836ed4](https://github.com/oaslananka/easyeda-mcp-pro/commit/1836ed4941e8b0ca6d7de4335e5c851a4d9ffc41))
* extend doctor command with environment metadata and tool profiles ([#39](https://github.com/oaslananka/easyeda-mcp-pro/issues/39)) ([291afb6](https://github.com/oaslananka/easyeda-mcp-pro/commit/291afb6b5fb51dcc1cade760bd55e9d4cf458717))
* synthesize circuit intent planning context ([1ff30ea](https://github.com/oaslananka/easyeda-mcp-pro/commit/1ff30eab030484783215e1e5608657e611deb949))


### Bug Fixes

* add capability-scoped tool authorization ([e9b0f80](https://github.com/oaslananka/easyeda-mcp-pro/commit/e9b0f80c796529d867d77d277855be876e467b82))
* add write transaction planning flow ([43b6735](https://github.com/oaslananka/easyeda-mcp-pro/commit/43b6735acb1a2c5edee7b1c6a74e7e5d712ca8d4))
* align release metadata and tool profiles ([6f58f8c](https://github.com/oaslananka/easyeda-mcp-pro/commit/6f58f8c36a9b98da0f11715887df29f6ac45edf5))
* **docker:** copy .npmrc into builder so confirmModulesPurge=false applies ([48d2890](https://github.com/oaslananka/easyeda-mcp-pro/commit/48d2890d0ce00deadf252614b7de3f01439d35e7))
* harden http transport origin checks ([7423f77](https://github.com/oaslananka/easyeda-mcp-pro/commit/7423f77ebc7c9b02a0cd064d081bcbf96cb65bc6))
* harden release gates and HTTP auth ([5ac4ecb](https://github.com/oaslananka/easyeda-mcp-pro/commit/5ac4ecb86ee54255ce95017c84977d83f3121f3d))
* harden release gates and HTTP auth ([9234b63](https://github.com/oaslananka/easyeda-mcp-pro/commit/9234b63f5ef509d069f4dadc2ad559d0a3e9fd40))
* quarantine raw execution tool ([1cd3f1b](https://github.com/oaslananka/easyeda-mcp-pro/commit/1cd3f1b0361761f9e980b50628d05dcc45d9037f))
* validate tool output schemas ([30c4e4f](https://github.com/oaslananka/easyeda-mcp-pro/commit/30c4e4f6c305c8c40a05be66f8fe8c032a2431cd))
* version bridge contract ([9ebdf47](https://github.com/oaslananka/easyeda-mcp-pro/commit/9ebdf47de07d419a2cebcd6e487a611c467f0a7f))

## [0.5.3](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.5.2...easyeda-mcp-pro-v0.5.3) (2026-06-14)


### Bug Fixes

* **ci:** permanently resolve recurring format and docker failures ([37a6463](https://github.com/oaslananka/easyeda-mcp-pro/commit/37a6463efcf111d444bc8e1c4d3f34b79d7565c6))
* **ci:** use standard approach for format and pnpm prod-install ([ac21e93](https://github.com/oaslananka/easyeda-mcp-pro/commit/ac21e93dc79c9d5e5399338b0da0cfea6172a2f1))

## [0.5.2](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.5.1...easyeda-mcp-pro-v0.5.2) (2026-06-14)

### Bug Fixes

- **ci:** format release-please files and fix SBOM pnpm compatibility ([e366fec](https://github.com/oaslananka/easyeda-mcp-pro/commit/e366fec56ff79c576c1b6b4299a011bab95a85a2))

## [0.5.1](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.5.0...easyeda-mcp-pro-v0.5.1) (2026-06-14)

### Bug Fixes

- **server.json:** sync env var definitions with env.ts ([902fbe5](https://github.com/oaslananka/easyeda-mcp-pro/commit/902fbe5f4f110ac2db0d1d3908f884a0c9e81e54))

## [0.5.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.4.0...easyeda-mcp-pro-v0.5.0) (2026-06-13)

### Features

- initial commit - easyeda-mcp-pro MCP server ([c82ef0c](https://github.com/oaslananka/easyeda-mcp-pro/commit/c82ef0cefd1788229153497217b6341b2fce700d))

### Bug Fixes

- remove unused 'allRefs' variable in bridge extension ([34c511d](https://github.com/oaslananka/easyeda-mcp-pro/commit/34c511de46a2fe2a5c1030644225d9271d20e9ff))
- resolve CI failures - syntax error in \_e2e_http.mjs and Prettier formatting ([cd43b48](https://github.com/oaslananka/easyeda-mcp-pro/commit/cd43b48548ae34023e2213d0e9f7ce1145258646))
- resolve ESLint errors - remove unused imports and variables ([a5cd678](https://github.com/oaslananka/easyeda-mcp-pro/commit/a5cd6784752dcaf0b0006c88036b6ca3ef6edbf7))

## [0.4.0](https://github.com/oaslananka/easyeda-mcp-pro/compare/easyeda-mcp-pro-v0.3.2...easyeda-mcp-pro-v0.4.0) (2026-06-10)

### Features

- add documentation, schematic tools, profiles, and release automation workflows ([3f6ee0d](https://github.com/oaslananka/easyeda-mcp-pro/commit/3f6ee0dc8889f0b317da128118e731d73968cdb1))
- initialize VitePress documentation and add deployment workflow ([a2ffa04](https://github.com/oaslananka/easyeda-mcp-pro/commit/a2ffa04c4013d248844e9439849c7235275176f1))

### Bug Fixes

- **ci:** add manual workflow_dispatch trigger to deploy-docs ([4730eac](https://github.com/oaslananka/easyeda-mcp-pro/commit/4730eac2cd6ada2427c9f52ab56f6e71a7c1fd39))
- **ci:** fix release-please-action SHA pin and enable docs pages auto-creation ([5ef7ae3](https://github.com/oaslananka/easyeda-mcp-pro/commit/5ef7ae3e2c5c94d343cccdeebec6ff3e0cbe1644))
- **ci:** solve release-please token auth and escape vitepress template expressions ([ca90606](https://github.com/oaslananka/easyeda-mcp-pro/commit/ca906068ed96eceda4a278bb726843ef3abdc985))
- **ci:** use verified SHAs for Pages deployment actions ([353c2fc](https://github.com/oaslananka/easyeda-mcp-pro/commit/353c2fc4c2cfca5a19121e111b7129b1b3270461))

## v0.3.2 (2026-06-05)

### Fixed

- **BOM Sourcing & Validate**: Query LCSC client directly for stock, pricing, and obsolete parts.
- **Export tools**: Call specific bridge endpoints (`export.pickPlace`, `export.pdf`, `export.netlist`).
- **PCB Write tools**: Add 6 new tools in full profile (`place_component`, `add_track`, `add_via`, `add_zone`, `delete_component`, `modify_component`).
- **Schematic Net Detail**: Call `schematic.getNetDetail` for exact node connections.
- **Test Coverage**: Added 4 new test suites, raising test coverage to 111 tests.

## v0.3.1 (2026-06-05)

### Security

- **OAuth/JWKS validation**: HTTP transport now validates Bearer tokens against a configurable JWKS URI when `OAUTH_ENABLED=true`. Supports issuer, audience, and scope claims.
- **Rate limiting**: HTTP transport enforces configurable per-IP rate limits (`HTTP_RATE_LIMIT_MAX`, default 100 req/min) with `X-RateLimit-*` headers.
- **Security headers**: HTTP responses include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-XSS-Protection: 0`, and `Referrer-Policy` headers.
- **Path traversal protection**: `easyeda_bom_export` validates file paths against `ARTIFACT_DIR` to prevent directory traversal attacks.
- **Bridge port scanning**: `BRIDGE_PORT_SCAN` config (e.g. `"18601,49620-49629"`) parses comma-separated ports and dash ranges, trying each in sequence.

### Changed

- Use a single registry-based MCP server entry point for stdio and Streamable HTTP transports.
- Move storage from `better-sqlite3` to Node.js `node:sqlite`, removing the native addon dependency.
- Convert the EasyEDA bridge extension to the typed `handshake` / `request` / `response` protocol.
- Manage the EasyEDA bridge extension as a pnpm workspace package and build it in CI.
- Add `easyeda-mcp-pro --setup-local` and `--doctor` for no-terminal MCP client auto-start setup and local bridge diagnostics.
- Include the generated `easyeda-bridge-extension.eext` package in npm publish artifacts.
- **Tool profiles**: Replace inflated `approxToolCount` values (35-50, 80-120, 200+) with accurate counts (22 core, 25 pro, 26 full).
- **Bridge health**: `easyeda_health_check` now reflects real bridge connection state instead of hardcoded `false`.
- **Bridge status**: `easyeda_bridge_status` queries the extension for version and capability data when connected.
- **Schematic editing**: Add MCP tools for library device search, component placement, wire creation, and schematic primitive delete/modify.
- **EasyEDA API resolution**: Bridge extension now tries both documented uppercase API class names (`LIB_Device`, `SCH_PrimitiveWire`, etc.) and runtime lowercase variants.
- **EasyEDA full-control API bridge**: Add `easyeda_api_inventory` and `easyeda_api_call` so MCP clients can inspect the live EasyEDA Pro runtime and call documented `DMT_*`, `SCH_*`, `PCB_*`, and `LIB_*` class methods without raw JavaScript execution.
- **EasyEDA runtime probes**: Add `easyeda_component_probe` for validating live schematic component object shape, available methods, and state getter values during bridge debugging.
- **Board tools**: `easyeda_board_dimensions` and `easyeda_board_features` now use real bridge API calls instead of stub responses.
- **Bridge protocol**: Add `board.getDimensions`, `board.getFeatures`, `system.getStatus`, `system.apiInventory`, `system.inspectComponents`, and `api.call` to the supported API method registry.
- **Bridge manager**: Export `parsePortScanSpec()` utility; add `activePort` and `uptimeMs` accessors.
- **Bridge connection lifecycle**: Replace stale EasyEDA bridge clients after a validated handshake and ignore stale socket close events.
- **Bridge extension auto-connect**: Keep retrying auto-connect until the server is available unless the user explicitly disconnects.
- **Bridge extension package**: Bump the EasyEDA extension manifest to `0.3.1` and use the documented `./dist/index` entry path so EasyEDA imports the rebuilt package as a real update.

### Fixed

- Align runtime tool names with the documented `easyeda_*` MCP tool set.
- Remove stale generated/local-state files from the tracked project structure.
- Replace secret-shaped redaction test data with an explicit non-secret fixture.
- Stabilize EasyEDA extension connect/disconnect/status behavior with a single connection state machine and clearer user-facing status messages.
- Exclude ignored local `TEMP/` diagnostics from ESLint so ad-hoc local bridge scripts do not break project lint.

## v0.2.0 (2026-06-04)

### Features

- Upgrade dotenv to v17 and pnpm to v11 (#4, #13)
- Add comprehensive README with full documentation (#3, #19)
- Add issue templates (bug report, feature request) and expanded label taxonomy (#9, #17)
- Add release workflow for automated npm publishing (#6, #15)

### Security

- Enable branch protection on main branch (#1)
- Enable CodeQL scanning (security-extended + security-and-quality queries) (#2, #10)
- Replace Dependabot with Renovate per org policy (#18)
- Pin GitHub Actions to commit SHAs, upgrade CodeQL v3→v4 (#6, #15)

### Bug Fixes

- Update @types/node to match Node 24 engine requirement (#7, #14)
- Add 'silent' to LOG_LEVEL Zod enum to match pino level union (#9)
- Resolve all 8 eslint non-null-assertion warnings (#5, #16)

### Infrastructure

- Add pnpm-workspace.yaml with allowBuilds configuration (#4)
- Add server.json for MCP Registry publishing

## v0.1.0 (2026-05)

- Initial release
- Core MCP toolset for EasyEDA Pro
- Bridge protocol for EasyEDA Pro plugin communication
- Vendor integrations: JLCPCB, LCSC, Mouser, DigiKey
- SQLite storage with caching
- HTTP and stdio transports
